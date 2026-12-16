# The WebGPU island

Open [WebGPU in daylight](https://anua-cove.jesf777.workers.dev/gpu/?hour=9.7) and compare it with [WebGL 2 in daylight](https://anua-cove.jesf777.workers.dev/water/?hour=9.7). Use a current Chrome browser over HTTPS or localhost. Both pages open at the spring with Enhanced water. If WebGPU is unavailable or the device is lost, the loading screen offers the WebGL 2 island. The root game and small inlet keep their own entries.

The [Windows PC game](https://anua-cove.jesf777.workers.dev/pc/) uses the same WebGPU code and shaders. It requests the high-performance adapter, starts on the western beach and opens the enhanced WebGL 2 island automatically if WebGPU cannot start. Use **M** to see which renderer actually started. The label under the game name and the copied **B** walk summary show the same release number.

## Testing on a phone and PC

1. Open one tab at a time. Use the same orientation and browser profile. In the gear menu check the graphics API, adapter and internal pixel dimensions. Browser privacy rules can hide the model. Leave the bulb off, use first person and match the saved resolution.
2. Select **Enhanced** on both pages. Leave the wind setting at its default on each. The wind switch on the WebGL page can separately test the cost of sharing a texture across APIs.
3. Use **B** or the measured walk in the gear menu. Record the 40-second walk once on a cool device and again after ten minutes. Compare the mean, P95 and frames over 50 ms, especially at Boulder and Look back. Keep reports on the device or use the copy button. The WebGPU route does not send measurements.
4. Inspect the first turn, the foam where the water meets the boulder, moving shadows through the leaves, feet on the trail and sunlight on the seabed. Check that the same movements still cross the same ground. **Compare** switches the two water treatments within the current renderer. To switch renderers, change pages.

GPU timestamps depend on the adapter exposing `timestamp-query`. During the walk the renderer samples a single frame at a time and maps its small result buffer asynchronously. It sums durations of the actual render and compute passes for each section. Copies, browser composition and CPU work outside passes are excluded. Timing resolution varies by browser. Frame intervals remain the primary comparison.

## How it works

The Three.js scene, map generation, high-quality profile, simulation, C++/Wasm shore solver, camera, input and sound come from the same modules as the [water study](WATER-STUDY.md). Only the graphics path changes. `gpu/renderer.js` owns a WebGPU canvas, one GPU device, native render and compute pipelines and the command queue. Render targets created by the shared scene code describe attachment sizes and sampling options. Their GPU textures are allocated by `gpu/textures.js`.

- `tools/gpu-catalog.mjs` enumerates the island's real materials in a Node build. The catalogue reads mesh data and image dimensions. Shader selection must stay independent of image pixels.
- `tools/gpu-shaders.mjs` translates the island's specific GLSL conventions through glslang, SPIR-V and Naga. Fields use 16-byte slots. The compiler handles instancing, skinning, dual shadow comparisons and particle quads. Add tests for new shader syntax or sampler helpers. The build checks each shader stage against 16 texture bindings. The client loads a hashed WGSL library and never downloads the translators.
- `gpu/buffers.js` binds object transforms at aligned dynamic offsets. `gpu/tiles.js` takes the same visible triangle ranges as WebGL and compacts them on the GPU. Each view can draw the selected ranges in order with one indexed draw per mesh. A single span draws directly from its resident buffer. When a turn reveals or hides triangles, the draw can slide within its existing output buffer. Only ranges with the same source indices at the required destination are reused.
- `gpu/instances.js` keeps one static source and one output record per scenery instance. The CPU still tests camera, contact range and shadow bounds in `src/visibility.js`. It sends each changed, nonempty group of 32 as a 12-byte descriptor with source, destination and visibility bits. A single compute dispatch per changed view places transforms, colors and leaf contact IDs in source order. Skipped views never advance the GPU cache. Dynamic effects and loose debris retain their regular streams.
- `gpu/compute.js` evaluates the gravity and capillary wind spectrum directly into the texture read by the wavelet gradient pass. It also resolves terrain depth for the water and atmosphere. Main scenery retains 4× multisampling. Texture arrays, irradiance volumes, reflection mips, both shadow layers, caustics and exposure stay active.
- `gpu/timing.js` feeds the existing walk report. Individual draw counts can differ across APIs because the WebGPU path expands point particles into pairs of triangles and packs visible indices. The copied walk summary breaks out geometry compaction on adapters with timestamps. It sums the geometry compute passes within each sampled frame and reports mean and P95 for active frames. Those times are already in their parent stages. They exclude CPU selection and queue writes.

## Reproducing the checks

Use the Node version in `.nvmrc`. Build before serving the comparison from `dist/`.

```sh
npm ci
npm run check
npm run check:webgl
npm run check:webgpu
TOUCH=1 npm run check:webgpu
npm start
```

The browser checks use Chromium with SwiftShader and keep captures under `captures/`. They check unsupported browsers, the graphics context, wind dispatch, seven views, walking, skinning, the lighting toggle, scaling and optional timestamps. The touch test also moves both thumbs together. These runs validate rendering and input. Actual speed, thermal behaviour and driver compatibility need physical hardware.

On the initial 480 × 288 software comparison, the fixed beach, look-back and trail frames before and after GPU tile compaction were byte-identical. The beach changed from 754 to 155 draws, the look back from 757 to 294 and the trail from 1,382 to 227. The submitted triangle counts on those views were unchanged. These figures compare two WebGPU implementations and do not predict device FPS.

## Reusing visible geometry

Use the same build environment for both checkouts. Save a copy of the v0.053 build from `dd94269` under `captures/baseline/dist`, then run the current audit against both builds.

```sh
FULL=1 MOTION=1 DIST=captures/baseline/dist node tools/frame-audit.mjs captures/moving-before
FULL=1 MOTION=1 node tools/frame-audit.mjs captures/moving-after
```

Compare the same-named PNGs and sum frames 1 and 2 in each `gpu/work.json`. Frame 0 includes a cut and potentially a cold allocation. The motion run covers contact with foliage, circling the boulder, looking back from the water and a quick turn. For fixed cameras in landscape use `WIDE=1` in place of `MOTION=1`.

The 288 × 432 motion run used SwiftShader, touch input, full effects and adaptive reflections. All eight captured images matched byte for byte. Both builds submitted 23,831,482 triangles across 1,348 draws and 130 queue submissions.

| Work over eight frames | v0.053 | With reuse |
| --- | ---: | ---: |
| Vertex buffer upload bytes | 571,436 | 105,704 |
| All buffer upload bytes | 2,136,200 | 1,498,796 |
| Buffer writes | 1,036 | 503 |
| Indices gathered on GPU | 33,883,410 | 19,144,599 |
| Compute dispatches | 289 | 305 |

At 560 × 315 the ten landscape frames also matched byte for byte, with 1,415 draws and 26,298,328 triangles in each build. Vertex uploads fell from 363,444 to 124,636 bytes. Buffer writes fell from 753 to 494.

Buffer counts measure calls to `GPUQueue.writeBuffer` and exclude texture uploads. The gathered index count comes from the lengths in the tile descriptors. The additional dispatches compact instance data. Each resident instance uses an 80-byte source plus an 80-byte output and shares a small mask buffer. Verify the trade on each physical GPU with matching settings and the cold and warm walks. Compare mean and P95 frame times, stalls, scenery, shadows and the geometry breakdown.
