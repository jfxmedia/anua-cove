# Jungle lighting and render resolution

## Choosing a resolution

The gear or **M** opens **Cove settings**. At **100% · Native** the game renders at browser device resolution up to WebGL limits. The setting applies to both dimensions of the scene. At 85% a 2560 × 1440 window renders 2176 × 1224, about 28% fewer scene pixels. At 80% the reduction is 36%. These are pixel counts. Actual time saved depends on the cost of drawing the scene, running the simulation and presenting each frame.

Each browser profile stores one percentage in local storage on this site. It survives reloads, rotation and window resizes. A phone, a PC and the isolated Windows launcher profile can all keep different values. Clearing site data restores native. When storage is unavailable the control works for that visit. The inspection mode used by automated camera checks ignores player preferences.

At lower settings the water, depth, mirror, local lighting and bloom targets follow the smaller scene. The last pass samples the scaled image and four neighbouring points, reduces sharpening across high contrast edges and clamps the result to nearby colours. Native skips the four extra taps. The menu, text and final canvas retain their display resolution. The original texture detail, geometry, simulation and moving shadows remain enabled. Fine fronds can shimmer more at low percentages.

The filter uses the current frame only. It is an original WebGL 2 implementation. [NVIDIA's DLSS integration guide](https://github.com/NVIDIA-RTX/Streamline/blob/main/docs/ProgrammingGuideDLSS.md) calls for a native Direct3D or Vulkan device, render targets, motion vectors and depth. Chrome exposes no such DLSS interface to this game, including in the Windows launcher. [AMD's spatial upscaling overview](https://gpuopen.com/manuals/fidelityfx_sdk/techniques/super-resolution-spatial/) describes a heavier two-pass alternative. A future temporal solution would need reliable motion and visibility for moving leaves, waves and the player.

## Light under the canopy

- Plant surfaces use the measured direction and size of nearby sky openings. Wax reflects less sky under dense foliage. The sun can light the far side of thin tissue only when the geometric leaf faces away from it. The moving shadow projection gates both reflected and transmitted sunlight. Its outer edge fades to an estimate from the canopy overhead in the jungle.
- All 14 [leaf normal maps](FLORA.md#editing-plants) carry a transmission mask in alpha. The grass and litter atlas packs transmission in blue and roughness in alpha. Ribs, veins, dry patches and thick tissues pass less light. The colour map still controls cutout edges. The material uses the normal lookup it already performs. The [GPU Gems vegetation chapter](https://developer.nvidia.com/gpugems/gpugems3/part-iii-rendering/chapter-16-vegetation-procedural-animation-and-shading-crysis) covers backlighting in real-time foliage.
- An offline bake samples 256 × 192 × 24 points at 25 cm spacing. Each above-ground sample traces 48 short directions against alpha-tested plants and solid surfaces. Nearby blockers carry more weight within 86 cm. At runtime a single-channel 3D texture adds 1.125 MiB of probe data. Only foliage vertices inside the field sample it. Existing coarse occlusion counts toward the result. The field describes resting plants. Screen-space contact shading and live shadows follow motion.
- Thicker pockets of humid air catch light passing through gaps. The effect uses the existing shadow samples. The camera adjusts more slowly when entering shade, limits daytime brightening and retains the extra adaptation range at night.

## Running under the eastern canopy

The original sky probes end near the cove. As the island is planted, `crown-cover.js` records overlapping crown coverage, top height, ground height and retained moisture on a two-metre grid. Creek proximity and shallow hollows raise moisture. Salt exposure and the summit reduce it. Volumetric samples follow the terrain below the crown for up to 23 metres along the eye ray. The creek keeps its finer ground survey. Open sea and underwater views skip the forest veil. Moisture also controls the sheen of living leaves and the dampness of bark and litter. The vertex shader blends between the probe field and this grid at the edge of the bake. The trail and vegetation use the same shelter estimate where the detailed shadow projection fades out. This is an approximation of overhead cover. It cannot resolve individual gaps or the direction of a low sun.

The [shadow pass](../src/shadows.js) includes all terrain grids and seam strips. Its fixed map extends 1,400 m farther toward the sun than the moving canopy map, so low sunlight can be blocked by a ridge across the island. Both maps keep a 40 m square footprint and the same receiver bias in metres. [Volumetric lighting](../src/light-field.js) fades direct shafts at the edge of their shared coverage. The depth filter can still estimate diffuse mist near a silhouette but rejects direct light from a different depth. The [WebGPU terrain check](../tools/terrain-shadow-check.mjs) samples the actual shadow texture at three sheltered sites and a clear summit.

In third person the traveler's position controls foliage distance and trail cells. The camera still determines the view. Keep floor plants whose shadows reach the frame even if their leaves are offscreen. Test a run across a cell boundary and a camera retraction against a trunk. Check the trail ahead as well as the plants at the edge of the frame.

## Rebuilding the assets

The prepared versions ship with the game. For the shipping material bake, see [Megascans](FLORA.md#megascans). To regenerate the original base plates in a scratch checkout, use the repository Node version and dependencies. Rebuilding the shelter field also requires a C++17 compiler with OpenMP and Intel Embree 4 development files. Use a fresh scratch directory.

```sh
node tools/blades.mjs
node tools/musa-maps.mjs
node tools/epiphyte-maps.mjs
node tools/leaf-materials.mjs
mkdir -p captures/shelter
node tools/bake-scene.mjs captures/shelter --shelter
g++ -std=c++17 -O3 -fopenmp tools/leaf-shelter.cpp -lembree4 -o captures/shelter/trace
captures/shelter/trace < captures/shelter/scene.bin > captures/shelter/shade.bin
node tools/pack-shelter.mjs captures/shelter/shade.bin
```

## Matched checks

At 720 × 432, 09:42 and 1.375 seconds in Chromium SwiftShader, the average brightness of the displayed image changed as follows from the epiphyte release `0274810`. The calculation weights the displayed R, G and B values by 0.2126, 0.7152 and 0.0722. It describes the final screenshot, including exposure.

| View | Change | Draw calls before and after |
| --- | ---: | ---: |
| Resurrection fern | −20.9% | 194 |
| Trail arch | −18.0% | 233 |
| Banana clearing | −6.7% | 143 |
| Beach start | −0.1% | 135 |

```sh
npm run check
npm run check:webgl
W=720 H=432 VIEWS=fern,clearing,arch,cove,dawn,dusk,moon,tank,air,litter,walk,dive node tools/island-check.mjs captures/review
node tools/resolution-check.mjs
```

For device timing, compare native, 90%, 85% and 80% with **B** at the same display size, camera and power mode. Record the renderer, mean and P95 frame intervals, then repeat after ten minutes. Watch the edges of leaves and the surf while turning. Software rendering and touch emulation cannot establish sustained performance on the ASUS G16 or Galaxy S26 Ultra.
