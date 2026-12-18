# Mobile frame audit

## Automatic render resolution

On a phone or tablet, **Cove settings → Render resolution → Auto** starts at 100%. A saved percentage, including Native, stays fixed. Desktops still default to Native. Only the 3D scene scales. The canvas and controls stay at display resolution.

Auto leaves 600 ms to settle after a change. It checks at least 12 frames over at least 1.2 seconds. A mean over 37 ms with more than a quarter of frames late lowers the resolution by one step, two over 48 ms or three over 65 ms. Sustained 10–12 FPS takes it from 100% to 80% and then to 67% if needed. This removes up to 55% of the scene pixels. Four windows under 26 ms with fewer than 10% late frames raise the scale one step. The current percentage appears in the menu. Time spent hidden, paused in flight or capturing a study does not train Auto. A coast walk holds the scale at which it began and records that number.

## Effect resolution

Use **Cove settings → Effect resolution** to compare water shading and the three offscreen targets at a fixed render resolution. The drop-down saves `anua.effectScale` per browser, independently of mirror timing and scene resolution. Full reproduces the previous target sizes. Balanced is the starting choice on handhelds. PC defaults to Full. The shoreline grid, depth, refraction image, MSAA, shadows, texture detail and simulation all keep their original resolution. The lighting target contains the screen-space contact and indirect terms. Changing sizes discards its history and forces a fresh reflection.

| Preset | Mirror per axis | Lighting per axis | Underwater sunlight | Ray grid cells |
| --- | ---: | ---: | ---: | ---: |
| Full | 58% | 69% | 1280 × 1600 | 640 × 800 |
| Balanced | 44% | 58% | 1024 × 1280 | 384 × 480 |
| Economy | 34% | 50% | 800 × 1000 | 300 × 375 |

At 863 × 1562, Balanced takes the mirror from 501 × 906 to 380 × 688 and the light field from 596 × 1078 to 501 × 906. Those targets have 42% and 29% fewer pixels respectively. Balanced and Economy trace 43.75% fewer cells than their previous ray grids before visibility culling. They keep the same receiving texture dimensions and use the ocean mesh’s interpolated slopes. The Full shader still refines slopes within seven metres of the eye. Per-pixel wind, foam, wake and ripple detail remain enabled on all presets. These are allocations. Device speed also depends on geometry, fragment work, temperature and the number of mirror updates.

