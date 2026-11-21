"""Geometry, STEP, STL, and invariant regression tests for the cutter trio.

Run from the repository root:  python3 -m pytest -q tests/
Uses only the standard library plus pytest. tools/geometry_checks.py is a
pure-Python CAD parser, so these checks do not need build123d installed.
"""

from __future__ import annotations

import hashlib
import json
import math
import struct
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))

import geometry_checks as G  # noqa: E402

MODEL = json.loads((ROOT / "assets" / "model.json").read_text())
PARTS = {p["id"]: p for p in MODEL["parts"]}
STEMS = list(G.PART_STEMS)
SET_STEM = G.SET_STEM


def stl(stem):
    return G.read_binary_stl(ROOT / f"{stem}.stl")


@pytest.fixture(scope="module")
def meshes():
    return {stem: stl(stem)[1] for stem in STEMS}


# --------------------------------------------------------------------------
# 1. Binary STL structure and integrity
# --------------------------------------------------------------------------

@pytest.mark.parametrize("stem", STEMS)
def test_binary_stl_has_exact_84_plus_50n_byte_layout(stem):
    path = ROOT / f"{stem}.stl"
    data = path.read_bytes()
    assert len(data) >= 84
    count = struct.unpack_from("<I", data, 80)[0]
    assert len(data) == 84 + 50 * count, "truncated or padded binary STL"
    assert 0 < count < 10000, "plausible facet count"
    assert data[:80].startswith(b"STL Exported by Open CASCADE"), "OpenCascade binary header"
    header, triangles = stl(stem)
    assert len(triangles) == count
    assert "Open CASCADE" in header


@pytest.mark.parametrize("stem", STEMS)
def test_every_stl_facet_has_three_finite_vertices_and_a_unit_normal(stem):
    _, triangles = stl(stem)
    for tri in triangles:
        assert len(tri.vertices) == 3
        for p in tri.vertices:
            assert all(math.isfinite(v) for v in p), "finite coordinates"
            assert all(abs(v) < 1000 for v in p), "coordinates inside sane envelope"
        n = G.length(tri.normal)
        assert abs(n - 1.0) < 1e-4, f"declared normal length {n}"
        assert G.length(G.geometric_normal(tri)) > 1e-9, "non-degenerate triangle"


@pytest.mark.parametrize("stem", STEMS)
def test_declared_facet_normals_match_geometric_winding(stem):
    _, triangles = stl(stem)
    assert G.normal_agreement(triangles) == 1.0, "every facet normal agrees with its winding"


@pytest.mark.parametrize("stem", STEMS)
def test_stl_is_a_watertight_consistently_wound_closed_mesh(stem, meshes):
    r = G.manifold_report(meshes[stem])
    assert r["boundary"] == 0, "no open boundary edges"
    assert r["non_manifold"] == 0, "no non-manifold edges"
    assert r["flipped"] == 0, "no inconsistent edge winding"
    assert r["degenerate"] == 0, "no degenerate triangles"
    assert r["unique_edges"] == 3 * r["triangles"] // 2, "E = 3F/2 for a closed triangle mesh"
    assert G.signed_volume(meshes[stem]) > 0, "outward winding yields positive volume"
    assert G.length(G.normal_flux(meshes[stem])) < 1e-3, "net normal flux is zero"


@pytest.mark.parametrize("stem", STEMS)
def test_stl_bounds_equal_the_step_measured_model_json(stem, meshes):
    mn, mx, size = G.bounds(meshes[stem])
    part = PARTS[stem]
    for i in range(3):
        assert mn[i] == pytest.approx(part["bbox_min"][i], abs=0.01), f"min[{i}]"
        assert mx[i] == pytest.approx(part["bbox_max"][i], abs=0.01), f"max[{i}]"
        assert size[i] == pytest.approx(part["size"][i], abs=0.01), f"size[{i}]"


@pytest.mark.parametrize("stem", STEMS)
def test_stl_volume_and_surface_area_agree_with_step_solid(stem, meshes):
    part = PARTS[stem]
    assert G.signed_volume(meshes[stem]) == pytest.approx(part["volume_mm3"], abs=0.2)
    assert G.area(meshes[stem]) > 0
    # A closed surface of positive volume has more area than its bounding box top.
    mn, mx, _ = G.bounds(meshes[stem])
    assert G.area(meshes[stem]) > (mx[0] - mn[0]) * (mx[1] - mn[1]) / 4


