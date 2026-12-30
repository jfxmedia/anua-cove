# Measuring Cove on Android and Windows

Use this workflow during development and review. Keep [release steps](../HOSTING.md#updating-the-cove) separate. Reuse measurements for identical inputs. Keep captures, traces and individual device reports private.

## Mobile water research

Start each water task with a specific question from the current code, device trace or [beach footage](../SHORE-WATER-REFERENCE.md). Check for newer work on that question in graphics and coastal engineering, the [Chrome WebGPU release notes](https://developer.chrome.com/docs/web-platform/webgpu/news) and Android GPU guidance. Recheck when the limiting stage or proposed method changes. In the PR or handoff, link the relevant sources, give their date or version, state what was tested and identify the finding that changed or confirmed the decision. Flag abstract-only evidence and missing device measurements.

### Examples from the December 2026 review

The paper comparisons below use author abstracts. Treat proposed methods as experiments until measured on the target device.

- **Can the solver keep a wave intact?** [Shallow-water characteristics](https://www.clawpack.org/riemann_book/html/Shallow_water.html) predict a small long wave travels at √(gh) in still water. The [surf pulse test](../../tests/coast-performance.test.mjs) compares JS and Wasm every step and checks travel and crest height independently. In the flat-bed test at depths of 10 and 40 cm, v0.139 retained 77% and 68% of the initial peak after two seconds. Those are regression baselines including drag and numerical damping. They do not establish how much energy real breakers lose. After changes to [hydrostatic reconstruction](https://publications.imp.fu-berlin.de/478/), [check](../../tests/surf-flux.test.mjs) that a lake stays still over uneven ground, depths remain nonnegative and a closed basin conserves water and tracer mass.
- **Does a boundary reflect waves?** [Jeschke and Wojtan (2023)](https://doi.org/10.1145/3592098) separate bulk flow from dispersive waves. [Wang et al. (2026)](https://doi.org/10.1145/3842540) describe artificial reflections when 2D and 3D wave dynamics disagree. For Cove, follow one crest across the edge of the local solve. Compare arrival, reflected height and the returning sheet with the same forcing. Check for a second crest caused by the boundary before adding more spray or foam.
- **Would GPU simulation help?** The [FluxCell preprint (2026)](https://doi.org/10.31223/x56z5t) reports a tiled WebGPU step without per-step readback on an integrated laptop GPU. A phone trial must include the competing sea pass and the cost of keeping player contact current. In [Cove's pipeline](../../src/swash.js), dispatch-to-commit includes time until the main thread picks up the reply. Time the worker solve, reply delivery and delay to the next frame separately before moving work.
- **What makes the sea pass expensive?** [Android's Adreno guide](https://developer.android.com/agi/frame-trace/renderpasses) separates vertex binning, fragment shading and tile memory traffic. Where counters are unavailable, vary one cost at a time. Hold mesh and effect sizes fixed when testing pixel cost. If shading dominates, try [lower precision for bounded colour terms](https://developer.android.com/games/optimize/optimization-tips) with [optional WGSL f16](https://developer.chrome.com/blog/new-in-webgpu-120). Keep the full-precision path and preserve depth, wave phase and physics. Check highlights in motion and compare sustained frame times below.

## 1. Define a comparison

Write one hypothesis and the player-visible failure it addresses. Choose a primary metric before changing code. For example, reducing the cost of the sea pass should reduce GPU time in a fixed beach view. Moving shore work off the critical path should reduce long frames in the same view. Each needs a different measurement.

| Path | Reference | Target | Also exercise |
| --- | --- | --- | --- |
| Android Chrome, touch | 100%, Balanced, Adaptive on a fresh profile | 33.3 ms for 30 FPS | Smooth at 75%, Max Auto after settling, saved overrides, rotation, two thumbs and resume |
| Windows Chrome app, /pc/ | 100%, Full, Standard on a fresh profile | 16.7 ms for 60 FPS | Selected GPU, plugged-in power mode, saved settings, mouse capture, focus return and the portable fallback |

Targets describe frame budgets. Measure the actual refresh rate and cadence. Match the same build inputs, route, noon clock, first-person camera, seed, actions and elapsed simulation time. Preserve collisions, water levels, movement and saved state across visual profiles. Include a quick reversal, a turn into foliage, repeated wading and a dive when testing shared simulation changes.

## 2. Check correctness locally

Run the [integration and browser checks](../../CONTRIBUTING.md#checks-and-review) relevant to the change. For shared renderer or device changes, exercise both the touch and desktop paths. Use `PC_FALLBACK=1 npm run check:pc` for device negotiation changes. Keep the common breaker kernel within the [16 KiB baseline](../WEBGPU.md#compute-limits). Validate granted limits, both material layouts where available and the first rendered frame. A higher device ceiling alone establishes no speed gain.

Keep a matched frame and short motion comparison for visual changes. Inspect moving foam, clear gaps, reflections and contact shadows. Software rendering can verify correctness. Report physical speed separately, and mark missing device measurements explicitly.

## 3. Measure sustained play

- Record revision, OS and browser versions, adapter, driver if available, display refresh rate, power mode, charging, cooling, orientation, output and internal pixels, MSAA, effects, GI and reflection timing. Keep brightness and background load comparable. Distinguish cold startup from a cool device.
- At fixed settings, run the three-window beach test and the **B** walk while cool and after ten minutes of play. Match the thermal starting condition between builds. Alternate build order and repeat noisy results. For Auto, also record the quality trajectory in ordinary play. Benchmarks hold the starting scale fixed.
- Compare each run's frame median, P95, P99, missed budgets and frames over 50 ms. Include variation across runs, GPU sample counts, active pass costs, draws and triangles. Compare equal elapsed time. Never add overlapping CPU and GPU timings. A sampled GPU sum excludes browser composition and queue delays.
- Check worker jobs, fallback counts, shore duration and the four shore/mirror combinations. For a focused comparison of scheduling, run the same local view with `?shoreWorker=0` (local), `?shoreWorker=1` (parallel) or `?shoreWorker=2` (deferred) on a worker-capable device. Confirm jobs actually ran. A long interval tagged with an update can include earlier queued work.

### Reproduce a walking hitch

1. In **M** or the gear menu run **Test beach movement** on the default route. Three 12-second passes each warm up for two seconds and then steer through two loops with the ordinary player controller. Keep the game in the foreground. For a stationary control use **Test beach performance**.
2. **Save measurements** keeps the JSON on the device. Check the route, graphics settings, shore mode and completed jobs. Compare against the previous schedule on the same build and hardware. Use `/pc/?shoreWorker=1` on Windows or `/gpu/?shoreWorker=2` on Android. Repeat in reverse order. Use **I** or **Show performance** to isolate the 550 ms HUD refresh.
3. Compare P95 absolute change between adjacent frame intervals, P99 frame time and missed 16.7 or 33.3 ms budgets. A slow run starts above 1.5 times that pass's median and ends on the first normal interval. The report counts 400–650 ms gaps between run starts to check for roughly twice-per-second hitches. No comparison spans a reset. A steady slow game can have few runs, so always check absolute budgets.
4. Match `frameIntervalsMs[i]` with `cove.workload[i]`. The latter includes the browser animation timestamp interval (`rafMs`), camera route position, water depth, HUD refresh, dispatch, commit and elapsed time from dispatch to commit. The groups overlap. A high slow-frame share is a lead for tracing, not proof of cause. Neither clock measures final display presentation. Record a system trace for visible tearing with even intervals.

### Whole-island comparisons

Open **M** or the touch settings. Choose **Test whole island** for one 90-second lap or **Island endurance** for ten laps (15 minutes). Keep the game in the foreground. A resize or hidden tab cancels the test. Each stop has two seconds to settle and eight seconds of measured movement or camera rotation. The nine stops cover the beach, brush, a jungle sprint, fast turns, diving, climbing, the summit, sunset and a large wave. The scene changes are intentional. A lap contains about 72 measured seconds. Use **Beach movement** for uninterrupted shore pacing.

The chart plots peak frame intervals against the platform budget. Compare the same device, driver, render size, effect targets and settings. The table shows the final lap. The local summary compares first and last lap P95 and the previous matching run when available. Sparse runs and missing actions do not overwrite a good baseline. Only a compact comparison is saved automatically per test type. Neither island test uses the invitation service.

**Save measurements** includes scene offsets into `frameIntervalsMs`, each scene's worst frame, timing distributions, GPU samples and optional Chrome JS heap snapshots. The quick test includes aligned per-frame work. Endurance discards that work after each stop to bound retained objects. Frame statistics exclude settling. Scene activity counters include settling. Basin snapshots describe the final scene. A heap increase alone cannot distinguish collection timing, test buffers, thermal throttling or a leak. Repeat with a system trace and compare the same stop on successive laps.

For an experimental camera-reprojection comparison, add `?temporal=1` and select a render scale below 100%. This adds two display-size RGBA8 targets and a pass. Check moving foam, canopy edges, a quick reversal and a camera cut against the same scale with the flag removed. Opaque depth cannot track individual waves and leaf motion. Leave this off for baseline runs. Native resolution always uses the original output path.

### Isolate the WebGPU experiments

Use a normal visit for the full reference. Change one query at a time on the same route, save and wave. The switches do not change world generation, shore physics, object IDs or saved quality choices.

| Query | Work being tested | Check before enabling by default |
| --- | --- | --- |
| `?adaptiveWater=1` | Skip film shading on clear wet columns after lighting, refraction and both displaced foam samples. Skip a stationary ripple update only after checking the nine-point stencil, both time levels, walls and forcing. | Compare the retreat, next arrival, rock wakes and the gap under the lip. Measure sea and ripple GPU time separately. |
| `?gpuFoliage=1` | Cull eligible forest batches on the GPU and draw surviving instances indirectly in source order. Shadow, mirror and unsupported batches keep their existing CPU paths. | Time the inland turn and verify canopy coverage. GPU-selected leaves count towards draws but are excluded from CPU triangle totals. |
| `?clusterLod=1` | Select terrain and headland index clusters using projected height error. Keep shared boundary samples, the nearest 20 m and the tidal band at full detail. | Check ridge silhouettes and reflections. Compare gather cost, memory and triangles. More index ranges can outweigh fewer triangles. |
| `?upscale=reconstruct&msaa=1` | [Reproject stable surfaces](MOTION-INPUTS.md) and filter current samples on moving water, foliage and rejected pixels. | Compare with `?upscale=control&msaa=1` at identical scale below 100%. Inspect turns, waving fronds and exposed wet sand. |

The water path adapts [Epic’s water classification](https://dev.epicgames.com/documentation/unreal-engine/single-layer-water-shading-model-in-unreal-engine) to the existing fragment pass. This avoids another target and pass on [tile-based GPUs](https://developer.android.com/agi/frame-trace/renderpasses). Terrain borrows the projected-error approach from [Nanite](https://dev.epicgames.com/documentation/en-us/unreal-engine/nanite-virtualized-geometry-in-unreal-engine) for existing indexed surveys. It does not stream arbitrary meshes. The shared Wasm foam kernel evaluates the two transfer limits in parallel with SIMD while retaining the same neighbour order as JS.

`npm run check:webgpu` includes the water guard cases. Use `PREVIEWS=1` only for an explicitly requested visual check. Run `node tools/check-gpu-foliage.mjs` for compute parity and the [combined numeric test](MOTION-INPUTS.md#verification) to verify the switches together.

### Run the comparisons on real hardware

Open the [Galaxy test](https://anua-cove.jesf777.workers.dev/gpu/?verify&trials=1) or [G16 test](https://anua-cove.jesf777.workers.dev/pc/?verify&trials=1) in Chrome. Check the reported adapter and keep each device in a fixed orientation with comparable cooling, brightness and power. These verification links use one repeatable sea, disable the mesh overlay and bypass saved settings. Normal visits keep the saved choices. No invitation or upload is involved.

- **Coast walks only** runs eleven 40-second B walks. Use this to screen candidates. It cannot establish sustained gains.
- **Full test** adds the three-window beach movement and stationary tests to every walk. It repeats the sequence in the same order, with over 20 minutes of foreground play between matching runs. Allow 41 minutes plus loading. Start cool. Only the first reference starts cool, so repeat isolated comparisons from matched temperatures before promoting a setting. Keep the tab in front. The screen wake lock is best effort. Stopping a route leaves previous rows available to save.
- The native group uses 4× MSAA. Compare the previous scalar foam transfer to the current SIMD transfer, then each rendering switch independently and the three together. The 75% group separates reduced resolution, single sampling, reconstruction, the three switches with single sampling and all features together. Both groups use identical simulation clocks, shore capacity and collision geometry.
- **Save local comparison** downloads one private JSON. Keep it outside Git. Run `node tools/compare-device-trials.mjs phone.json laptop.json` locally. The tool checks matching conditions and reports changes by mode and pass. Per-device deltas are in milliseconds and percentage points of frames over 50 ms. A software adapter cannot establish physical performance. Verify actual hardware separately because a route or browser label alone cannot identify it.
- Check the foam fork, draining gaps, contact shadows, canopy motion and distant rock edges during the same walk. Check individual and combined changes. Keep a setting experimental if the speed gain is noisy, stalls increase or realism is uncertain. The runner never changes defaults.

The adaptive water switch is a [WGSL pipeline override](https://www.w3.org/TR/WGSL/#override-declarations) for normal sea and ripple materials. This makes its value constant at pipeline creation. The compiler can remove unused branches. Count any speed improvement only after timing the affected passes. The earlier scalar control changes only the foam transfer bounds.

## 4. Trace the limiting stage

| Observation | Next experiment |
| --- | --- |
| GPU time tracks pixel count | Hold effects fixed, vary scene resolution and record actual secondary target sizes. Isolate sea shading, opaque scenery, MSAA resolves and attachment traffic one at a time. Inspect visual differences. |
| Slow frames persist at lower resolution | Correlate main-thread tasks, worker completion, Wasm, allocations, uploads, queue submission and presentation. Try batching or reuse before adding threads. |
| Performance decays with time | Compare thermal state and frequency traces at the same camera pose. Evaluate adaptive quality separately from fixed-quality speed. |
| Average looks fine but motion hitches | Inspect presented frame intervals, missed refreshes, first-use compilation, input and queue depth. Repeat without tracing to quantify profiler overhead. |

Start with [Chrome Performance](https://developer.chrome.com/docs/devtools/performance/overview) and Cove's sampled timestamps. For Android use [Android Performance Analyzer](https://developer.android.com/android-performance-analyzer) and [Perfetto FrameTimeline](https://perfetto.dev/docs/data-sources/frametimeline) where supported. Check [capture requirements](https://developer.android.com/android-performance-analyzer/quickstart) before promising per-draw data from a browser process. For Windows use [PresentMon](https://github.com/GameTechDev/PresentMon) for presentation cadence. Isolate the game window and verify the presenting process. Reserve [PIX GPU captures](https://devblogs.microsoft.com/pix/introduction/) for accessible D3D12 workloads.

## 5. Decide what to ship

Compare the primary metric with run-to-run noise. Report image, input, stability, memory, thermal and other-platform tradeoffs. Keep a reversible change and identify any unverified claims. Recheck primary vendor guidance when browser, driver, SDK or profiler support changes. Record the versions that produced the evidence.

A [Trusted Web Activity](https://developer.chrome.com/docs/android/trusted-web-activity/overview) still renders through the browser. For a native feasibility study, benchmark the same C++ shore inputs as optimized Wasm and Android arm64 first. Include copies and synchronization. For rendering, start with a matched beach slice using [native Dawn](https://dawn.googlesource.com/dawn/+/refs/heads/main/README.md) and the same WGSL where practical. Compare direct [Vulkan](https://developer.android.com/games/develop/vulkan/overview) if traces identify a specific opportunity. Evaluate [frame pacing](https://developer.android.com/games/sdk/frame-pacing) and [thermal and CPU hints](https://developer.android.com/games/optimize/adpf). Require repeatable end-to-end gains at equivalent fidelity before recommending a second runtime.

## Closed-loop cloud replay

The fixed-input mobile replay exercises the shipped WebGPU application, with the same camera, noon clock, water simulation, Balanced/Adaptive settings and pixel dimensions in both builds. It starts a private loopback server for a specified built directory and uses a touch browser. It counts actual draw calls, triangles, pass/dispatch/submission counts, resource creation and queue upload payloads. CPU submit/completion and optional asynchronous GPU timestamp values are recorded separately. This is a controlled software workload comparison, not a measurement of phone FPS, GPU bandwidth, physical memory residency or thermal behavior. The first frame after each camera cut is excluded from the comparison.

```sh
# Before changing main, build and preserve an exact baseline dist elsewhere.
DIST=/private/baseline/dist SCENES=beach,shallows,brush FRAMES=2 \
  node tools/mobile-loop.mjs /private/before
# Build the candidate and replay precisely the same input.
DIST=dist SCENES=beach,shallows,brush FRAMES=2 \
  node tools/mobile-loop.mjs /private/after
node tools/compare-mobile-loop.mjs /private/before /private/after
```

Set `CHROME` to a working Chromium/Chrome headless binary with WebGPU support, `VIEW_WIDTH`, `VIEW_HEIGHT` and `DPR` to select the desired viewport, and `CAPTURE=1` **only if rendered visual review was requested**. Use the same settings for both runs. The comparator rejects mismatched drivers, viewport, MSAA, orientation, order, frame count and settings. When both sets contain PNGs, it compares corresponding RGB pixels without resampling. The images and JSON remain private, never part of the public game. Reverse the run order and repeat any timings close to measurement variation. To test a real device, use the same game's local beach/whole-island tests and physical frame budgets above. A cloud CPU/SwiftShader speedup is useful evidence only when the limiting workload translates to the target device.

### Frozen sea raster comparison

For an exact fragment optimization, save the reference build first. Then
build the candidate and run the following on loopback. Set `CHROME` to
the headless browser. On the Pi, `CLIP_PI=1` extends the startup timeout.

```sh
SEA_REFERENCE=captures/baseline DIST=dist ISLAND_GATES=1 \
  SCENES=foam-lip,clear-shallows,cove-first FRAMES=2 \
  VIEW_WIDTH=1079 VIEW_HEIGHT=1953 SCALE=75 PARTICLE_SIM=0 \
  node tools/mobile-loop.mjs captures/sea-trial
```

After each camera cut the first frame settles the scene. Each later frame
holds the candidate's real draw list, bindings, vertex shader, dynamic
offsets and texture contents fixed. Only the ocean fragment shader changes.
The tool checks the active array or separate layout, rejects identical
shaders, and requires GPU timestamps. Use views with visible water.

In `sea.json`, each result records the active `effectTargets` after the
resize has taken effect. `visible` counts water pixels before the background and
overlays. It excludes overdraw and helper lanes. `changed` counts RGBA8
pixels that differ anywhere in the complete sea composite before exposure.
A nonzero count fails the command after the file is saved. Each `pairsMs`
row holds the reference and candidate raster times in that order. Execution
order alternates over four pairs after warming both variants. Compare the
distribution across multiple poses and wave phases. The times exclude
breaker compute and the rest of the frame. Use the ordinary mobile loop
for whole-build changes and a physical device for sustained frame pacing.

### Match a fixed handheld report

For a targeted follow-up, set the same internal/presentation sizes and water
layers as the device. The `cove` scene pins the stationary beach-test
camera. For large output sizes the cloud software replay warms resources at
288 × 432 before resizing, so initial startup time is not a native-resolution
cold-start measurement. Each measured frame records its actual effect
targets as well as the frame's submitted geometry by pass; skipped passes
count as zero. These work counters are also included in the local in-game
benchmark report independently of sparse GPU timestamp samples. The private
report upload allowlist is unchanged.

```sh
VIEW_WIDTH=1079 VIEW_HEIGHT=1953 SCALE=75 PARTICLE_SIM=0 \
  SCENES=cove,shallows FRAMES=2 node tools/mobile-loop.mjs /private/before
# Repeat unchanged settings on the candidate.
```

The handheld-only URL `/gpu/?msaa=1` enables a **single-sample diagnostic**,
leaving ordinary 4× MSAA, PC and saved graphics settings unchanged. For this
trial use the same fixed render percentage, effects, reflection mode and
water-layer switches. The single-sampled depth24plus texture feeds the same
unfilterable depth reads directly rather than an extra sample-zero compute
resolve. Foliage cutouts no longer use multisample coverage AA, so inspect
moving leaf edges, depth discontinuities and foam before interpreting time
savings. Remove the query parameter to return to 4×. The software replay uses
`MSAA=1`; `COMPARE_MSAA=1` permits only this deliberate one-variable AA
comparison in the comparator. The images are **not expected to match
pixel-for-pixel** for an AA trial. No physical frame-rate claims follow from
SwiftShader.

### Architecture gate: compare one change across the island

Use `tools/island-abba.mjs` to run two compiled builds in A–B–B–A order
without reloading a phone. Each run launches an independent, empty Chromium
profile on loopback. The default represents the **requested input/output
dimensions and settings**, not the speed or material limits of a phone:
1079×1953 display, 75% rendering, 4× MSAA, Balanced effects, adaptive
reflection, no particle simulation. It never changes a player's preferences or
uploads data. Set `CHROME` to a working headless Chromium.
Keep both compiled directories fixed across the four runs.

```sh
node tools/island-abba.mjs /private/base/dist /private/candidate/dist captures/structural build
node tools/island-gate.mjs compare captures/structural/{A1,B1,B2,A2} build scenery.triangles jungle-sprint,summit 10 5
```

This example requires at least 10% fewer submitted scenery triangles in
**each** specified view, in **both** trial orders. It checks cut and steady
draws, triangles, render passes and upload bytes in every measured view against
a 5% regression limit plus a small absolute noise floor. It prints per-view
per-pass draws and triangles; do not read a triangle count as shaded pixel
count. A small aggregate win does not erase a regression at the summit. Read
the JSON on stdout; a failed gate exits nonzero before integration. Record
the metric and minimum worthwhile improvement **before** looking at results.

Use a newly named output directory each time. The default route covers the
foam lip, clear shallows, rock runoff, eastern pools, jungle, summit, diving
area and original cove. The first frame per view is a cut; later steps are
steady camera samples. These are fixed inputs for a rendering comparison, not
an eight-second physics trajectory or a device thermal test. The device
benchmark remains responsible for actual walking, diving, collisions and
sustained frame pacing. Small `VIEW_WIDTH`/`VIEW_HEIGHT`, `FRAMES` or a
subset of `SCENES` are useful for smoke tests; such a subset is not a whole
island result.

For a one-variable experiment **on one build**, change only the named axis:
`... DIST DIST OUT samples 4 1`, `... scale 75 67`,
`... spatial default spatial` or `... seaProfile full gradient`.
The comparator rejects a different build for these axes, mismatched device
paths, replay poses, scene order, resolution settings, reused replicates and
incomplete runs. `sea.gpu` is a *software-only* diagnostic metric; it requires
timestamp coverage. Use it to choose experiments, not to announce a phone
frame rate. Use a `control` A/A run (minimum reduction 0) to measure noise.
Matching compiled route fingerprints cover the files inside `dist/gpu`; keep
shared models and assets frozen for single-setting trials.

For the actual device, save the **Water detail** and **Whole island** JSONs
from the same version/device/settings locally, then run:

```sh
node tools/island-gate.mjs device /private/water.json /private/island.json 30
```

This deliberately strict gate requires every listed stop's **mean and P95**
to be within 33.33 ms (or 16.67 ms for `60`). GPU rows show how much room
remains for the water after the other *sampled* passes; that is a planning
upper bound, not additional time to add to CPU work. Retain separate cold and
after-ten-minutes pairs. Re-run the same gate on each pair; note time in the
foreground, charging, and starting conditions yourself. No temperature sensor
or fps guarantee for unvisited pixels is implied. Check sparse samples,
visual continuity at a crossing, physical contacts and motion before shipping
a structural change.


Opt-in experimental lanes (require the **integrated candidate** in both
directories when toggling a feature): `... terrainBlocks 0 1` checks the
effective terrain visibility policy; `... inletForecast 0 1` checks worker
replies, both pool and sand cache hits, and the fallback circuit;
`... motionInputs 0 1` fixes 1× MSAA on *both* sides and checks the actual
motion-field allocation with temporal reconstruction still off. The last is
a **cost study**, not an upscaler or quality win. Use `seaProfile full
single-film` only as a quality-rejected water cost control, not a recommended default; the replay also checks that
the compiled material actually selected the specialization. If a required
feature is absent, the trial errors instead of silently benchmarking the
reference twice. Check registered feature names against the current branch
before starting four full-size browser runs. For simulation trials
`shoreMs` is the local main-thread software submission-side stage, not proof
of a physical phone improvement. Raw run folders and device JSON stay private.


For the shadow-swept reflection policy use `... V198_DIST MIRROR_ONLY_DIST
OUT mirrorPolicy` (no query toggle): this compares the preserved archive's
unreported old policy against the active `shadow-swept-v1` getter on the
changed build and requires real mirror draws in the Rock runoff view. Verify
the build delta contains only the intended runtime change before attributing
causality. An integrated build can measure *total* change versus archive but
cannot separate the effects of multiple simultaneously active edits.