Keep the scene at 80%, GI off and reflection timing fixed. Alternate Full and Balanced on the same route and repeat after ten minutes. The copied walk now lists the preset and all three target sizes. Check sea time in Shallows, scenery and lighting at Boulder, P95 frame interval and stalls over 50 ms. Compare the reflected tree line, gaps in foam and moving patterns on submerged sand. Use [the shore study](../SWASH-INTERACTIONS.md#rendered-water) to compare the same wave.

## Reflection timing

The biggest avoidable spike in this test was drawing the island twice on frames that also update the shore. At 25 display frames per second a frame spans 40 ms. The original high reflection timer expired after 22 ms and the full shore update ran at intervals of at least 45 ms. At that cadence every frame redrew the mirror and every other frame also did a full shore update.

**Adaptive** keeps the same mirror texture and reprojects the previous view on eligible shore frames. A new view replaces it on the next quiet frame. Normal reuse is limited to 55 ms of image age, 15 cm of travel and roughly two degrees of rotation. When even one frame takes longer than 55 ms, Adaptive can use the immediately preceding frame up to 105 ms old within 5 cm and one degree. It must refresh next time. A quick turn, a visible character or a thrown pebble keeps the usual refresh path. Resizing, a clock jump, a changed camera projection or switching the setting invalidates history. Moving shadows and projected caustics can skip coverage needed solely by a mirror that will not be drawn. The fixed sun cache still covers its own independent volume.

**Standard** retains the high refresh timer. Phones start with Adaptive, PCs with Standard. The gear menu stores the choice under `anua.reflections`. The existing `anua.renderScale` override remains independent. The two timing choices share the island, clock, movement, interactive plants and water fields. Neither changes foliage distances, shadow resolution, antialiasing or texture detail. GI still starts off. See [the system map](../ARCHITECTURE.md).

## Mobile ocean check against v0.091

On the built WebGPU beach, reset, trigger one large wave and face seaward at x = −1.70, z = 1.85, pitch = −0.10. Use noon, first person, 4× MSAA, GI off, Balanced, Adaptive, the 16-texture layout and an 863 × 1562 scene and output. Start at wave time 1.3 s, then move the view from 0 to 0.005 radians of yaw after 1/12 s. Hold the scene at 100% to isolate the shader and reflection changes.

| Work across the two frames | v0.091 | Updated |
| --- | ---: | ---: |
| Sunlight triangles per frame, including mip passes | 334,812 | 188,294 |
| Mirror draws of the island | 2 | 1 |
| Total submitted triangles | 2,464,154 | 2,030,154 |
| Time for both settled frames in Chromium with SwiftShader | 26.39 s | 19.98 s |

The mean absolute RGB difference was 0.15 and 0.22 levels out of 255. These two software-rendered frames include capture overhead and a cold shadow update. Their timings are a diagnostic sample only. The triangle counts are repeatable. Use a cold and warm walk on a physical phone to measure sustained FPS and frame spikes.

A separate Node profile of the existing WebAssembly shore with impacts at the western start averaged 35.85 ms per update at 12 Hz (P95 42.45 ms) and 20.02 ms at 30 Hz (P95 31.56 ms) over ten simulated seconds each. Slower frames require more fixed physics steps per update. The graphics changes preserve those steps and the shoreline fields.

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

The independent Node 24.22.3 shore harness used a three-second warm-up and 625 measured iterations per run. It applied impacts once per second beside the boulder, including splashes in the pool, sand, stream and contact fields. Three paired runs alternated order (AB, BA, AB) on one cloud CPU environment. Values are averages of run summaries in milliseconds.

| Water CPU cost | Baseline | Optimized |
| --- | ---: | ---: |
| All iterations, mean | 10.334 | 10.111 |
| All iterations, P95 | 16.348 | 16.017 |
| Full shore iterations, mean | 15.068 | 14.773 |
| Full shore iterations, P95 | 16.938 | 16.528 |

The roughly 2% mean change is small relative to run variance. A separate CPU sample trace identified swash, wave forcing, integration and the tide-pool boundaries as the main places to investigate. This fixture had 89,952 surveyed cells, 54,918 selected cells and 16,920 fully coupled sites across the survey. The Wasm kernel skips unused ocean terms at full coupling. The basin caches its three nearest wall neighbors and squared-distance denominators, and packs the output by row. These changes preserve the original step intervals and floating-point precision.

All six Wasm runs and a JavaScript reference run produced 1,380 droplets each and the same digest of the sampled shore, wetness, forcing, basin, current fields and spray counters, `cd1870b85ef7bd2b07ad7e9a8afafb45a36cdbc2296dfa2457799bd08b8a7411`. The digest checks the sampled outputs, with separate unit coverage for the two solver paths.

### Wading across shoreline sectors

With the PC WebGPU settings at `efc294d`, walking seaward from x = −2, z = 2 activates some blocks of the outer coastline while the cove stays active. That used to trigger uploads for the entire outer page, including six rock wetness layers. Each resident layer now collects the rows touched by its selected blocks until the next draw. Droplet foam can extend the range outside those blocks. The impact map also clears the previous footprint when emitting the next pulse.

In a 258-step Chromium replay at 60 simulated steps per second, peak texture writes fell from 11.09 to 6.26 MB per frame. The harness ran movement, simulation, command encoding and WebGPU queue writes with draw submission disabled to isolate CPU and transfer costs. This test cannot estimate hardware FPS. Run `node --test tests/mobile-performance.test.mjs` to check the uploaded bytes after a coast change, skipped draws, a distant second hit and a reset. Use the rendered walk on physical devices for frame pacing.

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