@pytest.mark.parametrize("stem", STEMS)
def test_flat_bottom_at_z0_and_declared_height_levels(stem, meshes):
    tris = meshes[stem]
    levels = G.z_levels(tris)
    assert levels[0] == 0.0, "flat bottom at z = 0"
    assert levels[-1] == 18.0, "18 mm tall cutter"
    assert 3.0 in levels, "3 mm press lip level"
    assert set(levels) == {0.0, 3.0} | set(PARTS[stem]["levels"]), "all plan levels exist in the mesh"
    bottom = G.flat_faces_at(tris, 0.0)
    assert bottom, "z = 0 has real bottom triangles"
    for tri in bottom:
        assert G.unit(G.geometric_normal(tri))[2] < -0.99, "bottom faces point down"


@pytest.mark.parametrize("stem", STEMS)
def test_press_lip_is_wider_than_the_cutting_blade(stem, meshes):
    # The 3 mm lip is a scaled-up outline. Its z=3 footprint must strictly
    # contain the z=18 top blade footprint in the measured plan sections.
    part = PARTS[stem]
    lip = max((f for f in part["plan"] if f["z"] == 3.0), key=lambda f: f["area"])
    blade = max((f for f in part["plan"] if f["z"] == 18.0), key=lambda f: f["area"])
    assert G.polygon_area(lip["outer"]) > G.polygon_area(blade["outer"])
    for point in blade["outer"]:
        assert G.point_in_polygon(point, lip["outer"]), "blade outline stays inside the press lip"


@pytest.mark.parametrize("stem", STEMS)
def test_all_plan_polygons_are_closed_with_positive_area(stem):
    part = PARTS[stem]
    for face in part["plan"]:
        for ring in [face["outer"], *face["holes"]]:
            assert len(ring) >= 3, "polygon has at least 3 points"
            assert G.polygon_is_closed(ring), "plan ring is explicitly closed"
            assert G.polygon_area(ring) > 0, "plan ring has nonzero area"
            assert all(math.isfinite(v) for p in ring for v in p)
        net = G.polygon_area(face["outer"]) - sum(G.polygon_area(h) for h in face["holes"])
        assert net == pytest.approx(face["area"], abs=0.05), "stored face area equals outer minus holes"


@pytest.mark.parametrize("stem", STEMS)
def test_blade_wall_thickness_is_measured_and_positive(stem):
    part = PARTS[stem]
    wall = part["wall"]
    assert wall["min"] > 0, "positive minimum wall"
    assert wall["min"] <= wall["mean"] + 1e-9, "minimum does not exceed mean"
    assert wall["min"] < G.DESIGNED_BLADE_MM, "star points are thinner than the 0.9 mm design"
    assert wall["mean"] > 0
    # Recompute the area-based mean from the plan rings at the blade top.
    blade = max((f for f in part["plan"] if f["z"] == 18.0), key=lambda f: f["area"])
    outer, inner = blade["outer"], blade["holes"][0]
    perim_o = sum(G.length(G.sub(outer[(i + 1) % len(outer)], outer[i])) for i in range(len(outer)))
    perim_i = sum(G.length(G.sub(inner[(i + 1) % len(inner)], inner[i])) for i in range(len(inner)))
    mean = (G.polygon_area(outer) - G.polygon_area(inner)) / ((perim_o + perim_i) / 2)
    assert mean == pytest.approx(wall["mean"], abs=0.01)


@pytest.mark.parametrize("stem", STEMS)
def test_every_single_cutter_fits_the_100mm_build_envelope(stem, meshes):
    _, _, size = G.bounds(meshes[stem])
    assert max(size) <= G.LIMIT_MM
    assert PARTS[stem]["valid"] is True
    assert PARTS[stem]["solids"] == 1


# Literal SHA-256 pins of the valid binary STL artifacts. Recompute only after
# an intentional generator change that has been verified with build123d.
EXPECTED_STL_SHA256 = {
    "cutter_1_benzene_ring": "8afe3a6ca50bbf26bad225407a189bceead2f7a0bf1df4a7b9b3c8dc14320440",
    "cutter_2_octagram_star": "ced8697f018ac123772e64753e423a53cf7b6ffc7ab72bc586e0b3bb2ad965eb",
    "cutter_3_erlenmeyer_flask": "40b03204206c6d56daf9840ad9c87e1c6342314e37b170edbeab2927c7ba2b5a",
}

