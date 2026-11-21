"""Pure-Python CAD geometry verification for the BakeBuild cutter trio.

No third-party packages are required. The module parses the shipped binary
STL files directly (struct), reads STEP text as ISO-10303-21 entities, and
computes topology, volume, bounding boxes, normals, and cross-section rings.
It is used by tests/test_geometry.py and can be run as a standalone report:

    python3 tools/geometry_checks.py
"""

from __future__ import annotations

import math
import struct
from dataclasses import dataclass
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

PART_STEMS = (
    "cutter_1_benzene_ring",
    "cutter_2_octagram_star",
    "cutter_3_erlenmeyer_flask",
)
SET_STEM = "bakebuild_3_cookie_cutters_set"
LIMIT_MM = 100.0
LIP_HEIGHT = 3.0
BLADE_HEIGHT = 18.0
DESIGNED_BLADE_MM = 0.9


@dataclass(frozen=True)
class Triangle:
    normal: tuple[float, float, float]
    vertices: tuple[tuple[float, float, float], ...]


def read_binary_stl(path: Path) -> tuple[str, list[Triangle]]:
    """Parse a binary STL. Raises ValueError on any structural defect."""
    data = path.read_bytes()
    if len(data) < 84:
        raise ValueError(f"{path.name}: binary STL header is truncated")
    header = data[:80].decode("latin-1")
    count = struct.unpack_from("<I", data, 80)[0]
    expected = 84 + 50 * count
    if len(data) != expected:
        raise ValueError(f"{path.name}: expected {expected} bytes for {count} facets, got {len(data)}")
    triangles = []
    for i in range(count):
        off = 84 + 50 * i
        vals = struct.unpack_from("<12fH", data, off)
        if not all(math.isfinite(v) for v in vals[:12]):
            raise ValueError(f"{path.name}: non-finite coordinate in facet {i}")
        normal = tuple(float(v) for v in vals[:3])
        vertices = tuple(
            tuple(float(v) for v in vals[3 + 3 * j: 6 + 3 * j]) for j in range(3)
        )
        triangles.append(Triangle(normal, vertices))
    return header, triangles


def sub(a, b):
    return tuple(x - y for x, y in zip(a, b))


def cross(a, b):
    return (a[1] * b[2] - a[2] * b[1],
            a[2] * b[0] - a[0] * b[2],
            a[0] * b[1] - a[1] * b[0])


def dot(a, b):
    return sum(x * y for x, y in zip(a, b))


def length(a):
    return math.sqrt(dot(a, a))


def unit(a):
    n = length(a)
    if n == 0:
        raise ValueError("zero-length vector")
    return tuple(v / n for v in a)


def geometric_normal(tri: Triangle):
    return cross(sub(tri.vertices[1], tri.vertices[0]),
                 sub(tri.vertices[2], tri.vertices[0]))


def signed_volume(triangles: list[Triangle]) -> float:
    """Signed volume of a closed triangle soup via scalar triple products."""
    total = 0.0
    for tri in triangles:
        a, b, c = tri.vertices
        total += dot(a, cross(b, c)) / 6.0
    return total


def bounds(triangles: list[Triangle]):
    pts = [p for tri in triangles for p in tri.vertices]
    if not pts:
        origin = (0.0, 0.0, 0.0)
        return origin, origin, origin
    minimum = tuple(min(p[i] for p in pts) for i in range(3))
    maximum = tuple(max(p[i] for p in pts) for i in range(3))
    size = tuple(maximum[i] - minimum[i] for i in range(3))
    return minimum, maximum, size


def area(triangles: list[Triangle]) -> float:
    return sum(length(geometric_normal(t)) / 2.0 for t in triangles)


def quantize(point, places: int = 4):
    """Binary STL stores float32 coordinates, so quantize before comparing."""
    return tuple(round(float(v), places) for v in point)


def manifold_report(triangles: list[Triangle], places: int = 4):
    """Edge incidence check. Each undirected edge must appear exactly twice,
    traversed in opposite directions, with no degenerate triangles."""
    edges: dict[tuple, dict] = {}
    vertices: set = set()
    degenerate = 0
    for tri in triangles:
        geom = geometric_normal(tri)
        if length(geom) < 1e-9:
            degenerate += 1
        keys = [quantize(p, places) for p in tri.vertices]
        for p in keys:
            vertices.add(p)
        for i in range(3):
            a, b = keys[i], keys[(i + 1) % 3]
            key = (a, b) if a <= b else (b, a)
            direction = 1 if a <= b else -1
            rec = edges.setdefault(key, {"count": 0, "balance": 0})
            rec["count"] += 1
            rec["balance"] += direction
    boundary = sum(1 for e in edges.values() if e["count"] == 1)
    non_manifold = sum(1 for e in edges.values() if e["count"] > 2)
    flipped = sum(1 for e in edges.values() if e["count"] == 2 and e["balance"] != 0)
    return {
        "triangles": len(triangles),
        "unique_edges": len(edges),
        "unique_vertices": len(vertices),
        "boundary": boundary,
        "non_manifold": non_manifold,
        "flipped": flipped,
        "degenerate": degenerate,
        "euler": len(vertices) - len(edges) + len(triangles),
    }


def normal_flux(triangles: list[Triangle]):
    out = [0.0, 0.0, 0.0]
    for tri in triangles:
        n = geometric_normal(tri)
        for i in range(3):
            out[i] += n[i] / 2.0
    return tuple(out)


