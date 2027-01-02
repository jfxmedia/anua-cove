# The WebGPU island

Use current Chrome with WebGPU over HTTPS or localhost. [Play on Android](https://anua-cove.jesf777.workers.dev/) opens on the beach. The [spring](https://anua-cove.jesf777.workers.dev/gpu/?start=spring&hour=9.7) and [water study](https://anua-cove.jesf777.workers.dev/water/?start=spring&hour=9.7) links share the same inland start. Each opens with enhanced water. Check hardware acceleration and retry if no adapter is available.

The [Windows PC game](https://anua-cove.jesf777.workers.dev/pc/) requests a high-performance adapter for the same island and beach start. Check the adapter in **M**. The label under the game name and the copied **B** walk summary show the same release number.

Choose **Super resolution** in the gear menu or press **M**. Compare Native AA at full size with Quality at 75%, or select Automatic for a frame-rate target. Toggle Track water and foliage at a fixed scale to isolate the effect of surface motion. [Modes and saved settings](performance/MOTION-INPUTS.md) describe how to compare the same scale with and without temporal upscaling.

## Testing on a phone and PC

1. Open one tab at a time. Use the same orientation and browser profile. In the gear menu check the graphics API, adapter and internal pixel dimensions. Browser privacy rules can hide the model. Leave the bulb off, use first person and match the saved resolution.
2. Leave **Enhanced** selected. The wind waves run on the same GPU as the scene.
3. Use **B** or the measured walk in the gear menu. Record the 40-second walk once on a cool device and again after ten minutes. Compare the mean, P95 and frames over 50 ms, especially at Boulder and Look back. Keep reports on the device or use the copy button. Only an invited player who opts in can share a walk.
4. Inspect the first turn, the foam where the water meets the boulder, moving shadows through the leaves, feet on the trail and sunlight on the seabed. Check that the same movements still cross the same ground. **Compare** switches the two water treatments within the current renderer.

GPU timestamps depend on the adapter exposing `timestamp-query`. During the walk the renderer samples a single frame at a time and maps its small result buffer asynchronously. It sums durations of the actual render and compute passes for each section. Copies, browser composition and CPU work outside passes are excluded. Timing resolution varies by browser. Frame intervals remain the primary comparison.

Choose a route in **Auto test** and press **Run**. **B** still starts the coast walk. Expand **Renderer details** for the resolution, adapter and texture limits. Local summaries include the four water switches.

## Water debug

Open **M** or the gear menu and find **Water debug**. Water and Particle sim start on. Mesh and Markers start off. Saved switches take priority on return visits. For natural water, leave Water and Particle sim on and turn off Mesh and Markers.

- **Particle sim** switches the particle simulation on and off during play. Turning it off clears live particles, their foam trails and new particle feedback. Previously deposited wetness and ripples fade naturally. Switching back on lets new particles form in the current water.
- **Water** shows the shaded surface and natural effects. Hiding it keeps simulation, wet terrain and lighting active.
- **Mesh** traces displaced water and splash triangles in turquoise. Subpixel edges fade to keep distant water readable.
- **Markers** shows the centres of visible particle draws. Orange marks foam, yellow spray, pink mist, green breaker particles and blue submerged bubbles, sediment, stream drops and dew. Solid scenery hides the dots. The master switch temporarily disables Markers and remembers the preference.

The shallow-water grids continue solving depth, current and transported air. This preserves run-up, wakes, the rolling lip, bubble shading and direct impacts such as a stone crown. [Foam parcels](../src/foam-trails.js) also paint surface coverage, so a mesh can change even where no dots appear. [Rock rims](../src/rock-sheets.js) and [small breaker sheets](../src/breaker-patches.js) use particles to move triangles. Large spray drops returning to the water can add ripples and air. Droplets can wet sand and stone, and rising bubbles can leave flecks. Mist adds light scattering.

The [WebGPU primitive topologies](https://www.w3.org/TR/webgpu/#enumdef-gpuprimitivetopology) support indexed triangles without a polygon wireframe mode. Drawing edges during shading avoids another sea draw and its [mobile tiling cost](https://developer.android.com/agi/frame-trace/renderpasses). Marker draws reuse active particle buffers, including GPU-computed positions, without reading them back.

## Texture capacity

Open the gear menu or press **M**. Under the renderer name, WebGPU shows the enabled device limits and the available adapter limits. Each view names the selected foam and ripple layout. These readings stay local. Check the adapter name on both the default WebGPU page and the high-performance PC page since a laptop can pick different GPUs.

A shader stage reads from a finite set of texture bindings in a draw. Each binding can point at a full image, a 3D volume or an array with many layers. The next draw can bind a different set. Resolution, texture memory and samples per pixel have separate costs.

| Ocean layout | Fragment textures | WebGPU samplers | Foam and capillary waves |
| --- | ---: | ---: | --- |
| Portable | 16 | 16 | Ripples, bubble caps and foam in one three-layer array |
| Separate | 17 | 16 | Ripples and bubble caps in one array, foam in its own image |

Both layouts use identical pixels and mip chains. The separate layout reuses the existing foam image that supplies ground detail. Keep repeat and trilinear filtering identical on the two bindings. The ground and ocean both read the same bubble layer at index 1, so the ground pass needs no second copy. Increasing that layer from 320² to 512² costs about 0.81 MiB of resident RGBA8 data including mipmaps.

- [WebGPU](https://www.w3.org/TR/webgpu/#limits) defaults to 16 sampled textures and 16 samplers per shader stage. [Browsers can report limits in tiers](https://developer.mozilla.org/en-US/docs/Web/API/GPUSupportedLimits). For example, [Dawn's resource binding tiers](https://github.com/google/dawn/blob/ba8927e74d3286038cc990a8fe07ea383143d849/src/dawn/native/Limits.cpp#L68-L81) include 48 textures with 16 samplers. Use the actual adapter and device readings for each browser.
- The build counts active views and samplers separately across the compiled materials and embeds the peak requirements in the entry script. The renderer [requests the adapter limits](https://developer.mozilla.org/en-US/docs/Web/API/GPUAdapter/requestDevice) for compute, buffers and textures. It selects the sea layout from the granted device. If the browser declines, it retries the material requirements and then the default limits as needed, each time with a fresh adapter and the original power preference.

## Compute limits

**M** shows the enabled and available workgroup memory and the current visible breaker limit. Higher device ceilings allow larger dispatches and bindings. The game still allocates buffers for the actual scene and dispatches work only for visible impacts.

The breaker solver keeps mass and momentum in two flat arrays of 1,152 32-bit atomics. Together with three 384-element fields, they use 13,824 bytes per workgroup. A 16-byte stride on the old paired fields would bring the total to 23,040 bytes, above WebGPU's 16 KiB default. Each impact has its own workgroup, so solving more visible impacts leaves the per-workgroup requirement unchanged.

To add more sea inputs, supply both layouts under `SEPARATE_SEA` in the shared material code. The catalogue builds both. Check the generated WebGPU requirements and keep a full-resolution way to deliver the same detail on the portable path, for example a compatible array layer.

## How it works

The Three.js scene, map generation, high-quality profile, simulation, C++/Wasm shore solver, camera, input and sound come from the same modules as the [water study](WATER-STUDY.md). `gpu/renderer.js` owns a WebGPU canvas, one GPU device, native render and compute pipelines and the command queue. Render targets created by the shared scene code describe attachment sizes and sampling options. Their GPU textures are allocated by `gpu/textures.js`.

- `tools/gpu-catalog.mjs` enumerates the island's real materials in a Node build. The catalogue reads mesh data and image dimensions. Shader selection must stay independent of image pixels.
- `tools/gpu-shaders.mjs` translates the island's specific GLSL conventions through glslang, SPIR-V and Naga. Fields use 16-byte slots. The compiler handles instancing, skinning, dual shadow comparisons and particle quads. Add tests for new shader syntax or sampler helpers. The build checks the portable shader stages against the default limits. The client loads a hashed WGSL library and never downloads the translators.
- `gpu/buffers.js` binds object transforms at aligned dynamic offsets. `gpu/tiles.js` compacts visible triangle ranges on the GPU. Each view can draw the selected ranges in order with one indexed draw per mesh. A single span draws directly from its resident buffer. When a turn reveals or hides triangles, the draw can slide within its existing output buffer. Only ranges with the same source indices at the required destination are reused.
- `gpu/instances.js` keeps one static source and one output record per scenery instance. The CPU still tests camera, contact range and shadow bounds in `src/visibility.js`. It sends each changed, nonempty group of 32 as a 12-byte descriptor with source, destination and visibility bits. A single compute dispatch per changed view places transforms, colors and leaf contact IDs in source order. Skipped views never advance the GPU cache. Dynamic effects and loose debris retain their regular streams.
- `gpu/compute.js` evaluates the gravity and capillary wind spectrum directly into the texture read by the wavelet gradient pass. It also resolves terrain depth for the water and atmosphere. Main scenery retains 4× multisampling. Texture arrays, irradiance volumes, reflection mips, both shadow layers, caustics and exposure stay active.
- `gpu/timing.js` feeds the existing walk report. The renderer expands point particles into pairs of triangles and packs visible indices. The copied walk summary breaks out geometry compaction on adapters with timestamps. It sums the geometry compute passes within each sampled frame and reports mean and P95 for active frames. Those times are already in their parent stages. They exclude CPU selection and queue writes.

## Reproducing the checks

Use the Node version in `.nvmrc`. Build before serving the game from `dist/`.

```sh
npm ci
npm run check
npm run check:pc
PC_FALLBACK=1 npm run check:pc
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

## Waterfall rock clusters

Use `?start=falls` and move up to the left lip, turn out over the pool and cross to the opposite shoulder. Add `&rockClusters=0` for the original tile path. The main opaque view switches to cluster selection within 14 m of the falls, and farther away when the ordinary tiles would submit more than 12,000 triangles. The stone shader, mirrors, shadows, moss anchors, water receivers and collision grid retain the original survey. The survey remains available during pipeline creation and while waiting for detail.

- [Rock pages](../src/rock-pages.js) split the twelve blocks and sill into 838 patches. All four levels retain every perimeter edge. The finer level samples the same curved faces and crowns halfway between long-edge samples. Only edges inside the patch split. Relief is limited to 1.25 mm, so player contact can continue to use the original triangles.
- [Distant patches](../src/rock-reduction.js) try adjacent survey rows and columns and retain the better result. The reducer chooses the most interior points it can omit while checking shape, normal and material differences at each removed vertex and crossing of old and new edges. These samples bound the difference between the two linear interpolants. The tuning limits are 2 mm of positional error, 0.085 in the interpolated normal and 0.035 in the material channels. Keep the survey for narrow strips, the sill, end caps and reductions saving less than 10%. The coarser draw starts beyond 1.6 m of view depth with estimated error below 0.45 internal pixels. Retain it up to 0.49 pixels to avoid toggling as the camera moves. A second, farther level allows 4 mm of positional error with identical normal and material limits, only beyond four metres at the same subpixel thresholds including off-axis perspective enlargement. This level is stored only if it saves at least 10% over the first available coarse level. The 6 mm inner occluder inset still exceeds its full world-space error. Across all 6,073 moss roots the medium level has a maximum nearest-triangle attachment discrepancy of 1.52 mm; the farther level has 3.30 mm and is limited to subpixel geometry differences. A request for finer geometry always takes precedence.
- [WebGPU selection](../gpu/rock-clusters.js) tests the lens and solid occluders, estimates the screen size of the measured midpoint error and gathers one resident index span per survivor. A single indexed indirect draw consumes the GPU count. All spans contain whole triangle pairs. Compute copies two 16-bit indices per word and the indirect command counts individual indices. Four independent spans share each gather group, reducing the scheduled groups from 838 to 210 for a moving camera. Exact packed camera, blocker and resident-page table matches reuse the previous output without compute work; no frustum tolerance is used for that reuse. Larger surveys that cannot fit the extra vertices in 16 bits fall back to the tile path. The compute stage uses four storage buffers. No optional indirect features or new texture slots are required.
- Each solid blocker sits inside a closed stone. The test projects the whole cluster box toward the eye and requires it to fit strictly inside one blocker at a common depth. It disables blockers outside the current frustum and those whose enclosing rock could intersect the near rectangle. A gap, open sill, spray or old depth sample cannot hide a patch. Overlapping partial occluders can leave extra triangles for depth testing.
- At most one asynchronous demand report is in flight. The renderer prioritizes projected errors above 0.42 internal pixels, retaining resident detail down to 0.32 pixels. Up to 48 pages can be active. Another 48 slots hold recently viewed detail so a return turn can reuse it after fresh feedback. Each visible frame uploads at most four new pages and only changes the compact page table when its entries change. Large camera jumps invalidate stale requests. Slow feedback can delay detail. The resident survey always fills missing pages. This streams local geometry from CPU to GPU and needs no network asset. The pool, metadata and indirect buffers add about 1.51 MiB of requested GPU buffer storage near the falls.
- The walk summary flags indirect rocks because direct triangle totals omit them. The [WebGPU check](../tools/check-rock-clusters.mjs) separately collects GPU counts at a fixed portrait lens, including cold arrival, replacement and return. Compare with the reference at equal resolution and time before drawing conclusions about frame time on either physical device.

The design follows [Epic's cluster residency model](https://dev.epicgames.com/documentation/en-us/unreal-engine/nanite-technical-details) and [Chrome's compute and indirect draw guidance](https://developer.chrome.com/docs/modern-web-guidance/guides/performance/large-scene-rendering). The inner boxes use the conservative occluder idea reviewed in [Masked Software Occlusion Culling, section 2](https://fileadmin.cs.lth.se/graphics/research/papers/2016/culling/culling.pdf#page=2). The common-depth test and procedural refinement are specific to Cove. The distant level follows [Android geometry guidance](https://developer.android.com/games/optimize/geometry) and the seam protection and attribute checks described by [meshoptimizer](https://meshoptimizer.org/).
