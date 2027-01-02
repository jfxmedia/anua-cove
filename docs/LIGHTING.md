# Anua Cove in light

[Walk under the palms at 07:06](https://anua-cove.jesf777.workers.dev/?quality=high&view=first&start=palms&hour=7.1) · [Start on the trail at 09:42](https://anua-cove.jesf777.workers.dev/?quality=high) · [Compare matched frames](lighting/compare.html)

![First light through the canopy, rendered by the public browser build](lighting/live.png)

For the current defaults and directional bounces, see [the hybrid renderer](HYBRID.md). The descriptions below cover the common lighting and Standard mode. [Advanced lighting](CONTACT.md) adds screen-space shadowing and nearby color bounce after the opaque pass.

## What to look for

Start in landscape at first light. The gaps between leaves pick out shafts in the humid air and stripes along the beach. Turn slowly toward the water and watch the shaft intensity fall as the angle to the sun changes. On the default trail, inspect the reflected light under the hat, the cool shade and the patches of warm sun on the path. On the beach, watch the shadowed side of the main boulder. It picks up light from the sand and shallows. The same exposure affects the foam, reflected sky and land.

The links support `quality=mobile` or `quality=high`, `view=first`, `start=palms` and `hour` in decimal hours from 6.25 through 17.75 in steps of 0.05. Reset returns to the trail. The measured walk always restores 09:42. The ordinary public link remains third person with the device default quality.

## How indirect light reaches the scene

The offline tracer uses the placed geometry, scan UVs and leaf transparency. The bake includes 1,530,139 triangles. It omits the traveler, open water, offshore scenery, grass tufts and small debris. The ground uses approximate regional reflectance. The damp seabed contributes an approximate blue-green bounce.

The tile has 81 × 65 × 25 sample positions at half-metre intervals. The 131,625 positions cover 40 m across, 32 m along the trail and 12 m vertically. Positions under terrain move up to 11.5 cm above it to avoid drawing black bands onto slopes. Each location uses 192 stratified directions. That gives 25,272,000 primary rays. At a hit, the tracer tests visibility toward each applicable sun direction and estimates one diffuse bounce. It treats the backs of leaves as partially transmitting. Nine sun samples span 06:00 through 18:00. A short filter reduces noise between neighboring cells.

| Probe center in metres (x, y, z) | Estimated overhead sky irradiance relative to unobstructed sky |
|---|---:|
| Trail, −0.5, 2.5, 14 | 7.4% |
| Canopy edge, 0.5, 1, 7.5 | 28.9% |
| Sand, 0, 1, 3 | 48.3% |
| Shallows, 0, 0.5, −3 | 68.0% |

These are cosine-weighted probe samples of the virtual geometry before the additional fill from nearby surfaces. Both presets load the same 3.61 MB lossless atlas. The browser converts the atlas once per view into two RGBA8 3D textures, about 5.02 MiB total. Vertex shaders use one trilinear read for sky and enclosure and two for the neighboring time slices. The ground retains its fragment texture budget. Outside this patch the field fades to open sky. Rebuild it after changing large objects, the sun trajectory or the canopy layout.

Wind and the traveler still update the direct shadow maps each frame. Comparisons at two extra depths estimate whether the moving blocker is near the receiver, adjusting the width of the penumbra. Light filtering through the canopy uses 14 shadow samples on Mobile and 30 on High along each reduced-resolution view ray. Nine depth-weighted samples reconstruct the result. The mist, breeze and contact shading remain dynamic. The broader indirect light follows the static arrangement and time of day. It does not follow each moving leaf or receive bounce from the character.

## Exposure and highlights

The sky comes from the [Kloofendal HDR panorama](https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky), repacked with a logarithmic curve. The photographed hotspot is limited so a single analytical sun can follow the clock. The solar altitude controls the color and intensity of direct light. The shaders preserve radiance above diffuse white through the mirror, wet sheen, refraction and foam. They store a bounded square-root encoding in multisample-compatible RGBA8 textures, up to 64 scene units. Filtering and blending in this format are approximate.

A 16 × 12 weighted meter looks at the finished scene, including water. Exposure adapts faster when emerging into sun than when stepping into shade. A small four-level blur spreads the brightest reflections. One film curve, sRGB conversion and dither finish the image. Chrome receives a standard SDR image. This renderer does not request HDR display output.

### Wet highlights and rain-adaptive lens scatter

The lens effect operates on the live composited scene, before tone mapping and SDR encoding. It does not tint materials, add emission to wet leaves or boost all water indiscriminately. Each source texel is decoded and gated by scene luminance (0.93–2.8), with a bounded highlight contribution (13). The first reduced target averages those contributions over its exact source footprint, including odd image dimensions. This keeps a bright moving glint from being averaged into a dark leaf before thresholding. The meter continues to read the unmodified scene.

The existing four-level pyramid retains the same targets and draw count. The later tent offsets follow internal/output resolution from 50% to 100%, mitigating rather than eliminating the unavoidable widening of low-resolution interpolation. Tight and wide gains are bounded separately: clear-weather gains 0.054 and 0.010; maximum 0.063 and 0.030. Rain, lingering leaf film, condensation, wet ground and fog come from the existing observer-local climate histories. A cloud modifies the already-lit scene, not the bloom threshold. Darkness attenuates the additional climate response. The wide term gently follows atmospheric moisture, whereas the tight term follows wet-film retention. This is a lens-scatter approximation, not per-pixel medium classification; mist, backlit spray and glossy leaves must already be lit by their existing materials. The gain never creates a halo without bright scene radiance. Bloom is computed from current scene radiance, not reconstructed history, so exposure, temporal or spatial reconstruction and user sharpness remain separate.

Reference techniques: [Three.js r187 BloomNode](https://github.com/mrdoob/three.js/blob/r187/examples/jsm/tsl/display/BloomNode.js), [Filament nine-tap downsample](https://raw.githubusercontent.com/google/filament/main/filament/src/materials/bloom/bloomDownsample9.mat), [Next Generation Post Processing in Call of Duty: Advanced Warfare](https://www.iryoku.com/next-generation-post-processing-in-call-of-duty-advanced-warfare/), and [ARM mobile rendering notes](https://developer.arm.com/cfs-file/__key/communityserver-blogs-components-weblogfiles/00-00-00-20-66/siggraph2015_2D00_mmg_2D00_marius_2D00_notes.pdf#page=21). Cove retains its own shader implementation and compressed scene buffers; no library was added.

## Reproduce the bake

The complete atlas is in `public/assets/light.png`. Running the site or rebuilding the JavaScript does not need the tracer. To generate new data, use a little-endian Linux machine with the project dependencies, a C++17 compiler, OpenMP and Intel Embree 4 development files. This bake used Embree 4.3.3. Run from the project root.

```sh
work=$(mktemp -d)
node tools/bake-scene.mjs "$work"
g++ -std=c++17 -O3 -fopenmp tools/trace.cpp -lembree4 -o "$work/trace"
OMP_NUM_THREADS=4 "$work/trace" < "$work/scene.bin" > "$work/probes.bin"
node tools/pack-probes.mjs "$work"
npm test
npm run build
node tools/standalone.mjs
```

The runtime layout and bake dimensions live in `src/probe-layout.js`. The exporter and runtime take sun directions from the same clock. The optional full texture rebuild in the [project guide](../README.md) runs `tools/sky.mjs` through `tools/pack.mjs`. The light field can be regenerated directly from the included models and textures.

## Checking the result

[Matched renders](lighting/compare.html) use identical High views, times and simulation states at 800 × 450. They are browser screenshots. Open the comparison from the extracted project or run `node tools/light-review.mjs` for a standalone version. [Looking back](lighting/inland.png) and [leaving the shade at noon](lighting/noon.png) show the same material and lighting changes from different viewpoints.

The [automatic walk](walk.json) and [walk started after loading](walk-loaded.json) use real animation frame intervals. See the [measurement notes](RENDERING.md#full-scene-and-quality-settings) for method and limits. The [touch checks](lighting-touch/checks.json) use controlled simulation steps in Chromium touch emulation. The [release test](lighting/public.json) checks the public Worker, the initial dawn pose, graphics errors, keyboard motion and mouse look. It uses the opt-in inspection flag. The regular public links serve the same build. The older scene studies remain available for comparison.

For the phone, use High with the same landscape orientation and internal size for both trials. Choose **Run coast walk** and **Save measurements** from the clock menu. Keep Chrome rendering in the foreground for ten minutes and repeat. Compare mean frame time and p95. The [measurement guide](../README.md#repeat-the-same-walk-cold-and-warm) includes a comparison tool.

The next visual test should focus on thin leaf edges and specular highlights in motion. Look for shimmer while orbiting in front of the sun, then compare a short temporal filter with the present antialiasing at the same resolution. Reject history across moving foliage, the traveler and newly uncovered water to prevent ghost trails.
