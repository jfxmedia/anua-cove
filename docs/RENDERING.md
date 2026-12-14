# Renderer decision for Anua Cove

Choose Three.js r187, its WebGL 2 renderer and custom GLSL passes for the first playable coast. Both quality profiles run the same simulation locally. The selection is specific to this build and the evidence available on 13 December 2026.

## Alternatives checked

| Route | Evidence from current documentation and examples | Decision for this cove |
|---|---|---|
| Three.js WebGPU / TSL | [WebGPURenderer](https://threejs.org/docs/pages/WebGPURenderer.html) automatically falls back to WebGL 2. The [ocean](https://threejs.org/examples/webgpu_ocean.html) and [water](https://threejs.org/examples/webgpu_water.html) examples demonstrate reflective water, sky and node-based rendering. | Strong next candidate for larger simulations. A WebGPU device could not finish the probe on this host. The fallback cost more here. The custom water passes would need TSL equivalents for both paths. |
| Three.js WebGL 2 | [WebGLRenderer](https://threejs.org/docs/pages/WebGLRenderer.html) exposes the depth textures, framebuffer targets, instancing and shader programming needed here. | Selected. One GLSL implementation controls the sun depth, reflection, bed refraction, wet line and local splash response. No compute pass is necessary at this scale. |
| PlayCanvas | Its [engine example](https://github.com/playcanvas/engine#usage) starts with WebGPU and WebGL 2 fallback. The [device API source](https://github.com/playcanvas/engine/blob/main/src/platform/graphics/graphics-device-create.js) documents the WGSL and GLSL requirements. | Useful production entity and asset tooling. Water depth, run-up and wet history still need custom shader work. Consider for an editor-led team managing many tiles. |
| Babylon.js | [WebGPU support](https://doc.babylonjs.com/setup/support/webGPU/) covers native WGSL and WebGL compatibility. [WaterMaterial](https://doc.babylonjs.com/toolsAndResources/assetLibraries/materialsLibrary/waterMat/) demonstrates reflection, refraction, waves and wind. | Credible alternative when a larger game framework or editor becomes the priority. Its sample water does not implement this particular shoreline model. |
| Unreal Wasm/WebGPU | Compared [Epic's release documentation](https://dev.epicgames.com/documentation/en-us/unreal-engine/sharing-and-releasing-projects-for-unreal-engine) with Wonder Interactive's [SimplyStream](https://simplystream.com/) and [Strata build workflow](https://simplystream.com/docs). The vendor shows SpaceLancers and reports checks of Electric Dreams. Local WebGPU execution is distinct from video streaming. | A real third-party route. The documented service takes a project upload and returns a hosted build. No project was sent, account set up or fee incurred. The vendor results do not establish a local self-hosted export, the mobile feature set, memory use or sustained frame rate for this walk. |
| Rust/wgpu or C++ and Wasm | [wgpu](https://wgpu.rs/) documents native APIs and browser WebGPU / WebGL 2 via Wasm. [Chrome's C++ example](https://developer.chrome.com/docs/web-platform/webgpu/build-app) uses Dawn and Emscripten's emdawnwebgpu. | Worth prototyping if native code sharing, physics throughput or streaming jobs become expensive. A different host language leaves the cost of shaded pixels, reflections and alpha-tested leaves in place. |

These are documentation and source comparisons. Only the Three.js paths were executed.

## Matched small-scene probe

The local probe renders 640 × 360 pixels with one textured sand grid, a scanned boulder, 36 instanced alpha-tested ferns, a translucent moving water grid, directional light, hemisphere light and a moving camera. It excludes the cove's specialized effects. Each path used the same four scene draws and 97,558 scene triangles. The newer renderer added a presentation triangle. After seven frames, the runner measured 32 consecutive frame intervals per path in headless Chromium 156.0.8078.79 on Linux with ANGLE SwiftShader.

| Requested | Actual | Mean interval | FPS | p95 |
|---|---|---:|---:|---:|
| WebGLRenderer | WebGL 2 | 65.44 ms | 15.28 | 81.7 ms |
| WebGPURenderer, automatic | WebGL 2 fallback | 78.62 ms | 12.72 | 100.0 ms |
| WebGPURenderer, forceWebGL | WebGL 2 | 78.77 ms | 12.70 | 103.5 ms |

In a separate process with an experimental software WebGPU adapter, the WebGPU device was destroyed during the probe. The two WebGL paths completed at 66.34 and 76.43 ms. There is **no valid hardware WebGPU comparison**. This short sample measures local reliability and approximate cost. It cannot rank engines on an RTX 4090 or a Galaxy phone.

[Default probe data](default-probe.json) · [Adapter retry](adapter-probe.json) · [Probe frame](probe-gl.png) · [Full walk](walk.json) · [Interaction checks](checks.json)

## Full scene and quality settings

For the current build see [water settings and field measurements](SURF.md) and the [measured surf walk](walk-surf-loaded.json). The two runs below describe an earlier lighting build.

The [automatic-start coast walk](walk.json) covered 47.73 m with 27 wet steps and one stone splash. In a 640 × 360 Mobile run on Chromium 156 with ANGLE SwiftShader, the scheduled 37-second walk finished in 39.10 s. The six frame intervals averaged 6,517.42 ms (0.15 FPS). The 95th percentile was 15,044 ms. The first two intervals consumed 28.39 s. The browser generated a moving shadow pass for each interval and saved a JSON file that matched the recorded timings.

A [second run after loading](walk-loaded.json) waited for the starting view to finish rendering before pressing B. The same preset and resolution produced 10 measured intervals in 37.87 s, with a 3,786.84 ms mean (0.26 FPS) and 7,304.5 ms p95. All 10 intervals included a moving shadow pass. The 47.75 m route again logged 27 wet footfalls and one stone splash. Both saved reports matched the in-browser data.

The browser ran on software graphics. The first run includes startup work on a shared CPU. The second run was an immediate repeat in a separate browser context. Neither run tests ten-minute thermal behavior. These samples cannot predict device performance. Repeat the [cold and ten-minute checks](../README.md#repeat-the-same-walk-cold-and-warm) at the same quality, view, orientation and drawing buffer on each device.

The [first-person prototype](walk-first.json), [earlier repeat](walk-legacy.json), [third-person build](walk-third.json), [forest pass](walk-understory.json) and [wet-surface pass](walk-moisture.json) remain for reference. The host conditions and number of observations varied. The runs do not isolate the cost of the lighting changes.

| Parameter | Mobile | High |
|---|---:|---:|
| Nominal initial drawing buffer budget | 1.04 MP | 3.95 MP |
| Reflected view width and height relative to eye view | 36% | 58% |
| Fixed and moving sun depth maps | 2 × 1536² | 2 × 3072² |
| Moving shadow refresh | Every frame | Every frame |
| Light field width and height | 50% | 69% |
| Contact / fog and light shaft samples | 8 / 14 | 16 / 30 |
| Irradiance grid and sunlight times | 81 × 65 × 25, nine times | Same |
| First lens scatter level relative to screen | 1/3 | 1/2 |
| Ground cover tufts | 1,780 | 4,394 |
| Hanging dew points | 120 | 120 |
| Local impression buffer, 10 m square | 800² | 1280² |
| Maximum number of spray particles | 450 | 770 |
| Near terrain grid divisions | 153 × 152 | 247 × 245 |
| Near water grid segments | 176 × 142 | 286 × 220 |
| Caustic light map | 640 × 320 | 1280 × 640 |
| Foam and wetness grid | 384 × 288 | 512 × 384 |
| Sea mist instances | 190 | 280 |
| Opaque multisampling | Off | 4× if supported |

Scale rounds down to a multiple of 5% of physical resolution between 30% and 100%. Both modes retain the scanned landmark and its 2K color and normal maps, moving foliage, wet history, foam, depth absorption, shadows, reflection, caustics and local impacts. Mobile reduces distant detail, surface tessellation, sample counts and the update frequency of the reprojected mirror. See [the isolated shadow test](TRAVELER.md#checking-the-shadow-fix). The scale stays fixed during the measured walk. The two modes are also selectable manually.

## Interaction checks

The [lighting release test](lighting/public.json) opened the public dawn view in a fresh signed-out browser at 960 × 540 and verified keyboard and mouse movement. The [lighting touch test](lighting-touch/checks.json) repeated the multi-touch, camera, jump and wading checks on the current build.

The [earlier combined browser checks](checks.json) used the previous build at 1280 × 720 with the High preset and 844 × 390 with emulated touch and the Mobile preset. Additional portrait checks used 390 × 844. These interaction checks use controlled simulation steps so that very slow software graphics do not distort the path.

- In separate runs, holding W and pushing the touch stick forward for 9.35 simulation seconds each covered 19.99 m, entered 0.52 m of water and generated eight wet footfalls. Walking directly toward the landmark stopped at the collider.
- Simultaneous touch input moved the player 1.03 m while changing yaw by 0.55 radians and pitch by 0.16 radians. Releasing the look finger left forward movement active. Releasing both stopped the input.
- The emulated touch test launched a stone immediately after a drag and another while still holding the stick. The second impact brought the count to ten wet steps and two stone splashes. This exercised the same touch-down path used for gameplay.
- V on desktop and both Camera buttons on emulated touch switched between eye height and the follow camera. The traveler remained visible at all seven route checkpoints.
- The desktop test moved the daylight to 16:30 and verified the 65% scale at 832 × 468. The emulated phone switched to High in portrait. The inspection tools checked for asset loading errors and browser exceptions.

Additional checks exercise a mid-stride Space press, repeated airborne input, the Jump button in water and a three-finger gesture on emulated touch. The [forest guide](UNDERSTORY.md) describes the in-game field test and the details of the contact simulation.

## How the scene is rendered

1. The same five wave bands drive water displacement, wetness, rock shading and footsteps. Two regions of one texture (dimensions per preset above) store sand moisture, foam, contact shading, rock mask, free water film, recent rock wetting and drainage heights and wave attack over 48 × 36 metres. Each active cell tracks how quickly the water level changed. Foam is backtraced along the local wash. A distance field derived from horizontal cross sections of the actual scan triangles diverts it around the rock contours. The mask uses mean sea level. Sun elevation and shelter change how fast moisture fades. The [surface field guide](MOISTURE.md) describes the measured response and the differences between pebble, boulder, soil and sand shaders.
2. Rocks and trunks write a fixed depth map when the sun changes. Foliage and the traveler update a moving depth map every frame. Extra comparisons along the light ray estimate the shadow width. [Precomputed light volumes](LIGHTING.md) supply local sky visibility, the direction of canopy openings, enclosure and, when enabled, bounced sunlight at nine times of day. These terms are sampled in the vertex stage and interpolated over the mesh.
3. A lower-resolution camera mirrors around mean sea level, clipping material below the water. A stored projection lets the water and wet sand reuse the reflected view between updates. The main camera renders opaque color and depth. Surface shading uses roughness, normal maps, GGX highlights, transmitted light in foliage and a darkened wet line. A [ray projection](SURF.md) through changing wave normals focuses sun on the bed every frame. The same local ripples perturb the view and the light.
4. The light field reconstructs contact shadows from scene depth and integrates shadowed sunlight and advected ground fog along view rays to opaque surfaces. Nine depth-weighted samples filter the result before it is applied to the ground and refracted seabed. [Advanced lighting](CONTACT.md) replaces the spiral occlusion estimate with angular visibility masks, short-range direct shadows and optional local diffuse color with GI enabled. It uses a second color attachment and reprojects the preceding frame for indirect light.
5. The displaced water grid compares eye depth to the nearest opaque surface. The bed limits the optical path at grazing angles. Per-channel extinction, in-scattering, Fresnel reflection, several scales of normal detail, sun glints and foam are composited over a refracted view of the bottom. Impacts modify normals, foam and local suspended sediment and emit ballistic droplets. The rock cut supplies additional sources of illuminated spray as the wave rises. This approximates refraction in screen space and omits full fluid dynamics. Surface and water passes retain compressed scene radiance through this step.
6. A GPU exposure pass averages 192 weighted log-luminance samples of the composited view. Four reduced-size passes scatter only bright highlights. After eye adaptation the final shader applies a film curve and sRGB encoding once to the whole frame.

## When to change paths

- Measure both target devices on the same route and pixel count first. If lowering scale helps, reduce reflection and foliage overdraw before rewriting the simulation. If scale barely moves the result, profile CPU frame submission, geometry and shader stalls.
- For GPU-driven culling, a large evolving wave field or compute-based erosion, build the most expensive pass in WebGPU and compare the **same image quality, resolution and hot p95** on both devices. Require stable adapters, recovery and a sustained gain before moving the main path. A full renderer port should have a benefit large enough to pay for maintaining a second backend.
- For a CPU-bound shore solver or tile decoder, measure a worker and a Rust/Wasm prototype with packed buffers, including transfer and synchronization time. Keep the fastest useful module. Native wgpu or Dawn becomes especially attractive for a shared desktop renderer.
- If dense contact shadows, indirect bounce through layers of canopy and off-screen reflections set the visual ceiling, build a separate native RTX reference in Unreal. Test virtualized geometry, high-quality global illumination and richer reflections against the browser at the same eye height. Streaming that native version could bring those effects to a phone, with network delay, compression, server cost and an availability dependency. It would remain a separate optional edition. No native or streaming build is deployed.
