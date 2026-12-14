# First turn after loading

## On the G16

Use the existing game launcher with the laptop plugged in. Reload and immediately look inland, left, then right. Repeat the turn. Stay in the foreground for 15 seconds. Press **M** and read the GPU name, resolution, longest frame and count over 50 ms. The opening measurement starts when play becomes available, survives opening the menu and stays local. A hidden tab pauses the sample. Reload to reset it. **B** measures the separate walk.

Check whether the first turn is still worse than the second. A steady 130 FPS means about 7.7 ms between frames. A single 500 ms delay can be hard to spot in a rolling average. If long frames persist, record the first few seconds with [Chrome's Performance panel](https://developer.chrome.com/docs/devtools/performance/reference) and check the main thread, GPU track and frame intervals.

## What the local test showed

The old loading screen waited for model and image requests. Three.js still had work to do the first time each group of objects became visible. This was especially noticeable in the moving shadow and main scene passes on an immediate turn toward the jungle.

| First inland turn from the beach | Original | Prepared |
| --- | ---: | ---: |
| Extra file requests | 0 | 0 |
| New WebGL program links | 10 | 0 |
| Image uploads | 18 | 0 |
| New GPU buffer allocations | 431 | 0 |
| Buffer bytes allocated | 62,391,216 | 0 |
| New vertex array objects | 172 | 0 |
| Triangles across all passes | 4,428,508 | 4,428,508 |
| Time spent inside the render call including driver waits | 1,080.1 ms | 40.1 ms |
| Same turn a second time | 38.9 ms | 29.7 ms |

[Original trace](before.json) · [Prepared trace](after.json) · [Touch viewport](touch.json)

The fixed-clock traces use a fresh headless Chromium process, WebGL 2 with ANGLE SwiftShader, a 360 × 204 buffer and local files. The dates driving island light are held constant. Each camera sample has its own wave time. The submitted draw counts, triangle counts and RGBA hashes matched across eight views, including the creek, trail and third person. The separate 640 × 360 emulated touch run checks four views.

Only the test hooks WebGL and forces a pixel read after timing each render call. The render-call times include JavaScript and driver waits. They exclude the final wait to read back the image. Software readback is much slower than hardware rendering. These are diagnostic measurements on the cloud computer. They cannot predict laptop or phone FPS.

The fixed-clock pair took 15.60 and 16.64 seconds to get through the initial readback. This single sample includes software rendering. The new version front-loads about 64 MB of geometry buffers, plus the off-camera textures. Those resources normally become resident as the player explores. The work is paid once per page load. There is no per-frame warm-up, scene simplification or resolution change.

## How the fix works

1. Ask [Three.js WebGLRenderer](https://threejs.org/docs/pages/WebGLRenderer.html) to compile color, shadow, water and wet footprint materials for the correct offscreen color space. Its [parallel compilation extension](https://developer.mozilla.org/en-US/docs/Web/API/KHR_parallel_shader_compile) can overlap the work with texture initialization. SwiftShader did not expose it here, so these runs exercise the fallback.
2. Initialize static image textures in batches while yielding for browser painting. Previously, the camera could expose many uploads at once. Texture arrays stay shared. The [WebGL guidance on uploads and stalls](https://developer.mozilla.org/en-US/docs/Web/API/WebGL_API/WebGL_best_practices) and [web.dev's long task guidance](https://web.dev/articles/optimize-long-tasks) explain why the work is grouped.
3. Prepare each pass's tile indices and actual geometry bindings, including off-camera batches. Tiny 4 × 4 targets draw one primitive per batch using the real materials, sample counts and layouts. Restore all draw ranges and let normal culling take over on the first full frame. Shader compilation alone would leave the geometry and image uploads outstanding.
4. Draw the full starting view behind the cover. Insert a [WebGL 2 fence](https://developer.mozilla.org/en-US/docs/Web/API/WebGL2RenderingContext/fenceSync), flush once and [poll with zero timeout](https://developer.mozilla.org/en-US/docs/Web/API/WebGL2RenderingContext/clientWaitSync) between browser frames. An unavailable or failed fence falls through and polling stops after eight seconds. Gameplay time and the opening monitor start after that wait. Production never reads pixels to check completion.

## Reproduce locally

Keep the previous dist folder before rebuilding. From the project root, run the commands with Node.js 22.12 or newer and the project's Chromium installation. Set CHROME if necessary. No additional host or deployment is needed.

```sh
ARCHIVE=/path/to/previous/dist node tools/turn-check.mjs captures/cold
npm run build
CHECK=1 REFERENCE=captures/cold node tools/turn-check.mjs captures/prepared
CHECK=1 UI=1 TOUCH=1 W=640 H=360 VIEWS=inland,third node tools/turn-check.mjs captures/mobile
```

Use an identical Chromium build and GPU for exact image comparisons. Omit REFERENCE to check resource counts without comparing images.