EXPECTED_STEP_SHA256 = {
    "cutter_1_benzene_ring": "fb0872484a2cc11850314c7ffe9713f93dc49998d99de84a5364f367f6dba364",
    "cutter_2_octagram_star": "35e1023265730408cd1768260ef715d7869b97a6e0928725de3e199b998636b8",
    "cutter_3_erlenmeyer_flask": "acef7f94e34b9c6d51fbab7984112f37b8c96fa913d1ce0eee9e73919a4bb0e5",
    "bakebuild_3_cookie_cutters_set": "be5564e0f87bd981fb55756b47932b9ba6da2196518439efe1fbd13e59683c5e",
}


@pytest.mark.parametrize("stem", STEMS)
def test_stl_bytes_are_not_corrupted(stem):
    """A binary STL whose facet count and closed topology both hold is intact."""
    _, triangles = stl(stem)
    assert len(triangles) > 0
    assert G.manifold_report(triangles)["boundary"] == 0
    assert G.signed_volume(triangles) == pytest.approx(PARTS[stem]["volume_mm3"], abs=0.2)
    assert hashlib.sha256((ROOT / f"{stem}.stl").read_bytes()).hexdigest() == EXPECTED_STL_SHA256[stem]


@pytest.mark.parametrize("stem", STEMS + [SET_STEM])
def test_step_bytes_match_the_pinned_sha256(stem):
    assert hashlib.sha256((ROOT / f"{stem}.step").read_bytes()).hexdigest() == EXPECTED_STEP_SHA256[stem]


# --------------------------------------------------------------------------
# 2. STEP file verification
# --------------------------------------------------------------------------

@pytest.mark.parametrize("stem", STEMS + [SET_STEM])
def test_step_has_valid_iso10303_21_envelope_and_units(stem):
    text = (ROOT / f"{stem}.step").read_text()
    assert text.startswith("ISO-10303-21;")
    assert "HEADER;" in text and "DATA;" in text
    assert text.rstrip().endswith("END-ISO-10303-21;")
    assert "FILE_SCHEMA(('AUTOMOTIVE_DESIGN" in text
    assert "10303 214" in text, "AP214 schema identifier"
    assert "SI_UNIT(.MILLI.,.METRE.)" in text, "millimetre unit declared"
    assert text.count("ENDSEC;") == 2


@pytest.mark.parametrize("stem", STEMS + [SET_STEM])
def test_step_entity_ids_are_dense_and_all_references_resolve(stem):
    path = ROOT / f"{stem}.step"
    entities = G.step_entities(path)
    ids = sorted(entities)
    assert ids == list(range(1, len(ids) + 1)), "dense sequential entity ids"
    dangling, forward, total = G.step_reference_closure(path)
    assert dangling == [], f"dangling references: {dangling[:5]}"
    assert total > 100, "real reference graph"
    assert forward, "OpenCascade STEP legitimately uses forward references"


@pytest.mark.parametrize("stem", STEMS)
def test_single_cutter_step_has_one_valid_manifold_solid_brep(stem):
    path = ROOT / f"{stem}.step"
    assert G.step_counts(path, "MANIFOLD_SOLID_BREP") == 1
    assert G.step_counts(path, "CLOSED_SHELL") == 1
    assert G.step_counts(path, "ADVANCED_FACE") == PARTS[stem]["faces"]
    assert G.step_counts(path, "CARTESIAN_POINT") > 0
    assert G.step_counts(path, "VERTEX_POINT") > 0
    assert G.step_counts(path, "EDGE_CURVE") > 0
    assert G.step_counts(path, "PRODUCT") >= 1


def test_assembly_step_has_three_solids_and_a_wider_footprint():
    path = ROOT / f"{SET_STEM}.step"
    assert G.step_counts(path, "MANIFOLD_SOLID_BREP") == 3
    assert G.step_counts(path, "CLOSED_SHELL") == 3
    assert MODEL["set"]["solids"] == 3
    assert MODEL["set"]["valid"] is True
    assert MODEL["set"]["size"][0] > G.LIMIT_MM, "the display set is deliberately wider than one build plate"
    assert MODEL["set"]["size"][0] == pytest.approx(267.0, abs=0.01)
    assert MODEL["set"]["volume_mm3"] == pytest.approx(
        sum(p["volume_mm3"] for p in MODEL["parts"]), abs=0.2), "assembly volume is the sum of its parts"


