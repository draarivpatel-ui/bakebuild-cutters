# BakeBuild Parametric Cookie Cutter Trio

Three original parametric 3D-printable cookie cutters modeled with OpenCascade (`build123d`), each within the 100x100x100mm build volume with a 3.0mm ergonomic press lip and 0.9mm tapered cutting blade.

1. `cutter_1_benzene_ring.step` (76.0 x 65.8 x 18 mm): hexagonal chemistry benzene ring cutter with internal bond stamp ribs.
2. `cutter_2_octagram_star.step` (90.4 x 90.4 x 18 mm): 8-pointed compass star cookie cutter.
3. `cutter_3_erlenmeyer_flask.step` (78.0 x 87.0 x 18 mm): laboratory Erlenmeyer flask cookie cutter.
4. `bakebuild_3_cookie_cutters_set.step`: combined 3-cutter assembly STEP file, laid out 95 mm apart for display (267 mm wide, so print the single cutters).

Sizes above are measured from the STEP files by `tools/inspect_cad.py`. The blade is designed at 0.9 mm; the thinnest wall measured in the plan sections is 0.41 mm (cutter 2), 0.77 mm (cutter 3) and 0.78 mm (cutter 1).

## Interactive inspector

`index.html` is a static page (3D viewer, plan view, measurements, downloads) served by GitHub Pages. To run it locally, serve the folder with `python3 -m http.server` and open `http://localhost:8000/`.

## FDM printability lab

The page's FDM printability lab (`assets/cutter-lab.js`, pure deterministic ESM, no dependencies) audits the measured geometry: a 3-cutter x nozzle x filament comparator table with shoelace cross-section areas and perimeters recomputed live from `assets/model.json`, lip-to-blade mechanical advantage, wall-to-nozzle ratios with honest FAIL/TIGHT/GOOD statuses (cutter 2's 0.406 mm wall fails on 0.60 and 0.80 mm nozzles), build-plate headroom, solid filament mass and cost estimates. Two interactive SVG charts plot the wall-clearance frontier and the grip-vs-edge pressure profile. A proof-brief exporter stamps one canonical SHA-256 digest across the on-page fingerprint, JSON, formula-safe CSV and Markdown exports, with a verify button and a one-unit tamper demo. Lab state persists in a fail-closed `#bbclab=` URL hash, and an in-page runner executes 32 deterministic self-tests.

![BakeBuild CAD Render](./bakebuild_cutters_cad.png)

## Testing

- `npm test` runs the Node suite (`node --test`, 448 tests): unit tests for `assets/ui.js` and `assets/cutter-lab.js` (SHA-256 against node:crypto over a 256-length sweep, canonical JSON, the hash codec, geometry cross-checks, the nozzle x filament matrix, CSV safety and digest parity), DOM interaction tests, page contracts and repository compliance scans.
- `python3 -m pytest -q tests/` runs the 66-test geometry suite over the shipped STEP and STL files via `tools/geometry_checks.py` (standard library plus pytest; build123d is not required).
- `python3 tools/inspect_cad.py` regenerates `assets/model.json` from the STEP files (needs build123d and shapely).
- `DEVPOST_UPGRADE.md` records the repair log and verification for this revamp.
