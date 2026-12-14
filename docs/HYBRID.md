# Light on the shoreline

[Play High with Full GI](https://anua-cove.jesf777.workers.dev/?quality=high&gi=full) · [Mobile with Compact GI](https://anua-cove.jesf777.workers.dev/?quality=mobile&gi=compact) · [Compare the released frames](hybrid/compare.html) · [Baked light study](GI.md)

![Third person view from the waterline with Full GI](hybrid/high/tide-Full.png)

The [surf release](SURF.md) starts with GI **Off** on both presets. Use the explicit links above to reproduce this earlier lighting study. Tap **GI** or press **G** to cycle Off → Base → Compact → Full → Off while staying in the same place. Try the shaded side of the boulder where it meets the sand. As the swash recedes, compare the reflections on the smooth wet beach with those on the rougher stone. Under the leaves, look at the underside of the hat and the traveler’s shirt. Much of the trail lighting is direct sunlight or filtered sky light, so the GI difference is smaller there.

## What changes during play

1. The [offline tracer](../tools/gi/bake.cpp) traces the sun through the actual high-detail cove with the leaves in their rest pose. At each of 131,625 points 50 cm apart, it records two diffuse bounces at nine daylight times. The direction matters when a surface faces the sunlit beach on one side and shaded greenery on the other. Sky access is stored separately.
2. [Directional sampling](../src/irradiance.js) blends the pair of sun times surrounding the clock. Both new modes track the mean incoming direction. Full adds five independent second-order terms to represent the angular spread. Interpolation accounts for differences in the amount of light between the two times.
3. [Local ground lighting](../src/local-bounce.js) covers 16 × 16 m around the player. Every frame it reuses the current moving and static shadow maps, terrain slopes, swash, wetness, foam and approximate sand or soil reflectance. This replaces a fraction of the precomputed light from below. The grid is aligned to the world at all sampled scales. Its edge weight follows the continuous player position. A shaded rock can catch light from sand behind the camera.
4. [Materials](../src/surfaces.js) use that grid to estimate downward reflections on rock and wood. A second projected lookup refines the hit height. Roughness and reflection distance control softness. The wet beach also filters the planar reflection by roughness. The ocean keeps its own wave normals, refraction, foam, sky and reflected scene.
5. **Advanced** [contact lighting](CONTACT.md) is enabled on both presets. This separate screen-space pass handles nearby visible details, small occluders and local color return. **AO only** isolates the occlusion signal. Changing **Lighting** leaves the selected GI mode in place. Changing **Quality** also preserves GI. With GI Off, the contact pass keeps occlusion and shadows while disabling local color transfer.

## Data and cost

| Mode | Default | Additional web download | 3D texture payload | Live ground grid |
|---|---|---:|---:|---|
| Off | Both presets | 0 | 526,500 B | Off |
| Base | Manual comparison | 0 | 5,265,000 B | Off |
| Compact | Optional | 5,322,882 B | 2,106,000 B | 64 × 64, 25 cm |
| Full | Optional | 9,140,982 B total | 3,685,500 B | 128 × 128, 12.5 cm |

The download column excludes the common game assets and original sky / Base atlas. Full adds a 3,818,100-byte shape map to Compact. Only the active pair of times occupies the new 3D GPU textures. Base retains the old nine-time layout. These byte counts include shared sky data. They exclude driver overhead, all other textures, onscreen buffers, the local grid and CPU-side copies. Loaded coefficient arrays stay available in system memory for quick switching. The self-contained HTML includes every mode.

On the web, `?gi=base` starts without downloading either additional file. `?gi=compact` and `?gi=full` explicitly select modes. If the extra shape data fails to load, the game tries Compact. If the first file fails, it can continue with GI Off. Use `?quality=high&lighting=standard&gi=base` to compare the earlier defaults.

## Verification of the earlier hybrid release

The [study](GI.md) measured 21.0% relative RMS error for the Base diffuse sunlight model, 9.5% for Compact and 7.1% for Full against a higher-sample reference at 4,368 combinations of probe position, orientation and hour. This measures the baked sunlight component at the probe centers. It excludes the live local correction, the sky, direct sun, specular reflections, animation and final image. It does not quantify overall realism.

- The packed files were decoded and compared to all 13,030,875 original coefficient bytes through all eight time intervals. The [tests](../tests/hybrid.test.mjs) verify the shared time slice on both sides of every transition.
- A [Compact GPU readback](hybrid/dynamic.json) moved the local lighting grid 2 m with frozen shadows. All 12,480 overlapping channel values compared identically. Advancing the scene changed the red component by more than two levels in 433 cells. At the waterline, comparing wetness with the same shadows and a cleared wetness channel showed a drop of more than one red level in 714 cells and an increase in zero cells.
- [Matched captures](hybrid/frame-differences.json) use the same camera, simulation time, Advanced lighting and preset. For the 800 × 450 boulder image, about 9.9% of pixels changed by at least eight levels in any 8-bit channel, versus 0.24% on the trail and 1.84% at the tide. These counts show where to look, without assigning the direction of improvement.
- [Public browser check](hybrid/public.json) used a fresh signed-out Chromium profile. The High link drew at 960 × 540 with Full and Advanced. Movement and mouse look worked, and the narrow desktop kept one canvas. [Phone emulation](hybrid/touch/checks.json) covered portrait, landscape, denied orientation lock and simultaneous movement, turning and jumping. The [landscape phone preset check](hybrid/touch/quality.json) started on the High share link and tapped Mobile and then High. The modes switched from Full to Compact and back to Full. Each additional map loaded once. [Mobile](hybrid/mobile/checks.json) and [High](hybrid/high/checks.json) also loaded with the single game HTML as the only document in offline Chromium.
- The [timed walk](walk-hybrid-loaded.json) used Three.js r187 and WebGL 2 on ANGLE SwiftShader, 640 × 360, third person, Mobile, Compact and Advanced. The renderer ran on the CPU. It averaged 0.56 FPS and 1,796 ms per frame across just 21 intervals. The route advanced 47.72 m with 27 wet steps and one stone splash. All 21 measured frames updated both foliage shadows and ground light. Browser timings on a software renderer cannot predict either target GPU or thermal throttling.

**Device check.** On each cool device open the explicit Full link, choose landscape on the Galaxy, check that GI reads Full and open the clock menu. Turn on **Show performance** and use **Run coast walk**. Save the 37-second measurement. Leave the cove running in the foreground for ten minutes, then repeat at the same internal size, power mode, preset and orientation. Compare mean and p95 frame times using [the guide](../README.md#repeat-the-same-walk-cold-and-warm). Reduce scale first if time climbs. To isolate GI, switch only GI to Compact and repeat under the same conditions.

## Repeating the checks

Install the locked dependencies, build, create the single-file export and start the local server as described in the [project guide](../README.md). From a second terminal in the project folder, run each browser test separately. The release check uses the public Worker.

```sh
npm test
node tools/hybrid-check.mjs
node tools/profile.mjs --after-load --hybrid
node tools/gi/check.mjs Anua-Cove.html
node tools/gi/check.mjs Anua-Cove.html --high
node tools/hybrid-review.mjs
node tools/hybrid-review-check.mjs
node tools/release-check.mjs --hybrid
COVE_URL=https://anua-cove.jesf777.workers.dev/ SCREENSHOTS=docs/hybrid/touch LIGHTING=advanced node tools/landscape-check.mjs
COVE_URL=https://anua-cove.jesf777.workers.dev/ node tools/hybrid-quality.mjs
```

## Regenerating the lighting

Both PNGs are already in the project. Only rebuild when changing the underlying scene or tracer. Regenerate [the baseline](LIGHTING.md#reproduce-the-bake) first for changed geometry. Use Linux with Embree 4, a C++17 compiler, OpenMP and the locked npm dependencies. The reference creates data for the calibration study. The current packer writes both production PNGs to `public/assets`.

```sh
mkdir -p study
node tools/bake-scene.mjs study
g++ -std=c++17 -O3 -fopenmp tools/gi/bake.cpp -lembree4 -o study/bake
g++ -std=c++17 -O3 -fopenmp tools/gi/reference.cpp -lembree4 -o study/reference
OMP_NUM_THREADS=4 study/bake < study/scene.bin > study/field.bin
OMP_NUM_THREADS=4 study/reference < study/scene.bin > study/reference.csv
node tools/gi/measure.mjs study
node tools/gi/build.mjs study
npm test
npm run build
node tools/standalone.mjs
```

## Limits and next steps

The baked field uses stationary geometry, compressed direction data and approximate material colors. The live patch estimates a single ground height and cannot resolve all layered vegetation, overhangs or submerged reflections. The screen-space pass sees the foremost opaque surfaces. The mirror has a finite field of view. This is a hybrid approximation. Full dynamic ray tracing would require a different pipeline.

Prioritize depth-aware probe interpolation at rock edges to reduce light leaks, then project refracted sunlight from the simulated waves onto the bed. Compare the moving caustics at the same wave phase and measure the additional warm frame time on both devices before widening the scene.