@pytest.mark.parametrize("stem", STEMS)
def test_step_cartesian_points_match_stl_bounds(stem, meshes):
    import re
    entities = G.step_entities(ROOT / f"{stem}.step")
    coords = []
    for _, body in entities.values():
        m = re.match(r"^CARTESIAN_POINT\('',\(([^)]*)\)\)", body)
        if m:
            vals = [float(v) for v in m.group(1).split(",")]
            if len(vals) == 3:
                coords.append(vals)
    assert coords, "STEP has Cartesian points"
    mn, mx, _ = G.bounds(meshes[stem])
    for i in range(3):
        assert min(c[i] for c in coords) == pytest.approx(mn[i], abs=0.01)
        assert max(c[i] for c in coords) == pytest.approx(mx[i], abs=0.01)


# --------------------------------------------------------------------------
# 3. Generator and inspector reproducibility
# --------------------------------------------------------------------------

def test_generator_defines_all_three_cutters_and_the_fusering_sibling():
    source = (ROOT / "generate_cutters.py").read_text()
    for stem in STEMS:
        assert f"{stem}.step" in source
        assert f"{stem}.stl" in source
    assert f"{SET_STEM}.step" in source
    assert "fusering_astrolabe_keyring.step" in source
    assert "RegularPolygon" in source and "Mode.SUBTRACT" in source
    assert "extrude(amount=3.0)" in source, "press lip"
    assert "extrude(amount=18.0)" in source, "blade"
    assert "0.9" in source, "designed blade thickness"


def test_generator_profile_coordinates_match_the_shipped_step_bounds():
    source = (ROOT / "generate_cutters.py").read_text()
    # Cutter 1: hexagon radius 38, so width 76 and depth 38*sqrt(3) = 65.818.
    assert "radius=38.0" in source
    assert PARTS["cutter_1_benzene_ring"]["size"][0] == pytest.approx(76.0, abs=0.01)
    assert PARTS["cutter_1_benzene_ring"]["size"][1] == pytest.approx(38.0 * math.sqrt(3), abs=0.01)
    # Cutter 2: 42 mm outer star points plus a 3.2 mm lip gives 45.2 mm half width.
    assert "r_base = 42.0 if i % 2 == 0 else 25.0" in source
    assert "3.2" in source
    assert PARTS["cutter_2_octagram_star"]["size"][0] == pytest.approx(90.4, abs=0.01)
    # Cutter 3: lip spans x [-39, 39] and y [-43, 44].
    assert "(-18, 44), (18, 44)" in source
    assert PARTS["cutter_3_erlenmeyer_flask"]["size"] == pytest.approx([78.0, 87.0, 18.0], abs=0.01)


def test_inspector_measures_three_parts_and_the_set():
    source = (ROOT / "tools" / "inspect_cad.py").read_text()
    for stem in STEMS:
        assert f'"{stem}"' in source
    assert "import_step" in source and "shapely" in source
    assert "limit_mm" in source
    assert MODEL["limit_mm"] == 100
    assert len(MODEL["parts"]) == 3
    assert len({p["id"] for p in MODEL["parts"]}) == 3
    assert MODEL["set"]["file"] == f"{SET_STEM}.step"


def test_model_json_plan_levels_and_wall_stats_are_consistent():
    for stem in STEMS:
        part = PARTS[stem]
        assert part["levels"] == sorted(set(round(f["z"], 4) for f in part["plan"]))
        assert part["bbox_max"][2] - part["bbox_min"][2] == pytest.approx(18.0, abs=0.01)
        assert part["bbox_min"][2] == 0.0
        assert part["faces"] > 0 and part["solids"] == 1
        assert part["wall"]["min"] > 0 and part["wall"]["mean"] > 0
        assert part["size"] == [pytest.approx(part["bbox_max"][i] - part["bbox_min"][i], abs=0.011) for i in range(3)]


