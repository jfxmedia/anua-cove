# Island surf

## Wave motion

The inlet retains its measured wave atlas. Outside it, `src/island-waves.js` samples `land(x,z)` once on a 384 × 384 grid and traces the shoreline where the terrain crosses sea level. A smoothed signed distance steers and slows incoming crests. A small delay along the shore keeps the entire island from breaking simultaneously. Far offshore the field blends back to the open sea.

Every coast samples the same irregular train and the same occasional large sets from `src/sets.js`. Timing is deterministic at a given simulation time. The travel-time field, shoaling and bed height share the original wave texture. The CPU, JavaScript fallback, native kernels and shaders agree on phase and world space. The underlying method approximates refraction. It does not simulate the full offshore water volume.

## Where work happens

- `src/shore-pages.js` maps both surveys into layers of the same texture arrays. The cove keeps 9.375 cm cells. The outer survey covers 136 × 102 m at 26.56 cm per cell. Shaders blend the surveys near the headlands. Preserve the filtering margins when moving a boundary.
- Breaking, return flow, foam, rock contact and wet sand run in the active sectors. The moving wave surface remains global. Distant sectors keep their last state until they wake. At the headlands both pages can be active. The inlet's two specialized shallow-water basins and freshwater course stay where those features exist.
- The reflected wavelet solver moves by whole cells, at 24 samples per metre, with a separate 20 samples per metre wake. Caustics and night flashes track the player. Shore audio uses the local wave direction and the existing voices. Nearby spray candidates refresh when crossing a 4 m boundary. Only strong impacts can produce a brief puff of mist.
- With Three.js r187 and `WEBGL_multi_draw`, opaque scenery tiles, water and the light projector reuse static index buffers. Check the revision-specific adapter in `src/visibility.js` before a Three.js upgrade. Other configurations use the same triangle selections through regular indexed geometry.

## Repeat the checks

Run from the project root with the pinned dependencies and Chromium installed.

```sh
npm run check
npm run check:webgl
node tools/shore-walk.mjs
HZ=60 IMPACTS=1 STUDY_SECONDS=8 node tools/shore-profile.mjs /tmp/cove.json
SHORE_X=0 SHORE_Z=64.8 HZ=60 IMPACTS=1 STUDY_SECONDS=8 node tools/shore-profile.mjs /tmp/lee.json
```

The unit tests trace 360 lines from offshore, check local travel direction outside the inlet and sample seven beaches for two minutes of simulation time. They compare packed native and fallback outputs across sector changes. The offline browser walk runs from the lee beach to swimming depth, throws a stone and checks for an active wake. It renders selected frames and writes images and measurements to `captures/shore-walk/`.

### CPU sample

Local Node and WebAssembly, 480 calls at a simulated 60 Hz after three seconds of warmup, with impacts. The baseline used the same command on a43ae2a. Values include shore simulation and spray. They exclude rendering, sound and game input. The interval is a fixed simulation step. It does not establish a device FPS.

| Player location in metres | Active cells | Mean ms per call | P95 ms |
| --- | ---: | ---: | ---: |
| Previous cove at 5.82, 1.75 | 54,918 | 7.84 | 16.98 |
| Cove at 5.82, 1.75 | 54,918 | 7.30 | 15.77 |
| Both grids at 18, −13 | 56,575 | 7.04 | 15.34 |
| West at −41, 20 | 4,739 | 0.31 | 1.02 |
| East at 41, 20 | 4,834 | 0.30 | 0.88 |
| Lee at 0, 64.8 | 6,050 | 0.32 | 1.00 |

For device comparisons keep the window size and render resolution fixed. Use **M** to confirm the adapter and **B** to run the regular coast walk cold and again after ten minutes. The timed route is in the original cove. Separately cross a headland, swim through the lee breakers and turn back toward the trees. Check for a visible join, missing wakes, a jump in frame time and stale foam.
