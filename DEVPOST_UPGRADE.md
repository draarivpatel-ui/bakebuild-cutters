# BakeBuild Cutters Upgrade Record

## Completed changes

- Fixed the cutter 1 bond stamp arms that protruded about 0.69 mm outside the blade wall between z=3 and z=12. The stamp bar is now 66.0 mm long (was 68.0), so its ends bond about 0.6 mm into the wall instead of poking past it. The STEP files and the cutter 1 STL were regenerated with build123d; the cutter 2 and cutter 3 STLs came out byte identical, which confirms deterministic tessellation.
- Regenerated `assets/model.json` from the new STEP geometry with `tools/inspect_cad.py`. The four 0.4157 mm2 sliver faces at z=12 are gone; that section is now a single 260.2 mm2 face.
- Hardened `tools/geometry_checks.py`: non-finite STL coordinates are rejected at parse time, zero declared normals and degenerate facets count as disagreements instead of crashing, an empty triangle soup returns a zero bounds, `#id` text inside quoted STEP strings is no longer read as a reference, and an empty polygon counts as closed.
- Fixed the DOM test harness: `withDom` now saves and restores property descriptors (`navigator` is a getter-only global on modern Node), element `textContent` materializes a real text node so deep-text walks match browser behavior, the file inventory skips generated caches and binary files, and the `fmtBytes` fixture expects the correct one-decimal value.
- Accessibility pass on `index.html`, `assets/ui.js` and `assets/viewer.js`: tabs and panels now carry `tab`/`tabpanel` roles with `aria-controls`/`aria-labelledby` wiring, the camera view group is exposed as a group, the keyboard-operable 3D canvas uses `role="application"`, every download link is labelled with its filename, the measurements table region is keyboard scrollable, the WebGL fallback hides the toolbar separators, and the Top camera preset keeps an upright view instead of a 45 degree roll.
- `generate_cutters.py` header comments now state the measured sizes, and the sibling fusering-compass export is skipped cleanly when that checkout is absent.
- Page headings stand alone: the helper lines under the title and each section heading were removed, and the build-fit note moved below its content.

## Verification

Run the suites:

```
npm test                          # node --test: helpers, DOM, contracts, compliance
python3 -m pytest -q tests/       # geometry, STEP, STL and invariant tests
python3 tools/geometry_checks.py  # standalone STL/STEP report
```

At the time of this upgrade all 96 tests passed. The current suite counts are in README.md. Headless Chrome at 1280x800 and 390x844 reports zero console errors and no horizontal overflow.

## What was not verified

- The regenerated binaries changed only where the stamp fix required; STEP headers carry a fresh export timestamp. The new STEP files were not opened in a slicer.
- `assets/model.json` must be regenerated with `tools/inspect_cad.py` after any generator change; it is measured data, not typed values.
