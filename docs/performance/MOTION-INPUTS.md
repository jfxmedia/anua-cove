# Temporal reconstruction on WebGPU

In **Cove settings → Super resolution**, select Native (100%), Ultra Quality (85%), Quality (75%), Balanced (67%) or Performance (50%). Each percentage applies to width and height. The UI and canvas keep their output size. All four island entries share this WebGPU implementation. It uses no external model or frame generation.

Native keeps the reference 4× MSAA path where supported. Each lower named mode runs one sample per scene pixel and reconstructs the display image. Switching modes releases obsolete history, including when moving between a manual 75% and Quality. Choosing Custom keeps the current percentage and turns off temporal reconstruction. Editing **Render resolution** or using the phone shortcuts also returns to the regular renderer. The saved `anua.superResolution` choice only applies if it matches `anua.renderScale`. Existing percentages and Auto stay manual or automatic until the player chooses a named mode.

## Matched trials

Explicit sampling studies hide the preset selector and control their own sampling for that visit. Compare these links with each other at the same render scale, effects and reflections. Compare Native separately.

| Query | Result below native resolution |
| --- | --- |
| `?upscale=control&msaa=1` | Existing single-frame reconstruction at one sample |
| `?upscale=reconstruct&msaa=1` | Jittered temporal reconstruction with a fitted spatial filter for rejected pixels |

Both links start at 75% if the browser has no saved render resolution. A saved percentage or a supported Auto choice takes priority. The links leave storage alone. The gear menu continues to save manual changes. At 100% both trials use the same single-sample control without reconstruction buffers. Check the current resolution and mode in the menu. A normal visit restores the saved sampling policy. The older camera-only history and spatial diagnostics run separately.

## What moves

A stencil on the scene depth target records the visible class. Ground and static rock can use camera motion. The hull and thrown stone each use their actual previous rigid transform. Deforming plants, characters, the mooring line, silhouettes with mixed classes and unknown materials use only the current frame. The background copy writes RGB alone, so the water and transparent passes can mark their actual coverage in composite alpha. This keeps the opaque bed from supplying history through foam, spray and water.

Eight Halton offsets move the eye projection by less than half a render pixel. Mirrors and the simulation keep the nominal lens. A single compute pass reconstructs display pixels and stores depth and class at the input resolution. A 2×2 footprint must agree in class and have similar depth. The previous depth, class, color and projected position must also agree. Four previous display samples contribute according to subpixel position. Only matching classes contribute, and together they must carry more than half the interpolation weight. Fast motion or a lighting change reduces the blend. A local range and variance clamp limits how far the previous color can pull a moving shadow. Resizes, camera cuts, changes of lens, clock jumps, frozen time, submersion, resurfacing and resets reject history.

Each pixel starts with a blend of bilinear and smooth interpolation. The same four samples favor the smoother diagonal at a high-contrast edge. Moving foam, reflections and wind-blown leaves keep this current-frame result. Eight coefficients depend on contrast and render scale. Run `node tools/train-reconstruction.mjs` to regenerate them from island material maps. The test holds out part of each map. It measures interpolation of texture channels, which cannot establish motion quality on rendered waves or leaves. This approach draws on [IM-LUT](https://openaccess.thecvf.com/content/ICCV2025/papers/Park_IM-LUT_Interpolation_Mixing_Look-Up_Tables_for_Image_Super-Resolution_ICCV_2025_paper.pdf), [Qualcomm's mobile temporal upscaler](https://github.com/SnapdragonGameStudios/snapdragon-gsr/blob/main/sgsr/v2/README.md) and [AMD's guidance on reactive surfaces](https://gpuopen.com/manuals/fidelityfx_sdk/techniques/super-resolution-temporal/). It uses the game's own WebGPU shaders and compressed radiance encoding.

History uses two RGBA8 display buffers and two R32Uint input buffers. At 809 × 1465 input and 1079 × 1953 output those buffers total 25.12 MiB, excluding depth/stencil, other targets and driver overhead. On GPUs with timestamps, `reconstruction` is a detail within `exposure`. The additional dispatch, stencil writes and bandwidth cost must be measured. Check swaying leaves, thin foam and newly exposed wet sand, especially during fast turns. Close coplanar surfaces of the same class can still pass the depth test. Motion on a changing surface can still shimmer.

## Verification

Run `node --test tests/motion-inputs.test.mjs tests/reconstruction.test.mjs tests/reconstruction-filter.test.mjs`. For numerical browser checks, serve the built game on loopback with an unused port. Set `PORT` and `CHROME`. Run `node tools/check-super-resolution.mjs` for live mode changes and `node tools/check-reconstruction.mjs` for the diagnostic URL. Use `PC=1` for the desktop launcher, `CLIP_PI=1` for a longer startup timeout and optionally `EXTRA='gpuFoliage=1&clusterLod=1&adaptiveWater=1'` to verify combined activation. These checks read only numeric results and produce no previews.

A separate handheld diagnostic (`/gpu/?verify&msaa=1&motionInputs=1`, `node tools/check-motion-inputs.mjs`) derives an unjittered motion field without reconstructing display color. The two RGBA16F buffers cost 16 bytes per render pixel combined. Red and green store previous UV minus current UV. Blue stores current view depth. Alpha holds the class, negative on rejection, zero for unknown and −4 on water coverage. Normal play and the fused reconstruction never allocate these diagnostic fields.

Compare the same resolution, effects and mirror settings during the cold and warmed-up walks on both target devices. Compare against the full-quality reference separately. A software browser verifies execution and rejection conditions only.
