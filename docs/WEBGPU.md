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
- `gpu/buffers.js` binds object transforms at aligned dynamic offsets. `gpu/tiles.js` takes the same visible triangle ranges as WebGL and compacts them on the GPU. Each view can draw the selected ranges in order with one indexed draw per mesh. A single span draws directly from its resident buffer.
- `gpu/compute.js` evaluates the gravity and capillary wind spectrum directly into the texture read by the wavelet gradient pass. It also resolves terrain depth for the water and atmosphere. Main scenery retains 4× multisampling. Texture arrays, irradiance volumes, reflection mips, both shadow layers, caustics and exposure stay active.
- `gpu/timing.js` feeds the existing walk report. Individual draw counts can differ across APIs because the WebGPU path expands point particles into pairs of triangles and packs visible indices.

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
