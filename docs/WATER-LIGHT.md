# Refraction, shadows and shoreline reflections

Stand thigh-deep at the spring, press **V**, zoom in and orbit until the hat crosses a sunlit patch of the bed. The shadow of a frond should continue past the brim. Turn toward the sand to see the short shadows of the low plants beside the softer palms. Wade out and look back at the wet rocks from near water level.

| Previous build | Updated build |
| --- | --- |
| ![Pixels that lost refraction highlighted in pink](water-light/legacy-mask.png) | ![Same wading camera in the updated game](water-light/brim.png) |
| ![Palm shadow and shoulder before](water-light/legacy-shade.png) | ![Palm shadow and shoulder after](water-light/shade.png) |

These are local WebGL renders. The pink diagnostic runs only in the offline check.

## What caused the second outline

[The water shader](../src/water.js) looks up the bottom at a displaced screen coordinate. The opaque buffer also contains the hat, shirt, banks and stones. When that lookup landed on something close, the old code switched instantly to the original coordinate. These pixels saw a different part of the sand. The outline traced the foreground object displaced by the refraction offset.

The earlier fix checked the height along the displaced camera ray. In third person it also reduced refraction within 1.06 m of the projected body. That made lines of light on the bottom curl around the character, even in water with no obstruction.

The [shared refraction shader](../src/refraction.js) uses the same depth tests in both cameras. When the traveler is visible, the renderer projects his animated body capsules onto four screen axes, clipping submerged segments at the local surface. In this outline the water uses the undisplaced scene color. The offset resumes smoothly outside it over a distance based on the projected bend. This trades some nearby bed distortion for a continuous view around his arms and shoulders. Submerged limbs outside the outline still refract. The guard uses two vectors and no extra scene pass. It limits the projected ray as a whole at grazing angles and near the frame border. The water surface, sun patterns and mirror keep their own motion.

- On a submerged surface, reciprocal camera depth varies linearly along the screen projection of a straight ray. When the ray passes behind the measured surface, interpolate the crossing in reciprocal depth and check the corrected sample once. This is exact for a single plane within the tested interval.
- At a foreground silhouette, check beyond the target and halfway along long local displacements. Refine a detected crossing at most six times and ease back to leave room for the bilinear colour sample. All lookups use the existing opaque depth texture.
- Run `npm run check:webgpu` to exercise the actual shader against a sloped shelf, a post, a moving silhouette and the viewport edge. For the scene check use `VIEWS=knees,knees-mask,rocks,rocks-mask node tools/water-light-check.mjs`.

A screen buffer can never reveal the ground hidden behind an opaque object. Thin, overlapping surfaces can still exhaust the safe interval. The diagnostic counts pixels where the guard had to revert immediately, across the **whole frame**. The count only measures this particular failure mode.

Historical measurements from the original outline fix follow.

| Fixed 580 × 600 view | Previous hard fallback | Remaining hard fallback |
| --- | ---: | ---: |
| Hat against the stream | 4,074 | 14 |
| Across the pool | 3,903 | 0 |
| Shoulder crossing a palm shadow | 2,554 | 0 |

The remaining 14 pixels were all in the top 104 rows near the distant coast. The diagnostic counts a saturated magenta marker after exposure. The shots use the same camera, time and sun position in both builds.

## Direct sun

