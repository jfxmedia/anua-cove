# Global illumination for Anua Cove

Research and browser trial · 14 December 2026

This page describes the original GI experiment. [The released hybrid renderer](HYBRID.md) now includes both directional modes, a smaller GPU working set and live ground light. The [surf update](SURF.md) starts both presets with GI Off. Select Full or Compact explicitly to reproduce the comparison.

**Use directional, two-bounce probes for stable light from outside the view.** Keep the live screen-space light for small moving details and the shadow maps for direct sunlight. The largest measured gain came from recording which side of an object faces the source of the reflected light. Adding a second bounce while keeping the old directional model helped little overall.

[Public Advanced baseline](https://anua-cove.jesf777.workers.dev/?quality=high&lighting=advanced&gi=base) · [Matched captures](gi/compare.html) · [Raw measurements](gi/measurement.json) · [Asset credits](../public/credits.txt)

![Side of the wet rock with the Full GI model](gi/high/stone-Full.png)

In the separate experiment or the released game, tap the **GI** button at the top or press **G** to cycle through the available modes. The current game offers Off, Base, Compact and Full. The clock controls time of day. The separate **Lighting** row controls the screen-space contact pass. Leave it on Advanced for this comparison. Stand on the trail side of the boulder, rotate toward its shaded side and switch the GI setting. Try the same under the palms. Expect a local difference. The sky, exposure, foam and direct sun use the existing algorithms in each view.

## Current libraries and methods

The [npm registry](https://registry.npmjs.org/three/latest) returned Three.js 0.187.0, matching the locked project release. I inspected its installed code and the linked examples and technical documentation. The measured trial below uses our own shaders and the current WebGL 2 renderer. The other engines, demos and SDKs were evaluated from their source or documentation without performance testing.

| Approach | Evidence and implications |
|---|---|
| **Three.js probe grids** | [LightProbeGridWebGL](https://threejs.org/docs/pages/LightProbeGridWebGL.html) and [LightProbeGrid](https://threejs.org/docs/pages/LightProbeGrid.html) support the two Three.js renderers separately. The [WebGL Sponza example](https://threejs.org/examples/#webgl_lightprobes_sponza) bakes in batches and supports multiple bounces. Full RGB degree-two spherical harmonics use seven packed RGBA sub-volumes. Capturing a cube for every one of our 131,625 locations would mean 789,750 face renders for one full pass. The offline tracer lets us avoid that work during play and integrate the result with custom GLSL surfaces. |
| **Three.js voxel GI** | [VXGINode](https://threejs.org/docs/pages/VXGINode.html) and [VXGIVolume](https://threejs.org/docs/pages/VXGIVolume.html) inject direct lighting into voxels and gather it with cone tracing. [Sponza example](https://threejs.org/examples/#webgpu_vxgi_sponza). This is the most useful WebGPU experiment for changing light. It requires the WebGPU backend and a separate material/lighting integration. At 128 voxels along 40 m, one cell spans 31 cm. Use a smaller region for roots and rock. The docs caution that rebuilding moving geometry every frame is too expensive. Treat the windblown foliage and ocean separately. |
| **Screen-space GI** | [SSGINode](https://threejs.org/docs/pages/SSGINode.html) and its [example](https://threejs.org/examples/#webgpu_postprocessing_ssgi) use the same visibility-bitmask research as our contact shader. It adds useful local detail but only has the visible depth layer. Stacking both approaches risks counting that light twice. |
| **Dynamic diffuse GI and distance fields** | [Ray-traced irradiance fields](https://research.nvidia.com/publication/2019-05_dynamic-diffuse-global-illumination-ray-traced-irradiance-fields) store directional light and distance information. [RTXGI-DDGI](https://github.com/NVIDIAGameWorks/RTXGI-DDGI) is the earlier native SDK. [AMD Brixelizer GI](https://gpuopen.com/fidelityfx-brixelizer/) traces sparse distance fields using compute and offers diffuse and specular outputs on DX12 and Vulkan. The useful next step for the current cove is visibility-weighted interpolation around rock and soil, followed by selective updates where geometry or lighting actually changes. |
| **Browser path tracing** | [three-gpu-pathtracer](https://github.com/gkjohnson/three-gpu-pathtracer) and [three-mesh-bvh](https://github.com/gkjohnson/three-mesh-bvh) are promising for a reference render. The current main-branch WebGPU path tracer is marked unstable and its documented material support is limited to standard and physical materials. A comparison needs equivalent materials for dew, foliage, wet sand and waves. |
| **Radiance cascades** | [Overview and implementations](https://radiance-cascades.com/). Cascades trade spatial density for angular detail with distance. The [holographic paper](https://arxiv.org/abs/2505.02041) specifically treats 2D GI. A 3D jungle requires visibility through overlapping leaf layers. A top-down prototype for bounced light around the shoreline is plausible, with no cove performance data yet. |
| **Native RTX reference** | [RTXDI](https://github.com/NVIDIA-RTX/RTXDI) includes ReSTIR GI and ReSTIR PT. The current [RTXGI](https://github.com/NVIDIA-RTX/RTXGI) demonstrates spatially hashed radiance caching and neural radiance caching in DX12/Vulkan path tracers. [Unreal Lumen](https://dev.epicgames.com/documentation/en-us/unreal-engine/lumen-technical-details-in-unreal-engine) combines screen traces with a scene representation. A separate native G16 reference could quantify offscreen glossy reflections and dynamic bounce. None of those SDKs is a direct plug-in for this WebGL build. |

**What is genuinely recent?** [Xu et al., SIGGRAPH 2026](https://research.nvidia.com/labs/rtr/publication/xu2026generalizable/) predict indirect lighting from 3D scene features across scenes. Their diffuse results focus on interiors. A moving tropical canopy, wet surfaces and Android inference costs still need evaluation. Other 2026 work on [ReSTIR neighbor selection](https://research.nvidia.com/labs/rtr/publication/junkins2026compatibility/) and [temporal reuse behind occluders](https://research.nvidia.com/labs/rtr/publication/hong2026multilayer/) targets ray and sample reuse. These are useful research directions for a future tracing pipeline. The measured improvement here comes from a much earlier [spherical harmonic irradiance model](https://graphics.stanford.edu/papers/envmap/) adapted to the cove.

## Measurements on the actual cove

The exporter used 1,530,139 triangles, including cutout foliage and the scanned rocks. A C++/Embree tracer evaluated the existing 81 × 65 × 25 field with 192 primary directions per location. That is 25,272,000 primary samples. At the first surface it also samples a cosine-weighted second ray. Each hit is tested against the same nine sun positions as the game. All 3,553,875 RGB bytes for the first bounce matched the shipped atlas. The original tracer also generated byte-identical probe output after extracting the shared scene reader.

A separate evaluation at 24 positions integrated the diffuse cosine directly for 26 orientations and seven daytime keys, from 07:30 to 16:30. Two independently rotated sets of 32,768 paths per position were averaged. The resulting **4,368 cases** share geometry and ray samples. The metric is the RGB error norm divided by the reference RGB norm, computed over all cases in each row. Bright samples have more weight.

| Model | Reflected sunlight error | What changes |
|---|---:|---|
| Base | 21.0% | One bounce and a vertical direction estimate from the live atlas |
| Two bounces with the original vertical model | 20.7% | Isolates the extra bounce |
| Three direction components, one bounce | 10.1% | Measures the importance of directional information |
| **Compact** | **9.5%** | Two bounces and three first-order terms |
| Two bounces with diagonal quadratic terms | 8.7% | Adds two shape terms |
| **Full** | **7.1%** | Three linear terms and all five independent quadratic terms |

| Area | Base | Compact | Full | Share of returned sunlight from the second bounce |
|---|---:|---:|---:|---:|
| Trail | 45.3% | 27.7% | 24.7% | 11.8% |
| Canopy edge | 31.4% | 14.4% | 10.3% | 5.1% |
| Beach | 15.2% | 6.5% | 4.8% | 2.5% |
| Shore and rock | 33.8% | 15.8% | 12.0% | 4.4% |

These errors describe only the reflected sun term at probe centers. The reference includes the same simplified materials, cutout geometry and two diffuse bounces. It excludes direct sunlight at the receiver, sky fill, mirror reflections, open water, changing wetness, the traveler and wind. The benchmark does not include interpolation between grid points and time keys, autoexposure or the screen-space correction. It cannot establish an improvement percentage for a final image. The shaded trail remains difficult. For upward-facing receivers Full still had 36% relative error against a relatively weak returned signal. Try better placement, visibility tests and additional samples near obstructions before adding more bounces.

The [frame comparison](gi/frame-differences.json) is separate. In the captured boulder view, 13.38% of pixels changed by at least eight 8-bit levels in one or more channels. The trail frame measured 0.20%, the palms 1.31% and the tide 3.10%. This indicates where the effect is visible. The direction of improvement comes from the independent lighting comparison.

## Trial and memory cost

Base and Full share one 3,807 × 1,625 lossless atlas. Keeping both variants makes the file 14.15 MB versus 3.61 MB for the original light texture. The separate game HTML is about 49.4 MB with everything embedded. It makes no runtime network requests.

Both new modes use two traced bounces. Per sun key Full stores three color bytes plus eight signed directional and shape terms shared across the color channels. Three trilinear RGBA8 volumes add 13.56 MiB to the original 5.02 MiB of probe data. The trial holds all modes in GPU memory for immediate switching. Per vertex the sky takes one sample. Base takes two extra volume reads, Compact four and Full six, including both time keys. Compact skips the last pair of reads. A dedicated Compact build could omit the unused coefficients. Switching the trial into Compact does not free GPU memory. A production version could keep only the two surrounding sun times on the GPU and preload their successors.

The [High](gi/high/checks.json) and [Mobile](gi/mobile/checks.json) captures used offline Chromium with ANGLE SwiftShader. High rendered at 800 × 450 and Mobile at 640 × 360. Keyboard and emulated touch switched the modes. Movement succeeded with no recorded WebGL errors. All eight test files passed. These checks do not predict sustained phone or RTX performance. The offline test supplied the HTML as a local document. Android file handlers and managed browsers can impose separate restrictions on downloaded HTML.

**Next physical-device check.** Choose High and Advanced. Compare Base and Full at the same internal resolution while looking at the boulder. For each mode run **Run coast walk**, save the result and repeat after ten minutes in the foreground. Keep the device orientation, graphics preset, viewpoint and power mode the same. Use the saved average and p95 frame intervals and inspect foliage while turning. The JSON identifies the GI selection. Repeat with Compact if Full raises the warm frame time or causes visible stalls.

## Reproduce the trial

These trial-only commands apply to the archived **Anua-GI-source.zip**. The main project now packages the light maps with different commands in [the release guide](HYBRID.md#regenerating-the-lighting). The archived trial includes a finished browser build in `dist`, the precomputed `study/encoded.bin`, the high-sample reference CSV and the raw checks. In the extracted project folder with Node 22.12 or newer, serve the included trial with the following command.

```sh
node tools/serve.mjs
```

Open [the local trial](http://127.0.0.1:3000/) on that computer. Use `?gi=base`, `?gi=compact` or `?gi=full`. The downloadable game HTML can be opened separately in a browser that permits local scripts.

To rebuild the trial, use the following commands from the project folder. The special Vite plug-in applies only to the trial build. It checks that each required shader hook exists before composing the scene. The ordinary `npm run build` creates the public baseline in `dist`.

```sh
npm ci
npm test
node tools/gi/build.mjs study
node tools/standalone.mjs study/trial Anua-GI.html
node tools/gi/check.mjs Anua-GI.html
node tools/gi/check.mjs Anua-GI.html --high
node tools/gi/report.mjs
node tools/gi/report-check.mjs
```

For the two Chromium checks, set `CHROME` to a Chromium executable if it is outside `/usr/bin/chromium`. The optional full rebake below uses a little-endian Linux host with Embree 4 headers and library, a C++17 compiler and OpenMP. Run it before the trial build to regenerate the included data. The measurement script checks the first bounce against the current public asset. Regenerate the baseline first if you change the scene.

```sh
mkdir -p study
node tools/bake-scene.mjs study
g++ -std=c++17 -O3 -fopenmp tools/gi/bake.cpp -lembree4 -o study/bake
g++ -std=c++17 -O3 -fopenmp tools/gi/reference.cpp -lembree4 -o study/reference
OMP_NUM_THREADS=4 study/bake < study/scene.bin > study/field.bin
OMP_NUM_THREADS=4 study/reference < study/scene.bin > study/reference.csv
node tools/gi/measure.mjs study
```

The main entry points are [the second-bounce tracer](../tools/gi/bake.cpp), [direct integration](../tools/gi/reference.cpp), [model comparison](../tools/gi/measure.mjs) and [the current WebGL shaders](../src/irradiance.js).
