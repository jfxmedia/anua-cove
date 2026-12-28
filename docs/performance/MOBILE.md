# Mobile frame audit

## Phone graphics

In **Cove settings**, **Smooth** selects 75% render resolution, Balanced effects and Adaptive reflections. **Max Auto** selects Auto for both resolution controls and Adaptive reflections. It starts at native resolution with Full effects, then targets 30 FPS using the measurements below. Both shortcuts save the same three settings as the individual controls. Changing any control still works independently.

Full effects allow up to 24 visible wave impacts when WebGPU grants the requested limits. Balanced and Economy keep 16. More impacts cost more GPU work only in crowded views. The shore solver and player contacts follow the same clock. On handheld browsers reporting at least four logical processors, a WebAssembly worker handles the fixed cove survey while the main thread draws.

## Automatic render resolution

Phones, tablets and desktops start at **100% · Native** unless the player saved another choice. On a phone or tablet, **Cove settings → Render resolution → Auto** opts into scaling and starts at 100%. A saved percentage stays fixed. Only the 3D scene scales. The canvas and controls stay at display resolution.

Auto leaves 600 ms to settle after a change. It checks at least 12 frames over at least 1.2 seconds. A mean over 37 ms with more than a quarter of frames late triggers a trial reduction of one step, two over 48 ms or three over 65 ms, down to 67%. As in [Swash](https://github.com/Zicore/swash/blob/339d120/src/app/resolution.ts), the aim is to protect detail when reducing the pixel count cannot improve the frame rate.

Where timestamps are available, Auto uses the median of at least three complete GPU samples from the current window. It skips a reduction below 25 ms of GPU work. With or without timestamps, two slow windows after a trial with less than a 6% improvement restore the previous size. A similar load then waits about 24 seconds before another trial. Recovery takes four windows with fewer than 10% late frames. The mean must be below 26 ms without timestamps, or at most 35 ms with the projected GPU cost of the next step below 25 ms.

Max Auto also checks for uneven delivery near 30 FPS. Two consecutive windows must each average at least 32 ms, miss 37 ms on at least a quarter of frames and report a median GPU time of at least 30 ms. This reduces the effect preset one step. The existing mean test still controls scene resolution. A pause clears the two-window count. Fixed settings and the desktop controller are unaffected.

The current percentage appears in the menu. Time spent hidden, paused in flight or capturing a study does not train Auto. A coast walk holds the scale at which it began and records that number.

## Effect resolution

Use **Cove settings → Effect resolution** to compare the three offscreen targets at a fixed render resolution. The drop-down saves `anua.effectScale` per browser, independently of mirror timing and scene resolution. Full reproduces the previous target sizes. Balanced is the starting choice on handhelds. PC defaults to Full. The shoreline grid, depth, refraction image, MSAA, shadows, texture detail and simulation all keep their original resolution. The lighting target contains the screen-space contact and indirect terms. Changing sizes discards its history and forces a fresh reflection.

| Preset | Mirror per axis | Lighting per axis | Underwater sunlight | Ray grid cells |
| --- | ---: | ---: | ---: | ---: |
| Full | 58% | 69% | 1280 × 1600 | 640 × 800 |
| Balanced | 44% | 58% | 640 × 800 to 1024 × 1280 | 320 × 400 to 512 × 640 |
| Economy | 34% | 50% | 512 × 640 to 800 × 1000 | 256 × 320 to 400 × 500 |

On handhelds, Balanced and Economy reconstruct lighting from the four surrounding samples with bilinear weights and a depth check per sample. A single gather supplies nearby contact shadows. This takes five texture operations instead of thirteen near the camera and four instead of nine in the distance for this filter. Thin silhouettes can borrow atmospheric scattering across a depth edge while occlusion stays depth matched. The narrower filter can show more variation on fine leaves. Below 0.8 scene humidity the atmospheric integration uses 20 samples over the same distance. Dense mist retains 30. Desktop and Full retain the original filter and sample count.

The projector covers the same 32 × 40 m in every preset. At 0.4, 1 and 2 million internal pixels, Balanced steps from 640 to 768, 896 and 1024 pixels wide. Economy uses 512, 608, 704 and 800. Full stays fixed. Changing the camera, entering the water or touching a rock cannot resize the grid. The receiver and underwater shafts adjust their filter level together to retain fine light patterns. The wave, wake, foam shadow and ray focusing calculations use the same simulation as Full.

At 863 × 1562, Balanced takes the mirror from 501 × 906 to 380 × 688 and the light field from 596 × 1078 to 501 × 906. Those targets have 42% and 29% fewer pixels respectively. At that size the 896 × 1120 Balanced sunlight grid has 51% fewer cells than Full before visibility culling. All three presets refine wave slopes at close range. These are allocations. Device speed also depends on geometry, fragment work, temperature and the number of mirror updates.

Keep the scene at 80%, GI off and reflection timing fixed. Alternate Full and Balanced on the same route and repeat after ten minutes. The copied walk now lists the preset and all three target sizes. Check sea time in Shallows, scenery and lighting at Boulder, P95 frame interval and stalls over 50 ms. Compare the reflected tree line, gaps in foam and moving patterns on submerged sand. Use [the shore study](../SWASH-INTERACTIONS.md#rendered-water) to compare the same wave.

**Auto** starts at Full when both controls are automatic, or at the device default for a fixed scene percentage. It reduces the effect preset one step at a time before reducing scene resolution and restores the native scene first. It targets 30 Hz on handhelds and 60 Hz on desktop. Select Auto under Effect resolution to hold a manually chosen scene percentage. On handhelds, selecting Auto under Render resolution also enables automatic effects until the player explicitly saves an effect setting. During a measured walk both choices stay fixed. The report lists the active preset.

Balanced and Economy use fewer triangles for the reflected understory beyond 6 m, short plants casting distant moving shadows, and outer terrain beyond 40 m. A 6 m margin avoids repeated terrain switches. Outer patches keep their border vertices and original normals. The main view fades distant low plants at up to 22 m for blades and 26 m for other small beds, keeping banana mats at their full range. Moving shadows keep extra reach at low sun. The cove mesh, collision survey, canopy silhouettes and shadow map size stay intact. Full keeps the original geometry ranges.

On all settings the island suspends the fixed cove survey and its three basins at Z ≥ 28 m inland. The moving window and outer coast still run where selected. Returning below Z = 26 m resumes the basins against the current wave clock, with one 30 Hz step of catch-up after a long gap. Check the spring approach and turn back to the cove after waiting inland. This changes distant simulation history, so compare paths with the same player positions and times.

WebGPU keeps the source indices for each tile batch. It gathers disjoint spans into a buffer that grows with the largest selection seen, while a single span draws directly. The sun passes use comparison depth alone. Shore uploads use up to four precomputed rectangles on each home layer and keep skipped updates pending until the renderer consumes them.

Five opaque scenery maps can use KTX2 with BC7 or ETC2 at the original dimensions. The choice is made at load. Reload after selecting Full to use the original WebP set. The portable file, unsupported adapters and failed transcodes also use WebP. Rebuild the KTX2 copies from their credited originals with `BASISU=/path/to/basisu node tools/pack-scenery.mjs` using Basis Universal 1.16.3. Keep the Three.js Basis transcoder and its license with the hosted build. No foam, sand, normal or solver map goes through compression. On handhelds with granted ASTC support, two independently tested leaf albedos (Pachira and palm fronds) additionally use native ASTC 4×4 RGBA KTX2 files. Their 2048² dimensions and full 12-level straight-alpha chain are unchanged. The two nominal RGBA8 mip chains consume 42.67 MiB; ASTC requires 10.67 MiB (75% less), not a measured FPS gain. The original WebP remains the Full/unsupported/failure fallback. Generate exact copies with KTX-Software 4.4.2 using `TOKTX=/path/to/toktx KTX=/path/to/ktx node tools/pack-foliage.mjs`. A private `?verify&foliageCompression=0` control retains the original leaf textures at otherwise matched settings. All physical simulation maps and normal/tissue textures stay uncompressed.

## Reflection timing

The biggest avoidable spike in this test was drawing the island twice on frames that also update the shore. At 25 display frames per second a frame spans 40 ms. The original high reflection timer expired after 22 ms and the full shore update ran at intervals of at least 45 ms. At that cadence every frame redrew the mirror and every other frame also did a full shore update.

**Adaptive** keeps the same mirror texture and reprojects the previous view on eligible shore frames. The next eligible quiet frame gets priority for a redraw. The standard Adaptive limits are 55 ms of image age, 15 cm of travel and roughly two degrees of rotation. On Balanced and Economy a stationary first-person view can reuse a reflection through 80 ms on a full shore update. This covers a missed refresh without adding a second island draw to the catch-up step. A steady view without a mirror redraw can reuse the sunlight projection for up to 34 ms. An impact, missing coverage or waterline transition still requires a fresh projection. Full keeps the original timing. A quick turn, a visible character or a thrown pebble keeps the usual refresh path. Resizing, a clock jump, a changed camera projection or switching the setting invalidates history. Moving shadows and projected caustics can skip coverage needed solely by a mirror that will not be drawn. The fixed sun cache still covers its own independent volume.

On handheld Balanced and Economy, Adaptive can also reuse a reflection between shore steps for up to 39 ms, 10 cm and about 1.45 degrees from the last draw. A visible actor, nearby boat or thrown stone disables this extension. If a redraw coincided with a shore step, the next quiet slot keeps the original timing so the two updates do not stay synchronized. A steady view without a redraw can also reuse the sunlight projection for up to 34 ms between steps, with the same coverage and impact checks.

At a stationary first-person lens on handheld Adaptive with reduced effects, a fresh sunlight projection can include the cached reflection frustum even when the mirror is idle. The next mirror draw can reuse this coverage for up to 34 ms. Only the projector sees the extra receivers. Both frusta, the sun, grid, wave launch and active impacts gate reuse. A change in camera pose, an actor, a pebble or a boat requiring a fresh reflection disables the extension on mirror draws.

In a fixed-lens scheduling replay at 30 Hz over eight seconds, alternating 34.33 and 32.33 ms intervals in the unfavorable phase took 120 projections instead of 240. Steady intervals took 120 in both cases. At the noon foam lip with 1079 × 1953 portrait projection and an 896 × 1120 caustic target, including the reflected view increased submitted projector triangles from 200,852 to 202,028 on a refresh. These are work counts. Check the actual pass times separately on hardware.

Above 2.6 m, Adaptive can also skip the mirror when every ray in the resolved depth buffer ends above the 1.5 m receiver bound. This check uses an asynchronous four-byte result. It expires after 320 ms and drops out on a turn, movement, flight or resize. After a move or turn invalidates the lens, the next depth check waits 45 ms for it to settle. The mirror keeps its regular refresh schedule during that wait.

**Standard** retains the high refresh timer. Phones start with Adaptive, PCs with Standard. The gear menu stores the choice under `anua.reflections`. The existing `anua.renderScale` override remains independent. The two timing choices share the island, clock, movement, interactive plants and water fields. Neither changes foliage distances, shadow resolution, antialiasing or texture detail. GI still starts off. See [the system map](../ARCHITECTURE.md).

## Native resolution ocean check

Balanced and Economy on handhelds reuse the mesh slope for more pixels in the dense cove grid. The transition from 0.65 to 1.35 m keeps fine slopes near the eye. It fades out inside the solved basins and near the coarse grid. Wind ripples and foam still shade per pixel.

Beyond 10 m in water at least 55 cm deep, these profiles estimate the mesh slope from the existing centre height and two neighbours. The transition starts at 6 m and 30 cm depth. The other profiles and the caustic projector retain centred differences. The approximation can shift distant highlights. Check them during a slow turn and a walk into shallow water. Compare the sea pass at fixed scene and effect sizes. The solver, mesh positions and wave clock are unchanged.

### Earlier projector comparison

All three effect presets use four height samples for each close-up wave slope. They skip unused velocity calculations and skip a slope field when its blend weight is zero. Short runs of sea triangles retain their original draw order. Sunlight tiles use the light angle and steepest surveyed seabed slope to bound the distance a refracted ray can travel. The moving grid outside the cove uses the worst case for the seabed.

On the built WebGPU beach, reset, trigger one large wave and face seaward at x = −1.70, z = 1.85, pitch = −0.10. Use noon, first person, 4× MSAA, GI off, Balanced, Adaptive, the 16-texture layout and an 863 × 1562 scene and output. Start at wave time 1.3 s, then move the view from 0 to 0.005 radians of yaw after 1/12 s. Hold the scene at 100% to isolate the shader and reflection changes.

| Work across both frames | v0.091 | v0.092 | v0.093 |
| --- | ---: | ---: | ---: |
| Sunlight triangles including mip passes | 669,624 | 376,588 | 551,842 |
| Sea triangles | 407,224 | 407,224 | 387,844 |
| Mirror draws of the island | 2 | 1 | 2 |
| Total submitted triangles | 2,464,154 | 2,030,154 | 2,326,992 |
| Mean absolute RGB difference from v0.091 by frame, out of 255 | 0, 0 | 0.15, 0.22 | 0, 0 |
| Elapsed time in Chromium with SwiftShader | 26.39 s | 19.98 s | 19.54 s |

The two native frames in v0.093 matched v0.091 pixel for pixel with 17.6% fewer sunlight triangles and 4.8% fewer sea triangles. Both frames refreshed the mirror. Six more frames at 360 × 652 covering the breaker, wash, retreat, eastern pools and rock runoff also matched v0.091 exactly. The v0.092 run used a coarser sunlight grid and reused one reflection. These software timings include capture overhead and a cold shadow update. The small difference from v0.092 is within run variability. Sustained FPS and frame spikes need a cold and warm walk on a physical phone.

The wetness solver skips a dry rock band only when water and spray cannot reach it and there is no stored water or incoming runoff. In two ten-second WebAssembly shore runs with impacts at the western start, the sampled field hashes and droplet counts matched the previous solver at both rates. At 12 Hz the mean rose from 35.85 to 37.37 ms per update and P95 went from 42.45 to 42.52 ms. At 30 Hz the mean fell from 20.02 to 18.71 ms and P95 from 31.56 to 28.12 ms. The results do not establish a consistent CPU speedup.

## Controlled rendering measurements

The baseline is main at `594fecf`. Chromium with SwiftShader ran the actual built water study on WebGL 2 and WebGPU. The touch viewport and internal scene were both 288 × 432, in first person at 09:42 with GI off. Each of five fixed poses has an uncounted settling frame and two measured frames, 40 ms apart in **simulation time**. One measured frame updates the full shore and one does not. These ten frames per renderer deliberately isolate a repeatable workload. They do not measure a device's frame rate, battery use, sustained thermal behavior or memory bandwidth.

| Total across ten frames | WebGL 2 before → after | WebGPU before → after |
| --- | ---: | ---: |
| Full shore updates | 5 → 5 | 5 → 5 |
| Mirror draws of the world | 10 → 5 | 10 → 5 |
| Draw calls | 1,327 → 1,143 | 1,317 → 1,133 |
| Submitted triangles | 22,543,548 → 20,234,079 | 22,554,208 → 20,244,739 |
| Dynamic vertex bytes submitted | 1,765,184 → 254,440 | 1,710,656 → 254,440 |
| WebGPU queue texture writes in bytes | — | 39,806,464 → 36,156,928 |
| WebGPU other buffer writes in bytes | — | 1,491,072 → 1,213,128 |

The draw count fell about 14% and submitted triangles fell 10.2%. Concentrating that change on the five shore frames removed 20.5% of their triangles. Changes varied considerably by view.

| Shore frame | WebGL 2 triangles before → after | WebGPU triangles before → after | Draws saved in either path |
| --- | ---: | ---: | ---: |
| Trail | 3,236,577 → 2,664,140 | 3,237,501 → 2,665,064 | 51 |
| Beach | 1,273,738 → 1,037,366 | 1,274,808 → 1,038,436 | 27 |
| Boulder | 1,717,196 → 1,345,998 | 1,718,226 → 1,347,028 | 39 |
| Shallows | 866,835 → 750,229 | 867,971 → 751,365 | 12 |
| Looking inland from the water | 4,177,433 → 3,164,577 | 4,178,537 → 3,165,681 | 55 |

For the paired fixed views all ten quiet images matched byte for byte in RGB. The largest single-image mean absolute RGB difference on an update frame was 0.0084 on a 0–255 scale. In the worst WebGPU view six pixels out of 124,416 differed by more than ten levels in any channel. Comparing within each renderer avoids conflating backend differences with the change. Small captures can hide edge artifacts. Check full-resolution leaf edges, shore foam and highlights in motion on hardware.

Counters cover WebGL array-buffer `bufferSubData`, WebGPU `writeBuffer` and `writeTexture` payloads. Driver copies, external image uploads, render target stores and internal compression are outside those counters. The WebGL layer updates still submit full selected layers. The reduction in texture writes above is specific to WebGPU.

### Motion and foliage contact

A separate WebGPU pass stepped forward 7 cm every 40 ms while turning, using the same start poses and times in both builds. Across eight measured frames including a fast turn, triangles fell **6.9%**, draw calls **9.1%**, vertex writes **78.6%** and queue texture writes **13.4%**. Five of eight frames refreshed the mirror, including both rapid-turn frames. Both fast-turn images matched the original exactly. The largest single-image mean absolute RGB difference during slow movement was 0.0785 of 255, looking inland. In that view 82 pixels differed by more than ten levels in any channel.

The brush pass engaged the same six leaf hinges in both builds. Once the texture was resident, rotation updates fell from **1,048,576 to 12,288 bytes** per measured contact frame. This measures one group of plants. More scattered contacts can touch more rows. The test records live hinges and submitted writes separately so a missing interaction cannot be mistaken for a saving.

## Simulation time

The WebAssembly solver processes two adjacent wet faces together in double precision. A shared cell receives the first flux before the second is subtracted. Walls and dry fronts still use the scalar equations. The spring packs its waterline and both tracers directly from solver memory. The survey worker returns rock layers only across surveyed contact regions, allowing short gaps between cells. In the full island fixture this reduced the reply fields from 5,475,216 to 4,043,912 bytes. The main thread unpacks them in reusable blocks. These byte counts exclude the input and dirty bounds.

On desktop and handheld browsers with WebAssembly, workers and at least four logical processors, the default pipeline runs one fixed cove survey at a time. The three local basins still advance before each draw. The worker receives the foam and current basin boundaries and solves the full fixed survey including wet stone. Its history persists across consecutive jobs. Rock splashes and bubbles arriving after dispatch are applied after the result. The next available frame presents the survey, so the distant field and contact textures can trail the local water by one or more frames.

Drawing never waits for a pipeline reply. After a worker failure or 100 ms timeout from dispatch the main thread folds the missed interval into a single local update at the current simulation time. Late packets only reclaim storage. A reset drops pending work. Following a local solve the next dispatch refreshes all history. Moving windows, first updates and direct inspection stay synchronous. The extra worker memory and copying can matter on low-bandwidth devices.

Use `?shoreWorker=0` for local, `?shoreWorker=1` for the previous desktop parallel mode and `?shoreWorker=2` for the previous handheld deferred mode. Both previous worker modes split open water from rock and basin cells. Parallel waits for the open-water result or a 100 ms timeout. Deferred sends after drawing and falls back locally if the answer misses the next frame.

Keep **Test beach performance** at the same camera and settings. The local report separates basin advancement (including packing into solver buffers), atlas copies and remaining survey work including dispatch. These are main-thread times. Worker execution can overlap GPU work. Full updates count when the survey becomes available to the renderer. Check deferred updates, fallback count, P95, P99, frames over 50 ms and the number of submitted spray drops and breaker patches. The private upload allowlist stays unchanged.

For a CPU-only check, compare `SHORE_WORKER=3` (pipeline) with `SHORE_WORKER=1` or `SHORE_WORKER=2` with `IMPACTS=1 SHORE_X=-5.83 SHORE_Z=2.27 HZ=30 node tools/shore-profile.mjs`. Each nonblocking mode models the time between callbacks with a timer. This excludes the display and GPU. Compare on-time and forced-late worker output in tests/coast-performance.test.mjs. The immediate path samples spray in a different order, so the two modes can differ in foam and wetness.

The independent Node 24.22.3 shore harness used a three-second warm-up and 625 measured iterations per run. It applied impacts once per second beside the boulder, including splashes in the pool, sand, stream and contact fields. Three paired runs alternated order (AB, BA, AB) on one cloud CPU environment. Values are averages of run summaries in milliseconds.

| Water CPU cost | Baseline | Optimized |
| --- | ---: | ---: |
| All iterations, mean | 10.334 | 10.111 |
| All iterations, P95 | 16.348 | 16.017 |
| Full shore iterations, mean | 15.068 | 14.773 |
| Full shore iterations, P95 | 16.938 | 16.528 |

The roughly 2% mean change is small relative to run variance. A separate CPU sample trace identified swash, wave forcing, integration and the tide-pool boundaries as the main places to investigate. This fixture had 89,952 surveyed cells, 54,918 selected cells and 16,920 fully coupled sites across the survey. The Wasm kernel skips unused ocean terms at full coupling. The basin caches its three nearest wall neighbors and squared-distance denominators, and packs the output by row. These changes preserve the original step intervals and floating-point precision.

All six Wasm runs and a JavaScript reference run produced 1,380 droplets each and the same digest of the sampled shore, wetness, forcing, basin, current fields and spray counters, `cd1870b85ef7bd2b07ad7e9a8afafb45a36cdbc2296dfa2457799bd08b8a7411`. The digest checks the sampled outputs, with separate unit coverage for the two solver paths.

### Android packaging and native code

Keep the shared browser build for now. A [Trusted Web Activity](https://developer.chrome.com/docs/android/trusted-web-activity) opens the game in the user's browser. A [WebView](https://developer.android.com/develop/ui/views/layout/webapps/webview) embeds a web renderer. Neither packaging change converts the renderer into native Vulkan code. [V8 already compiles WebAssembly to machine code](https://v8.dev/docs/wasm-compilation-pipeline), including the two C++ shoreline kernels.

One pinned x86-64 CPU comparison at `36ca0d2` used GCC 14.2 with `-O3 -ffp-contract=off` and the embedded Wasm in Node 24.22.3. Median microseconds per call across seven batches after two warmups were as follows.

| Grid | Inlet samples | Cells | Native inlet | Wasm inlet | Native integration | Wasm integration |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Sand | 1,148 | 6,144 | 82.5 | 74.5 | 213.9 | 230.5 |
| West | 927 | 3,600 | 63.9 | 57.6 | 125.0 | 109.8 |

Both paths used the same island terrain, swell and initial state without obstacle meshes. Each batch sampled 128 inlet frames four times and separately integrated 128 steps without further forcing. Every inlet height and all ten final state arrays matched byte for byte. The faster path varied by grid. This isolates two CPU calls and excludes rendering, JS frame work and sustained heat on Android.

Before investing in a [native Vulkan renderer](https://developer.android.com/games/develop/vulkan/overview), compare the same phone walk cold and after ten minutes at a fixed scale, then repeat at a lower scale. Record GPU time, CPU submission time, mean and P95 frame intervals and stalls. If pixel cost dominates, prioritize the water and lighting passes. If CPU submission dominates, prototype that pass on the device before considering a port.

### Wading across shoreline sectors

With the PC WebGPU settings at `efc294d`, walking seaward from x = −2, z = 2 activates some blocks of the outer coastline while the cove stays active. That used to trigger uploads for the entire outer page, including six rock wetness layers. Each resident layer now collects the rows touched by its selected blocks until the next draw. Droplet foam can extend the range outside those blocks. The impact map also clears the previous footprint when emitting the next pulse.

In a 258-step Chromium replay at 60 simulated steps per second, peak texture writes fell from 11.09 to 6.26 MB per frame. The harness ran movement, simulation, command encoding and WebGPU queue writes with draw submission disabled to isolate CPU and transfer costs. This test cannot estimate hardware FPS. Run `node --test tests/mobile-performance.test.mjs` to check the uploaded bytes after a coast change, skipped draws, a distant second hit and a reset. Use the rendered walk on physical devices for frame pacing.

## Particle work

- The [breaker solver](../../gpu/breaker-kernel.js) still uses 128 particles per patch, six pressure sweeps and 90 simulation steps per second. Each occupied cell elects one particle to update it. This takes 128 ownership reads per step instead of seven scans of 384 cells. Workgroup storage falls from 15,360 to 13,824 bytes. The compute pass now runs in the sea command buffer before its first draw.
- Each point sprite uses a four-vertex triangle strip with the same diagonal and UVs as the original six-vertex triangle list. Spray and froth skip trajectory or shading work where a whole bead or lobe already has zero opacity.
- Stream flecks keep drifting in clear cells. Only active flecks and vent bubbles need water height and vertex uploads. After initialization, 100 active points take 2,000 bytes per update across both attributes, down from the full 6,600 bytes. The full 330 points remain available.

Against v0.110, a SwiftShader replay compared particle state, positions, film, flight, radius and indices for 16 simultaneous patches at ten times, including fractional steps. All 3,589,120 bytes matched. This checks the solver output. Use the phone walk to measure frame times.

## Where the rest of the time goes

| Area | What the current build does | Evidence and next decision |
| --- | --- | --- |
| Startup | Checks the WebGPU device first, then overlaps the shader library with the eight-worker asset queue. The unavailable-adapter test requires zero island model, texture or shader requests. The supported test deliberately holds the shader response until assets start. | The shader JSON alone is 2,477,998 bytes on disk. Parallel loading removes a serial dependency. The GPU script grew from 343,461 to 344,435 bytes with local gzip. A build assertion guards against accidentally shipping the WebGL renderer in this script. A cold network trace is needed to quantify load time. |
| Textures | Uses WebP and PNG for delivery. The optional bounced-light atlas loads on demand. Mipmaps and anisotropic filtering support oblique surfaces. | The WebP inputs total 24.25 MB on disk. Summing their width × height × 4 gives **382.3 MiB** if each were expanded to RGBA8 once at its top level. Actual residency depends on reuse, mip chains, array copies and the driver. Start a KTX2 trial with the 2048-square frond, epiphyte, Pachira and banana color and normal maps, preserving alpha coverage and tangent-space precision. Keep numerical fields lossless. |
| Geometry and visibility | Existing spatial batches, independent eye, sun and mirror culling and WebGPU tile compaction remain in place. Changed instance matrices, colors and hinge IDs now submit a single dirty span. Sparse effects submit the live prefix. Pending changes survive a skipped draw. | Looking inland still submits over three million triangles on a deferred frame across all passes. Measure each pass, then try screen-space levels of detail for distant crowns and shadow casters, retaining silhouettes, close contacts and world placement. Keep local coordinates precise before packing positions. |
| Foliage and character | The existing near-body capsule tests, articulated plant hinges and fixed substeps continue to run. WebGPU initializes the entire 1 MiB rotation map once and groups subsequent changes into at most eight row writes. | A single changed row costs 4 KiB. The five fixed views had zero active leaves, so the table above gives this change no credit. The island traversal test also checks collisions and connected plant parts. |
| Water and foam | The 120 Hz tide pools and 40 Hz stream run on independent fixed clocks. WebGPU limits current, forcing, film, foam and rock wetness transfers to active row spans. First allocation and reset initialize the entire field. | The CPU profile still favors work on swash and wave forcing. Preserve seam transport and deterministic updates before considering a worker or GPU compute. |
| Render targets | The opaque pass uses four samples when available. Each 3072 × 3072 shadow pass needs depth alone afterward. WebGL invalidates only its unused R8 color buffer. WebGPU discards that color attachment and uses transient allocations when supported for disposable color and depth, preserving sampled and resolved outputs. | The discarded R8 target represents 9 MiB of logical pixels per pass. Actual external-memory savings depend on tiling and compression. Changing the shadow dimensions or cadence needs a moving-leaf comparison. |
| Lighting and composition | With Full effects, caustics use a 1280 × 1600 target. Reflection width and height are each 58% of scene dimensions. The lighting pass uses 69% per dimension. The ocean still fits the WebGL 2 minimum of 16 fragment samplers. | At 80% render scale the scene has 64% of its native pixel count. Fixed-size shadows and caustics, physics, asset sizes and geometry do not scale with that control. Compare native and 80% separately to test whether fragment work dominates. |
| Input, clock and frame pacing | The simulation uses the shared clock, bounded movement steps, simultaneous touch controls and a timed route. The HUD samples periodically. GPU timings are asynchronous where supported. The local walk records reflection mode. | JavaScript callback duration includes submission and possible driver stalls. It overlaps GPU work and does not prove which processor is limiting throughput. Track P95, intervals over 50 ms and frame correlation with shore updates. Avoid synchronous readback during play. |

### Published guidance applied

- [MDN WebGL best practices](https://developer.mozilla.org/en-US/docs/Web/API/WebGL_API/WebGL_best_practices) covers batching, a smaller back buffer, invalidating unused attachments, the memory budget per pixel and avoiding blocking API calls.
- [WebGPU texture usage and render passes](https://www.w3.org/TR/webgpu/) defines transient attachments and clear/discard restrictions. [Arm's tile rendering overview](https://developer.arm.com/community/arm-community-blogs/b/mobile-graphics-and-gaming-blog/posts/the-mali-gpu-an-abstract-machine-part-2---tile-based-rendering) explains why avoiding an external store can help on tiled GPUs. A specific mobile GPU still needs a hardware trace.
- [Android vertex data management](https://developer.android.com/games/optimize/vertex-data-management) and [Android texture optimization](https://developer.android.com/games/optimize/textures) support reducing data movement and choosing compression formats with explicit quality checks. WebGPU and WebGL have different capability queries. Retain fallback assets until both paths pass.
- [WebGPU optimization](https://webgpufundamentals.org/webgpu/lessons/webgpu-optimization.html) and [timing](https://webgpufundamentals.org/webgpu/lessons/webgpu-timing.html) distinguish isolated measurements, throughput and GPU timestamps. This audit reports work counters and CPU timings separately.

## Reproduce locally

Keep an earlier built directory outside the current dist. Run the same audit script from this checkout against both builds. The script intercepts project requests locally. A Chromium installation with SwiftShader and WebGPU support is required. Results stay under captures/.

```sh
npm run check
DIST=captures/baseline/dist node tools/frame-audit.mjs captures/before
node tools/frame-audit.mjs captures/after
MOTION=1 DIST=captures/baseline/dist node tools/frame-audit.mjs captures/moving-before
MOTION=1 node tools/frame-audit.mjs captures/moving-after
IMPACTS=1 HZ=25 STUDY_SECONDS=25 node tools/shore-profile.mjs captures/shore.json
REFERENCE=1 IMPACTS=1 HZ=25 STUDY_SECONDS=25 node tools/shore-profile.mjs captures/reference.json
node tools/resolution-check.mjs captures/scales
npm run check:webgl
npm run check:webgpu
TOUCH=1 npm run check:webgpu
npm run check:pc
```

- Each route has a `work.json`. Sum frames 1 and 2 for the fixed-view totals. Compare same-named PNGs from the same renderer in RGB. Frame 0 includes a cut and settling work. Captures wait for the renderer outside play. The motion variant moves 7 cm per frame and checks both a slow pan and a fast turn.
- Run the shore profile from each revision with the same assets and Node version. Keep background work idle during CPU measurements. For a sample trace, add `--cpu-prof --cpu-prof-dir=captures` immediately after `node`. Avoid using instrumented times as the benchmark.
- On each physical device start with the previous renderer, internal resolution and orientation. Keep first person, High, GI off and WebAssembly enabled. Run **B** or **Run coast walk** once cold and after ten minutes. Save the measurements locally. Use the same route for at least three alternating Standard and Adaptive pairs after warm-up. Keep the display refresh rate and power mode fixed. Note any thermal throttling. Then try 80% at the same reflection setting in a separate comparison.
- Record mean and P95 frame interval, frames over 50 ms, mirror frames, shore and callback time, section counts and GPU timestamps when present. `node tools/compare-runs.mjs first.json second.json` reports differences in reflection timing and effect resolution. Compare WebGPU separately against the enhanced WebGL water route, keeping all other choices fixed. A renderer switch needs its own baseline.
- Inspect the first turn, leaf silhouettes and reflections beside the boulder, circling back toward the jungle, rapidly turning in the shallows, throwing a pebble and switching to third person. Watch for glare, pop-in, delayed reflections, trailing foliage or a mismatched waterline. Keep Standard available if reprojection is distracting. The targets are sustained 30 FPS on Android and 60 FPS on PC, with fewer long frames. Only physical devices can confirm them.

## Phone-first workload review (December 24, 2026)

This pass preserves the common island, water and contact state. It targets the
same work with fewer repeated calculations, not a separate low-detail physics
engine. The source of truth is the matched cloud replay described in
[PLATFORMS.md](PLATFORMS.md#closed-loop-cloud-replay), followed by physical
device frame pacing.

- **World residency and culling.** The eye, mirrored view and sun each select
  their own triangle tiles and instance cells; trail-floor cells stream around
  the player, and offscreen shadow casters remain eligible. Initial immutable
  contact instances now cache the exact world-space bounds and filter only the
  existing water elevation range. Parent transform or geometry revision
  rebuilds the cache before use, and leaving/re-entering the contact range
  preserves the original reset semantics. In an isolated replay with actual
  island scenery, 21,363 static instance bounds were cached and 211 intersected
  the water band. Four paired/reversed Node 24.22.3 cloud runs reduced the
  inland contact stage from 4.11 to 0.047 ms and coastal contact from 7.38 to
  2.41 ms (120 coastal steps). Exact contact/wake/spray parity was tested
  separately. These are subsystem CPU costs, not phone FPS. [Unreal Engine
  World Partition](https://dev.epicgames.com/documentation/unreal-engine/world-partition-in-unreal-engine)
  and its [HLOD](https://dev.epicgames.com/documentation/unreal-engine/world-partition-hierarchical-level-of-detail-in-unreal-engine)
  show how larger environments page spatial cells and keep distant proxies.
  Cove should prototype asset residency and conservative occlusion separately
  before replacing the existing culling.
- **Renderer work.** A stable render-target record now memoizes each mesh's
  fully checked pipeline key, preserving winding, mirror, alpha, depth, blend
  and MSAA state. A mock 1,000 alternating main/mirror draw replay reduces key
  construction to two while preserving all draws, uniform writes and binding
  calls. Repeated quantized AO ring reads are skipped only when the same texel
  pair has already been processed; horizon-mask replays preserve the result.
  Beyond 26 m the contact shader skips four depth fetches for a normal that
  cannot contribute; temporal resolve (optional) skips color neighbors when
  history cannot contribute. [Android GPU optimization guidance](https://developer.android.com/games/optimize/optimization-tips)
  and [WGSL explicit texture levels](https://www.w3.org/TR/WGSL/#texture-builtin-functions)
  support eliminating unused shader work while testing equivalent images.
- **Presentation.** Duplicate fullscreen/resize events no longer reset
  reflection history, adaptive timing or input. Auto now restores secondary
  effect resolution when a reduction does not improve sustained cadence,
  and can separately trial scene resolution. Manual selections and full
  reference settings remain unchanged.
- **Native feasibility.** The runtime is already a custom WebGPU renderer
  using Three.js for scene/geometry structures and C++/SIMD Wasm for shore
  kernels. On the same pinned cloud x86 host, an isolated integration kernel
  replay with the exact C++ arithmetic (160 successive steps, nine measured
  batches per case, alternating order) measured native 142.59 µs vs Wasm
  138.76 µs for 8,064 sand cells, and native 67.71 vs Wasm 70.11 µs for
  3,600 west cells. Ten state arrays matched byte-for-byte after each paired
  run. This is not Android ARM or complete frame evidence. A narrow native
  [Vulkan inline sample-zero depth resolve](https://docs.vulkan.org/refpages/latest/refpages/source/VK_KHR_depth_stencil_resolve.html)
  slice could remove the current WebGPU separate multisampled depth storage/
  compute resolve if a real device trace establishes attachment bandwidth as
  a bottleneck. Measure identical images, frame pacing and thermal behavior
  before deciding on a renderer/backend port.
- **Texture residency experiment, not shipped.** Official Arm astcenc 5.7.1
  evaluated the existing 2048² frond RGBA and packed normal+tissue textures
  through the complete twelve-level mip chain. ASTC 4×4 nominal bytes dropped
  from 42.667 MiB to 10.667 MiB together (75%); the base color cutoff flips
  were 0.057% of texels, visible color mean absolute error 1.18/255, and
  normal mean angular error 0.945 degrees. Tiny mip cutoff error and moving
  silhouettes still require rendering review. Khronos KTX 4.4.2 UASTC→ASTC
  and BC7 kept the same nominal savings with slightly more error. The encoded
  pair measured 5.53 MiB versus 1.80 MiB for the original WebP downloads;
  residency gains aren't network gains. Trial alpha/normal-aware asset
  compression explicitly on supported physical adapters, preserving the
  existing Full and numerical map paths.
- **Native foam contacts.** The Wasm pair kernel combines independent strain
  arithmetic in SIMD and skips the liquid-spring ratios for overlapping
  repulsion-only parcels. It evaluates the donor/receiver bound matching the
  signed transfer, keeping the original fallback for zero or invalid inputs.
  Six natural foam snapshots preserved the native state byte-for-byte. The
  dense 8,117-parcel snapshot median was 14.44→13.87 ms in the isolated
  cloud replay (~3.9%); whole-frame results were noisy, so no overall
  speedup is attributed to this kernel alone. An unproven per-cell memo was
  discarded rather than shipping unnecessary complexity.

## Targeting the sea and scenery passes

A separate handheld measurement identified the sea pass as the largest GPU
cost, with opaque scenery next. Device reports remain private. This pass
keeps the 4× reference and common simulation, and attacks work inside those
passes instead of dropping the entire screen's resolution.

- The sea vertex and fragment slope stencil both use the shared
  reference water-height sampler. The earlier fully weighted direct-atlas
  shortcut passed CPU region certification, but an S26 Ultra screenshot
  showed a sharp rectangular optical discontinuity aligned with that
  shortcut's sand-basin selection boundary. Reconstructing the camera
  from stationary scenery located the corner and edge in world space.
  Remove the duplicate path in all basins; do not blur the seam. The
  reference sampler still returns early on fully weighted local heights,
  and near/far gradient interpolation, reduced effects, and other
  optimizations remain unchanged. Software WebGPU is correctness evidence
  only; the physical phone must confirm the artifact is gone and measure
  any performance change. [Crest water LOD notes](https://docs.crest.waveharmonic.com/Manual/Guides/SystemNotes.html)
  similarly require continuous data transitions.
- Outside the survey, zero-weight shore/rock reads are skipped, and unused
  nighttime shadow filtering is skipped.
  [Android shader profiling](https://developer.android.com/agi/frame-trace/shader-performance)
  cautions that actual texture/branch costs still depend on the device.
- Static offshore headlands are now tiled, and only dense near-home terrain
  uses smaller culling cells. All triangle corners are included in conservative
  bounds; the original vertices, normals, material and near-world detail
  remain. A generated-scene model at the fixed Cove camera reduces
  opaque submitted triangles from 429,998 to 405,994 (~5.6%) across the
  modeled main scenery path, including 17,688 fewer headland triangles.
  Moving between viewpoints and full-grid restoration are regression tested.
- Repeated mesh-water contact work was isolated with particles disabled:
  static bounds, line endpoints and normals are baked for the rigid pose,
  shared endpoints read the current water level once per step, and fixed
  offshore coefficient arrays are memoized only while their survey field
  revision is unchanged. Live basin and roaming-window state remain fresh.
  In the 270-frame generated-island replay, the cloud CPU-only contact
  stage fell from 12.13 to 5.93 ms mean (13.08 to 6.73 ms P95) with the
  same simulation state and 173 contacts, no drips, and 539 ripple ticks.
  This uses a no-op GPU backend, not sustained mobile FPS.
- The opt-in `?msaa=1` handheld [diagnostic](PLATFORMS.md#match-a-fixed-handheld-report)
  eliminates the extra depth resolve and intermediate multisample allocation.
  The direct depth24plus binding was verified against exact known depth in
  WebGPU. It does not change the shared scene's shader variant or 4× default,
  but single sample can expose aliasing on foliage edges. The same-res visual
  comparison is a separate experiment; never confuse it with lossless speedups.

### Hierarchical water-tile rejection

The dense ocean grid previously tested every resident tile's bounding box
separately on every eye pass, even far outside the camera. Reuse the existing
16-tile enclosing bounds from scenery culling before examining child tiles.
An enclosing box only rejects a group: each surviving tile still checks its own
visibility and the refined shoreline mesh's per-tile exclusion flag. No tile
indices, render order, draw spans, geometry, shader, or simulation change.
This follows the conservative hierarchy approach investigated in
[Blueprint Bin research](BLUEPRINTBIN.md) and the
[Android geometry optimization guidance](https://developer.android.com/games/optimize/optimization-tips).

An isolated Node 24 benchmark using the full production sea grid, camera
frusta at 13 beach, submerged, inland and distant-coast poses, and alternating
nine batches of 80 selections per path found 490,127 to 72,768 frustum
box checks across the poses (-85.2%). The mean of the per-pose median
selection times was 3.64 to 0.66 ms (-82.0%) on the cloud CPU, excluding
mesh refinement, draw submission and simulation. Every selected index
offset and count, base triangle count and refined draw count matched.
The regression test checks the full grid, the near refinement, changing
coasts and the unrestricted startup view. This is CPU workload evidence,
not a measured S26 frame-rate improvement.


### Water detail benchmark

The gear menu's **Cove water detail** test uses seven ten-second stops:
the original western cove camera, clear shallows, the foam lip, rock runoff,
eastern pools, dive, and the identical original camera again. Two seconds
settle at each stop; eight seconds are measured. The original 36-second
beach test keeps its established route and timing. The first/last water-detail
reference gives a within-run drift indicator at the same settings and camera,
not a temperature reading or proof of throttling. Repeat only when needed
under comparable cooling and foreground conditions. The local report records
actually loaded compressed maps, granted texture layout, resolution mode,
per-basin CPU intervals, effective GPU pass means (skipped passes are zero),
per-view sampled coverage and water depth/diving. GPU execution and CPU
intervals overlap; never add them. Existing private walk upload is unchanged.

With the pipelined survey and particle simulation off, the fixed rock pool can
run alongside the sand and spring when at least two pool steps are due.
Both paths use the same fixed steps and inlet phases. The spring keeps its
fish and sediment updates on the main thread. The pool joins before atlas
publication and survey dispatch. Seeks, long gaps and single steps stay local.
Use `?basinWorker=0` to compare with serial basins while retaining the survey
worker. The parallel pool line counts jobs, local fallbacks and elapsed wait
after the other basins finish. The main-thread pool column includes dispatch,
publication and local solves. Compare elapsed shore and frame intervals too.

The water table groups missed 30 FPS intervals by whether the measured callback
fit within 1/30 second. For misses where it fit, remaining ms is the mean and
P95 of each interval minus its own callback time. This includes all elapsed
time until the next callback starts. Its cause requires a trace. Each view
and the run total count only GPU queries completed by that view's cutoff.