[The palm grove](https://everythingplayadelcarmen.com/wp-content/uploads/2014/06/DSC02225.jpg) and [the open spring](https://everythingplayadelcarmen.com/wp-content/uploads/2014/06/DSC02223-e1424978183368.jpg) at Punta Esmeralda show soft merging palm shadows, tighter dark detail at the feet of objects, and a readable bottom between patches of reflected sky. These photographs from [Everything Playa del Carmen](https://everythingplayadelcarmen.com/the-secret-beach-in-playa-del-carmen-where-locals-have-fun-shhhhh/) were visual references only.

The solar disc spans roughly 0.53°. At 6 m from the caster a straight edge on a surface normal to the sun has a full transition around 56 mm wide. Its central 10–90% band is about 38 mm for a uniform disc. The two existing 3072 × 3072 sun maps cover 40 m, giving 13 mm texels. A map under a close camera needs stable fractional coverage.

[The filter](../src/atmosphere.js) groups adjacent weights into hardware bilinear depth comparisons. Fixed geometry gets a compact 3 × 3 filter in four reads. Leaves and the moving character get a 5 × 5 filter in nine. A fully shadowed fixed sample can skip the second kernel. Short contact rays still ground nearby detail. The high path uses at most 13 filtered comparisons for this function, previously 14. The wind animation, shadow update cadence and map sizes are unchanged.

The old kernel switched radius using two blocker tests at the centre. The new widths are approximations for each caster group. The filter does not measure the height of each individual leaf. Full PCSS would require a raw blocker-depth search and more filtering work. The ocean already uses all 16 guaranteed fragment samplers.

| Controlled WebGL edge | Previous 10–90% | Updated 10–90% | Previous → updated distinct 8-bit levels |
| --- | ---: | ---: | ---: |
| Fixed | 16.68 mm | 28.48 mm | 126 → 192 |
| Moving | 32.15 mm | 37.43 mm | 182 → 236 |

The edge test runs the actual fragment functions over eight map texels at 64 samples per texel. Both transitions were monotonic. The largest step fell from 4 to 2 levels and the new grouped kernels matched the direct weighted reference to within 0.5 of one level on SwiftShader. This measures filter behaviour, independent of material detail, animation or display resolution.

## Reflections

![Shore reflected in the sea at a low angle](water-light/reef.png)

[One cached mirror](../src/reflection.js) follows the resting water height up the channel to the pool at +0.234 m. The mirrored scene rejects submerged pieces of the bank, scanned rocks and swimmer at their local waterline. Its alpha stores a compressed camera depth. Both wet sand and water project a world-space reflected ray into that same view. The estimated hit distance lets a nearby rock shift less than distant leaves. The shader filters that lookup as the projected normal variation grows, and suppresses direct sky reflections from downward-facing rays. The water uses the unpolarised Fresnel equations at an air-to-water index ratio of 1.333.

The extra mirror-depth lookup uses the existing colour texture. There is no new scene pass, render target, sampler, or increase in reflection frequency. A single plane cannot reproduce multiple bounces or resolve every overlapping surface and off-screen object. The shader blends to sky at the mirror boundary. Individual waves still affect normals and positions.

## Beach optics around the island

The cove and the outer survey use the same surface shader. In [clear shallows](https://mixkit.co/free-stock-video/crystal-clear-water-flowing-over-the-sand-51667/) the bed stays visible while its edges bend. [Low sunlight](https://mixkit.co/free-stock-video/sunrise-over-ocean-waves-7491/) breaks into glints over waves and stretches across the draining film. [Soft light in Thailand](https://www.pexels.com/video/beach-in-thailand-7356537/) still reflects off the sand behind the foam.

- Reuse the transmitted cosine for [Snell and Fresnel](https://pbr-book.org/4ed/Reflection_Models/Specular_Reflection_and_Transmission). The vertical clearance to the first opaque surface limits the projected bend. The accepted sample's submerged height sets the return path. Keep [bed lighting and return attenuation](https://pubmed.ncbi.nlm.nih.gov/18286131/) separate. Screen edges, occlusion and nearly horizontal views still need bounded approximations.
- As a pixel spans more short waves, reduce resolved tilt and widen the reflection filter and sun highlight. This is a small approximation to [Bruneton, Neyret and Holzschuch](https://www-evasion.imag.fr/Publications/2010/BNH10/). The 22 cm footprint scale and grazing response are visual fits. Keep the coast in the existing mirror. Evaluate the fallback sky only where the mirror has incomplete coverage.
- Keep [direct glints](https://www.oceanopticsbook.info/view/surfaces/cox-munk-sea-surface-slope-statistics) shadowed and omit the duplicate solar disc in the mirror. Let the thin film on exposed sand reflect its surroundings even in shade. These changes reuse the existing targets and reflection schedule.

For a short eye-level check, try the east beach at (43.6, 17) near 06:39, the opposite shore at (0, 65) at noon and the west beach at (−40, 17) near 17:21. Turn across the glint, then look down at the shallows near the cove rocks. Inspect the moving waterline and silhouette edges.

## Reproduce locally

Run from the project directory with Chromium and the npm dependencies installed. Set CHROME to the path of the executable if needed. The tools load the build from disk and only write local captures.

```sh
npm run build
node --test --test-isolation=none tests/*.test.mjs
node tools/shadow-edge.mjs
W=580 H=600 VIEWS=glancing,reef,brim,brim-mask,wade,wade-mask,shade,shade-mask,bank,frond,swimming,night node tools/water-light-check.mjs
DRAW_LIMIT=1 W=460 H=280 VIEWS=inland,night,creek node tools/sampler-check.mjs captures/light-limit
W=460 H=280 RUNS=5 TOUCH=1 VIEWS=shade,palm,reef node tools/water-light-check.mjs captures/light-motion
```

Use ARCHIVE pointing to a saved dist directory to test an older build. For the edge test use BASELINE pointing to the previous src/atmosphere.js. Chromium 156 with ANGLE SwiftShader passed the 16-fragment-texture compatibility check. All 69 programs linked, the sea used 16 and the rock shader used 15. All 95 project tests passed.

## Short motion comparison

The [previous build](water-light/motion-before.json) and [release](water-light/motion-after.json) ran sequentially in Chromium 156 on ANGLE SwiftShader, with a 460 × 280 drawing buffer and touch emulation. For each view the driver captured five frames at 1/60 s simulation intervals. Timing excludes each reset frame, includes two cached and two refreshed mirror frames per view, and ends after a synchronous GPU readback. These are software capture costs. The four samples per camera do not establish sustained performance or predict a laptop or phone frame rate.

| Camera | Previous mean ms | Updated mean ms | Mean draws in both |
| --- | ---: | ---: | ---: |
| Wading in shade | 3,909.9 | 4,117.6 | 197 |
| Palm grove | 4,289.7 | 4,411.1 | 176.25 |
| Reef | 7,124.9 | 7,460.3 | 227.5 |
| All 12 measured frames | 5,108.2 | 5,329.7 | 200.25 |

The mean capture time increased 4.34%. Both versions used 107 textures and 69 programs. In the wading shot, the average number of pixels changing by more than 40 luma codes per frame dropped from 38.25 to 7. That count covers the full width from row 73 down, using absolute changes of 0.2126 R + 0.7152 G + 0.0722 B on the rendered 8-bit channels. It includes legitimate wave motion as well as discontinuities. It is a diagnostic for this shot only.

For hardware checks, press **I** to verify the renderer and internal resolution. Run the timed walk after a fresh load and again after ten minutes at the same resolution. Also orbit the wading character and compare the worst frame times in the pool. The timed walk follows the original beach route.

## Reading

- [GPU Gems 2 on refraction masks](https://developer.nvidia.com/gpugems/gpugems2/part-ii-shading-lighting-and-shadows/chapter-19-generic-refraction-simulation) and [Looking Through Water](https://catlikecoding.com/unity/tutorials/flow/looking-through-water/) illustrate foreground contamination in screen-space refraction.
- [GPU Gems on shadow map antialiasing](https://developer.nvidia.com/gpugems/gpugems/part-ii-lighting-and-shadows/chapter-11-shadow-map-antialiasing), [MJP’s sample](https://therealmjp.github.io/posts/shadow-maps/) and [Filament’s shadow shader](https://github.com/google/filament/blob/main/shaders/src/surface_shadowing.fs) cover bilinear comparisons and Ignacio Castaño’s optimised PCF technique.
- [NVIDIA’s integration paper](https://developer.download.nvidia.com/whitepapers/2008/PCSS_Integration.pdf) explains the costs of contact-hardening soft shadows. [Three.js LightShadow](https://threejs.org/docs/pages/LightShadow.html) describes the banding and bias tradeoffs of simply increasing the radius.
- [Filament’s material model](https://google.github.io/filament/Filament.md.html) covers dielectric response and filtering of specular detail.