def normal_agreement(triangles: list[Triangle], tolerance: float = 0.999):
    """Fraction of facets whose declared unit normal matches geometric winding.
    A zero declared normal or a degenerate facet cannot agree, so it counts
    as a mismatch rather than crashing the check."""
    ok = 0
    for tri in triangles:
        try:
            declared = unit(tri.normal)
            geom = unit(geometric_normal(tri))
        except ValueError:
            continue
        if dot(declared, geom) >= tolerance:
            ok += 1
    return ok / len(triangles) if triangles else 0.0


def z_levels(triangles: list[Triangle], places: int = 3):
    return sorted({round(p[2], places) for tri in triangles for p in tri.vertices})


def flat_faces_at(triangles: list[Triangle], z: float, tol: float = 1e-4):
    return [t for t in triangles if all(abs(p[2] - z) <= tol for p in t.vertices)]


def step_records(path: Path):
    """Join the DATA section into complete '#n=...;' records.

    Open CASCADE writes STEP entities across several physical lines, so a
    line-by-line parser silently loses them. Records are split at semicolons
    that terminate a top-level entity (quoted strings are respected).
    """
    import re
    text = path.read_text(encoding="utf-8", errors="ignore")
    if "DATA;" not in text:
        return []
    data = text.split("DATA;", 1)[1]
    if "ENDSEC;" in data:
        data = data.split("ENDSEC;", 1)[0]
    records = []
    buf = ""
    in_string = False
    for ch in data:
        if ch == "'":
            in_string = not in_string
        buf += ch
        if ch == ";" and not in_string:
            records.append(" ".join(buf.split()))
            buf = ""
    return records


def step_entities(path: Path):
    """Parse '#n=TYPE(...);' records into {id: (type, body)}.

    Handles simple entities, parenthesised complex entities such as
    '( LENGTH_UNIT() NAMED_UNIT(*) SI_UNIT(...) )', and multi-line records.
    """
    import re
    entities = {}
    for rec in step_records(path):
        m = re.match(r"^#(\d+)\s*=\s*(.*);\s*$", rec)
        if not m:
            continue
        body = m.group(2).strip()
        t = None
        simple = re.match(r"^([A-Z_][A-Z0-9_]*)\s*\(", body)
        complex_ = re.match(r"^\(\s*([A-Z_][A-Z0-9_]*)\s*\(", body)
        if simple:
            t = simple.group(1)
        elif complex_:
            t = complex_.group(1)
        entities[int(m.group(1))] = (t or "COMPLEX", body)
    return entities


def step_counts(path: Path, entity_type: str) -> int:
    """Count entities whose declared type is entity_type (including complex
    parenthesised entities that Open CASCADE writes for units)."""
    count = sum(1 for t, _ in step_entities(path).values() if t == entity_type)
    if count == 0:
        import re
        # Complex entities list their component types inside the parentheses.
        pat = re.compile(r"\b" + re.escape(entity_type) + r"\s*\(")
        count = sum(1 for rec in step_records(path) if re.match(r"^#\d+\s*=\s*\(", rec) and pat.search(rec))
    return count


def step_reference_closure(path: Path):
    """Return (dangling, forward, total_refs) for all #id references.

    Open CASCADE legitimately emits forward references (for example
    SHAPE_DEFINITION_REPRESENTATION points at later B-rep entities), so the
    caller should assert on dangling references, not on forward ones.
    """
    import re
    entities = step_entities(path)
    dangling, forward, total = [], [], 0
    for eid, (_, body) in entities.items():
        # STEP strings are single-quoted with '' escapes; '#' inside them is
        # data (for example a product name like 'a#77b'), not a reference.
        scrubbed = re.sub(r"'(?:[^']|'')*'", "''", body)
        for ref in (int(r) for r in re.findall(r"#(\d+)", scrubbed)):
            total += 1
            if ref not in entities:
                dangling.append((eid, ref))
            elif ref >= eid:
                forward.append((eid, ref))
    return dangling, forward, total


def polygon_area(points) -> float:
    """Shoelace area of a closed 2D polyline (absolute value)."""
    return abs(sum(points[i][0] * points[(i + 1) % len(points)][1]
                   - points[(i + 1) % len(points)][0] * points[i][1]
                   for i in range(len(points))) / 2.0)


def polygon_is_closed(points, tol: float = 1e-6) -> bool:
    if not points:
        return True
    return length(sub(points[0], points[-1])) <= tol


def point_in_polygon(point, polygon) -> bool:
    """Ray-casting inclusion for a 2D point against an arbitrary polygon."""
    x, y = point
    inside = False
    n = len(polygon)
    for i in range(n):
        x1, y1 = polygon[i]
        x2, y2 = polygon[(i + 1) % n]
        if (y1 > y) != (y2 > y):
            xin = (x2 - x1) * (y - y1) / (y2 - y1) + x1
            if x < xin:
                inside = not inside
    return inside


def report() -> str:
    lines = []
    for stem in PART_STEMS + (SET_STEM,):
        header, tris = read_binary_stl(ROOT / f"{stem}.stl") if stem != SET_STEM else (None, None)
        if tris is None:
            continue
        mn, mx, size = bounds(tris)
        r = manifold_report(tris)
        vol = signed_volume(tris)
        lines.append(
            f"{stem}: facets={len(tris)} size={tuple(round(v, 3) for v in size)} "
            f"volume={vol:.2f} mm3 area={area(tris):.2f} mm2 "
            f"boundary={r['boundary']} flipped={r['flipped']} euler={r['euler']} "
            f"z={z_levels(tris)} normals={normal_agreement(tris):.4f}"
        )
    return "\n".join(lines)


if __name__ == "__main__":
    print(report())