def test_assembly_offsets_are_95mm_apart_and_centered_on_the_middle_cutter():
    source = (ROOT / "generate_cutters.py").read_text()
    assert "Location((-95, 0, 0))" in source
    assert "Location((0, 0, 0))" in source
    assert "Location((95, 0, 0))" in source
    assert MODEL["set"]["bbox_min"][0] == pytest.approx(-133.0, abs=0.01)
    assert MODEL["set"]["bbox_max"][0] == pytest.approx(134.0, abs=0.01)


# --------------------------------------------------------------------------
# 4. Geometry helper unit and regression tests
# --------------------------------------------------------------------------

def test_vector_helpers_are_exact_and_reject_zero_vectors():
    assert G.sub((3, 4, 5), (1, 1, 1)) == (2, 3, 4)
    assert G.cross((1, 0, 0), (0, 1, 0)) == (0, 0, 1)
    assert G.dot((1, 2, 3), (4, 5, 6)) == 32
    assert G.length((3, 4, 0)) == 5
    assert G.unit((0, 0, 7)) == (0.0, 0.0, 1.0)
    with pytest.raises(ValueError):
        G.unit((0, 0, 0))


def test_signed_volume_of_unit_tetrahedron_and_orientation_reversal():
    tet = [
        G.Triangle((0, 0, 1), ((0, 0, 0), (1, 0, 0), (0, 1, 0))),
        G.Triangle((0, 1, 0), ((0, 0, 0), (0, 1, 0), (0, 0, 1))),
        G.Triangle((1, 0, 0), ((0, 0, 0), (0, 0, 1), (1, 0, 0))),
        G.Triangle((1, 1, 1), ((1, 0, 0), (0, 1, 0), (0, 0, 1))),
    ]
    assert G.signed_volume(tet) == pytest.approx(1 / 6, abs=1e-12)
    flipped = [G.Triangle(t.normal, (t.vertices[0], t.vertices[2], t.vertices[1])) for t in tet]
    assert G.signed_volume(flipped) == pytest.approx(-1 / 6, abs=1e-12)


def test_manifold_report_detects_open_flipped_and_degenerate_meshes():
    tri = G.Triangle((0, 0, 1), ((0, 0, 0), (1, 0, 0), (0, 1, 0)))
    assert G.manifold_report([tri])["boundary"] == 3
    # A neighbour that traverses the shared edge in the same direction is a
    # winding error; one that traverses it in the opposite direction is fine.
    same = G.Triangle((0, 0, 1), ((0, 0, 0), (1, 0, 0), (0, -1, 0)))
    opposite = G.Triangle((0, 0, 1), ((1, 0, 0), (0, 0, 0), (0, -1, 0)))
    assert G.manifold_report([tri, same])["flipped"] == 1
    assert G.manifold_report([tri, opposite])["flipped"] == 0
    degenerate = G.Triangle((0, 0, 1), ((0, 0, 0), (1, 0, 0), (2, 0, 0)))
    assert G.manifold_report([degenerate])["degenerate"] == 1


def test_polygon_area_and_inclusion_are_exact():
    square = [(0, 0), (4, 0), (4, 4), (0, 4), (0, 0)]
    assert G.polygon_area(square) == 16.0
    assert G.polygon_is_closed(square)
    assert G.point_in_polygon((2, 2), square)
    assert not G.point_in_polygon((5, 5), square)
    assert not G.polygon_is_closed(square[:-1])


def test_binary_stl_reader_rejects_truncated_and_bad_count_files(tmp_path):
    good = (ROOT / "cutter_3_erlenmeyer_flask.stl").read_bytes()
    bad = tmp_path / "bad.stl"
    bad.write_bytes(good[:-1])
    with pytest.raises(ValueError, match="expected"):
        G.read_binary_stl(bad)
    header_only = tmp_path / "header.stl"
    header_only.write_bytes(good[:80] + struct.pack("<I", 0))
    _, tris = G.read_binary_stl(header_only)
    assert tris == []
    tiny = tmp_path / "tiny.stl"
    tiny.write_bytes(b"x")
    with pytest.raises(ValueError, match="truncated"):
        G.read_binary_stl(tiny)


def test_step_reference_closure_detects_a_dangling_reference(tmp_path):
    step = tmp_path / "x.step"
    step.write_text("ISO-10303-21;\nDATA;\n#1=POINT('',#99);\nENDSEC;\nEND-ISO-10303-21;\n")
    dangling, forward, total = G.step_reference_closure(step)
    assert dangling == [(1, 99)]
    assert forward == []
    assert total == 1
