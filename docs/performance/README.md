# Cove rendering, shore simulation and the six-hour sky

[Mobile frame costs, controlled comparisons and test procedure](MOBILE.md)

[Blueprint Bin research and ranked graphics experiments](BLUEPRINTBIN.md)

[First-turn measurements, GPU preparation and reproduction steps](opening/README.md)

## Measure the beach on a phone

Open **Cove settings → Test beach performance**. The local test repeats the western opening view in first person at noon three times. Each 12-second pass starts the wave sequence again, allows two seconds for the water to settle and measures the next ten. The camera stays still. The water, sky and plants move. Auto holds its current settings during the test. Hiding the page or changing its dimensions cancels the run. A test with a missing pass gives no score. A pass with fewer than 20 intervals or under nine seconds of coverage generates a warning and the comparison tool rejects it. At fewer than 20 intervals the nearest-rank P95 is just the maximum.

1. Hold orientation, screen refresh setting, brightness, power mode, charger state and Chrome version steady. Start with a cool device. Close unrelated work. Leave screen recording and [Chrome screencasting](https://developer.chrome.com/docs/devtools/remote-debugging) off. Record version, driver, render and output size, effects, GI and reflection mode.
2. Save the result. Play for ten minutes in the foreground, then repeat. Compare cool runs separately from sustained runs. **Copy summary** is enough for an initial diagnosis. **Save measurements** also keeps the per-frame work and matched intervals in local JSON. The beach test never uploads results.
3. To compare two builds use A, B, B, A with comparable starting temperatures. Run `node tools/compare-runs.mjs first.json second.json` on matched downloads. Lower median pass mean is better. Spread is the slowest pass mean minus the fastest. If the difference fits inside the larger spread, repeat before concluding anything. Three repeats give a preliminary noise check. Increase the sample count before interpreting small changes. Check pooled P95, P99 and stalls over 50 ms even when the median improves.
4. To diagnose pixel cost on a Galaxy, compare 100% and 75% in reverse order too, with Balanced effects and Adaptive reflections fixed. Check actual effect sizes because the sunlight grid can also change. A large reduction points to rendering pressure. If stalls persist, inspect worker waits, shore, mirror and individual GPU passes. Run the moving coast walk separately for turns and water entry.

The frame metric is elapsed time between game callbacks. [Animation callbacks](https://developer.mozilla.org/en-US/docs/Web/API/Window/requestAnimationFrame) can be delayed or suspended. For actual dropped or partially presented frames use [Chrome's Frames track](https://developer.chrome.com/docs/devtools/performance/reference) in a separate diagnostic trace or [Android FrameTimeline](https://perfetto.dev/docs/data-sources/frametimeline) on supported surfaces. [WebGPU timestamps](https://webgpufundamentals.org/webgpu/lessons/webgpu-timing.html) help locate costs. They can miss stalls outside passes and give a different ranking from whole-frame throughput.

### Isolate the shore solver

Run the same standing cove replay twice, changing only the worker setting. Keep other graphics tests idle. This exercises the island geometry, water, impacts and transferable worker buffers without rendering. It uses a fixed wave sequence and three seconds of warm-up. The hashes of the sampled fields must agree. Compare elapsed time per simulated update and P95, separately at 30 and 60 Hz. These are host timings. They cannot establish phone FPS.

```sh
mkdir -p captures
SHORE_X=-5.83 SHORE_Z=2.27 HOUR=12 HZ=30 IMPACTS=1 SHORE_WORKER=0 node tools/shore-profile.mjs captures/local.json
SHORE_X=-5.83 SHORE_Z=2.27 HOUR=12 HZ=30 IMPACTS=1 SHORE_WORKER=1 node tools/shore-profile.mjs captures/worker.json
```

## Repeat on a phone or a PC

Open the main game in a fresh Chrome tab. Keep the same orientation and first-person camera for both trials. Select **Run coast walk** in Cove settings, then **Save measurements**. Play in the foreground for ten minutes and repeat. The 40-second run always starts at 09:42 with the sun moving. Normal island time continues independently and returns after the walk. The timer excludes downloads and initialization.

Press **I** to toggle the top-left text. It shows FPS, mean and peak time between game callbacks, the active effect preset, render percentage and drawing buffer size. The peak resets with each update, about every 550 ms. **B** starts the measured walk and pins the same counter. Check intervals against 33.3 ms for 30 FPS or 16.7 ms for 60 FPS. Compare the 95th percentile as well as the mean. An interval belongs to the section where the frame began. A sparse run omits any section without a frame beginning in it.

**Copy summary** includes the version, game page, graphics API, driver, quality, MSAA, requested render percentage, internal size and output size. It also records the walk number for this page load and foreground seconds before the walk. Time in the foreground helps distinguish a fresh start from a repeat run. It cannot establish device temperature or clock speed. **Save measurements** includes the raw frame intervals in a local JSON file.

- Use the all-frame row to compare runs. The frame budgets are 1000/30 and 1000/60 ms. Counts strictly over each budget include the fraction of the walk affected, so a longer frame count does not inflate the comparison. Section rows include denominators for the same reason.
- Read callback, shore and effects as overlapping CPU clocks. The update groups show actual frame intervals for full shore only, mirror only, both and neither. These groups can have different mixes of camera positions.
- GPU pass means and P95s use active samples only. The sampled sum adds passes within each completed query batch before computing the mean and P95. A cached reflection contributes zero to that batch. Mirror frames and full shore frames count all rendered intervals, including those without a GPU sample. Never add CPU and GPU times together.
- To separate pixel cost from geometry and fixed work, repeat at native and a second scale, then reverse the order. Hold the route, output size, reflections, camera and GI constant. Compare the same sections and look for both mean and tail changes. [See the WebGPU workload investigation](WORKLOAD.md).

Only an owner-issued invitation on the main game can offer **Run and share**. Selecting it sends one summary to the owner's Cloudflare account at the end of the foreground walk. The invitation disappears from the address bar at load. **Run locally only**, the B shortcut, ordinary play, a cancelled run and replay all send nothing. Raw frame intervals, browser identity and the wall clock stay local. The private summary expires after one hour. The game has no public report reader. See [hosting](../HOSTING.md) for the scope of the report.

* Look at the driver first on a dual-GPU laptop. The operating system and browser choose the WebGPU adapter.
* The table separates the trail, beach, boulder, shallows and view looking back at land. The file also includes the average draw and triangle counts, counts of intervals over 25 and 50 ms, mirror refreshes and timing on frames with and without a full shoreline update.
* Shore includes elapsed time waiting for the worker after the local basins finish. The report separates that uncovered wait per job from shore time excluding that wait per frame. Scheduling delays can affect both. A late worker can rejoin after a local fallback. Effects includes spray, flash history and wavelet submission. Callback covers the game update and rendering commands. These clocks can include waits in the graphics driver.
* When Chrome exposes WebGPU `timestamp-query`, the walk samples shadows, caustics, reflections, scenery, lighting, ocean compositing and final exposure roughly three times a second. Only completed groups with valid clocks contribute. A cached reflection has no mirror sample. The query code does not block waiting for a result and discards unfinished batches at the end. An empty GPU table means no usable timings. The timer can add some overhead. GPU execution overlaps main-thread work, so adding the two times would overstate frame cost.

## Vegetation and rendering

The most expensive camera direction in the initial profile was inland. Moving shadows, the mirror and the main camera were often submitting almost whole batches of foliage. The same caustic ray mesh was submitted even from the forest. The new renderer culls against each pass independently. Instanced foliage retains the original colors and transforms. Dynamic index buffers select tiles of the existing ground, plants and water with room for wind, brush contact and camera deflection. The shadow test projects the possible shadow along the light direction, so a tree outside the photo can still shade the beach. Underwater rendering keeps the whole caustic ray domain. No plant density, resolution, mesh detail, MSAA or light quality setting changed.

### Measured work before and after the optimization pass

Headless Chromium 156, Three.js r187, WebGL 2 over ANGLE SwiftShader, 640 × 360 actual drawing buffer. These data isolate the performance changes before adding the clock. Each entry is the second of two controlled frames per camera, with one end-of-frame readback. The first frame used a readback per pass to separate costs. Slow software rendering, shader warmup, readbacks and scheduling make these times unsuitable for predicting device FPS.

| Camera | Triangles before | After | Draws before → after | Software ms before → after |
| --- | ---: | ---: | ---: | ---: |
| Beach looking inland | 6,061,265 | 4,295,972 | 328 → 238 | 7,886 → 6,228 |
| Same position looking to sea | 4,178,988 | 1,642,020 | 260 → 117 | 5,561 → 3,995 |
| Jungle trail | 4,963,565 | 1,552,190 | 208 → 136 | 4,885 → 2,375 |
| Creek mouth | 4,095,660 | 1,490,571 | 230 → 110 | 6,506 → 4,245 |

The four first-frame pixel comparisons against the previous build found 1, 5, 0 and 6 changed pixels respectively out of 230,400 per frame. At 360 × 480 there were 5 changed pixels in the pool, none in the dive or third-person views. This is a finite image check. Changes in triangle order can affect depth ties. The additional check of a foliage depth prepass cost 468,257 extra triangles and 22 draws in the inland view. Its warm software frame took 8,095 ms against 7,479 ms for the same land changes alone. That prepass was removed.

The final daylight check with the sky enabled submitted the same second-frame triangle and draw counts in all four views. Measured readback times in the same order were 6,594, 3,926, 2,569 and 4,045 ms on SwiftShader. Lighting and metering now vary continuously. Mean absolute channel differences against the original daylight images were 0.034, 0.068, 0.029 and 0.071 on a 0–255 scale. The daylight folder contains the final captures and pass counts.

The downloaded walk-coast-loaded.json validates the report format and movement. It contains only eight frame intervals on software graphics. That file only describes the software renderer.

## Shore and waves

The C++ kernel evaluates the wave atlas, integrates the basin flows and advances the shoreline in fixed linear WebAssembly memory. JS wavelets, rock contact, player sampling, particles and GPU uploads share the resulting typed arrays. The 8,371-byte module is included in the bundle. The JS reference remains available for browsers that cannot instantiate it. Time steps stay at 120 Hz for the shallow basins, 40 Hz for the spring and 60 Hz for pressure wavelets.

The paired CPU runs in js.json and wasm.json include a three-second warmup and 1,860 measured frames over 62 simulated seconds. The study uses the actual scenery survey with 55,807 active shoreline cells and repeated impacts every second. Swash plus rock spray averaged 22.419 ms in the JS reference and 13.243 ms in the compiled path, with 95th percentiles of 42.918 and 22.345 ms. On frames that recomputed the full shore the means were 37.728 and 19.741 ms. SHA-256 matched across the five sampled fields and spray counters every second and on the last frame. Both emitted 2,453 drips. These numbers exclude rendering and are specific to Node on this host.

## Time, atmosphere and night vision

Android and PC start at 12:00 on each launch or reload unless a link specifies an hour. Every 15 real seconds advance one island minute. Dawn is at 06:00 and sunset at 18:00. Day and night each last three real hours. A local clock anchor keeps time moving through slow frames and background tabs. The full-day slider changes the time for this game. Only the spring study pages restore the clock from storage. There is no server clock or shared setting.

The sky is an original approximation for this coastal scene. Its daylight arc preserves the existing art direction and continues below the horizon. A full moon follows opposite the sun every night. Both direct terms fall to zero at the changeover. The stars are procedural, rotated about a tilted pole. The game does not model calendar dates, lunar phases or a measured star catalog.

The offline baker integrates sunlight attenuation and single scattering in a spherical atmosphere with Rayleigh, Mie and ozone terms. It uses a 1.62 m observer and 52 view samples with 28 sun samples. The 24 × 16 × 33 RGBA8 table is 50,688 bytes. The shader uses it around the horizon from a solar elevation of −12° to +16°, interpolating between viewing and lighting angles. A diffuse approximation represents higher-order scattering. The disc, atmospheric glow, moon and cloud cover remain separate. The night exposure is tuned for visibility under palms, with slower adaptation into shade. The same illumination feeds foam, wet surfaces, sea mist, water and underwater particles. Light levels are artist-calibrated.

The static shadow projection is reused while the light direction changes by less than 0.00028 radians. The moving map follows the exact source every frame. The static and moving matrices are sampled independently in both surface and volumetric shaders. A moving time value alone does not force every reflection to refresh. The tests step the clock synthetically through a full cycle and verify both matrices for 240 successive frames.

### Render and control checks

The historical cycle folder contains simulated touch controls and a full six-hour clock sequence with injected wall times at 780 × 360. The browser received one app frame per time step. Changing to 23:57, adding 60 wall seconds and reloading gave 00:01, first person, with no GL error. The 640 × 360 lighting captures reset the exposure history between viewpoints to evaluate the adapted image. The jungle view faces inland at 23:48.

![Under the canopy](cycle/jungle.png)

![Moving water at sunset](cycle/sun.png)

![Moonlight](cycle/stars.png)

## Reproduction

From the project directory, use Node 22.12 or newer, with installed dependencies and Chromium for the renderer tests. Only the local tools use verification parameters.

```sh
npm test
npm run build
node tools/standalone.mjs
REFERENCE=1 IMPACTS=1 STUDY_SECONDS=62 node tools/shore-profile.mjs /tmp/js.json
IMPACTS=1 STUDY_SECONDS=62 node tools/shore-profile.mjs /tmp/wasm.json
PORT=3191 npm start
```

In another shell, set CHROME if Chromium is elsewhere.

```sh
RUNS=2 node tools/frame-study.mjs
ADAPT=1 TOTAL=1 VIEWS=sun,dusk,blue,night,jungle,stars,dawn node tools/frame-study.mjs /tmp/sky
node tools/day-check.mjs
PORT=3191 node tools/profile.mjs --after-load
node tools/compare-runs.mjs cold.json warm.json
```

Generated code and data ship in the source. To change the integrator or the atmospheric coefficients, regenerate the affected file before building. Zig 0.13.0 was used for WebAssembly compilation.

```sh
ZIG=/path/to/zig node tools/compile-shore.mjs
node tools/bake-sky.mjs
```

## Technical references

* [Three.js InstancedMesh](https://threejs.org/docs/pages/InstancedMesh.html), [BatchedMesh](https://threejs.org/docs/pages/BatchedMesh.html) and [InstancedMesh2](https://github.com/agargaro/instanced-mesh) informed the visibility and compaction approach. Standard batches needed separate conservative masks for mirrors and moving shadow casters here.
* [WebGL best practices](https://developer.mozilla.org/en-US/docs/Web/API/WebGL_API/WebGL_best_practices), [Arm Mobile Studio](https://developer.arm.com/community/arm-community-blogs/b/mobile-graphics-and-gaming-blog/posts/accelerating-mali-gpu-analysis-using-arm-mobile-studio) and [meshoptimizer](https://github.com/zeux/meshoptimizer) informed the batching and overdraw comparison.
* [WebGL Water](https://github.com/evanw/webgl-water/blob/master/water.js) and [WebGL Fluid Simulation](https://github.com/PavelDoGreat/WebGL-Fluid-Simulation/blob/master/script.js) illustrate texture-based propagation. Keeping the shore CPU-readable avoids synchronizing spray, traversal and rock contact with GPU readback.
* [Three.js Sky](https://github.com/mrdoob/three.js/blob/dev/examples/jsm/objects/Sky.js) uses analytic scattering. [Bruneton](https://github.com/ebruneton/precomputed_atmospheric_scattering) and [Takram](https://github.com/takram-design-engineering/three-geospatial/tree/main/packages/atmosphere) support much wider ranges of observer altitude and atmospheric conditions.
* [Hillaire's implementation](https://github.com/sebh/UnrealEngineSkyAtmosphere), [Epic's atmosphere guide](https://dev.epicgames.com/documentation/en-us/unreal-engine/sky-atmosphere-component-in-unreal-engine), [Filament exposure](https://google.github.io/filament/Filament.md.html) and [National Weather Service twilight definitions](https://www.weather.gov/lmk/twilight-types) informed the reduced coastal table, adaptation and twilight transitions.
