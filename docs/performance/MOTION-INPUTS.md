# Temporal reconstruction on WebGPU

In **Cove settings → Super resolution**, choose how the scene reaches the display. The UI and canvas keep their output size. All four island entries share this WebGPU implementation. It runs locally without an external model or frame generation.

| Mode | Input per axis | What changes |
| --- | --- | --- |
| Native | 100% | Reference with 4× MSAA where supported |
| Native AA | 100% | Temporal anti-aliasing at full size |
| Automatic | 50–85% | Starts at 75% on handhelds and 85% on desktop. Targets 30 and 60 FPS respectively |
| Ultra Quality, Quality, Balanced, Performance | 85%, 75%, 67%, 50% | Single-sample input and temporal reconstruction at display size |
| Custom | Manual or phone Auto | Regular rendering at the selected scale |

Automatic uses the four named input sizes and measures sustained frame intervals. When GPU timestamps are available it uses them to avoid reducing quality during a CPU stall. It can reverse an ineffective reduction. Actual frame rates depend on the device and scene. Native AA, Automatic and the four fixed temporal modes enable **Track water and foliage** by default. Toggle it in place to compare the two motion policies. With **Show performance** enabled, close settings and check for **Temporal reconstruction**.

**Sharpness** starts at zero. A positive value adds contrast-limited sharpening in the final display pass, outside the stored history. Higher values can emphasize sparkle or noise. The design draws on [AMD CAS 1.2](https://gpuopen.com/manuals/fidelityfx_sdk/techniques/contrast-adaptive-sharpening/).

Each browser remembers the mode, sharpness and tracking preference. A saved mode must agree with the saved render resolution. Editing **Render resolution** or selecting **Smooth** or **Max Auto** returns to regular rendering. Custom keeps the current input percentage when leaving Automatic. Changing the tracking policy, scale or sampling layout discards previous samples. Old manual percentages alone never opt into temporal rendering.

## Matched trials

Explicit sampling studies hide the new controls and leave tracking and user sharpening off for that visit. Compare these links with each other at the same render scale, effects and reflections. Compare Native separately.

| Query | Result below native resolution |
| --- | --- |
| `?upscale=control&msaa=1` | Existing single-frame reconstruction at one sample |
| `?upscale=reconstruct&msaa=1` | Jittered temporal reconstruction with a fitted spatial filter for rejected pixels |

Both links start at 75% if the browser has no saved render resolution. A saved percentage or a supported Auto choice takes priority. The links leave storage alone. The gear menu continues to save manual changes. At 100% both trials use the same single-sample control without reconstruction buffers. Check the current resolution and mode in the menu. A normal visit restores the saved sampling policy. The older camera-only history and spatial diagnostics run separately.

## What moves

A stencil on the scene depth target classifies the visible surface. Ground and static rock use camera motion. The hull and thrown stone use their own previous transforms. Characters, the mooring line, mixed silhouettes and unknown materials use only the current frame.

With **Track water and foliage** enabled, both shaders estimate where a surface was in the previous frame. They encode the difference from camera-only motion in existing alpha channels. No extra draw or full-screen velocity target is required.

- Palm fronds and broad leaves evaluate the same bend at the previous wind time. Flexible grass and understory use the previous flutter with the same blade seed. Active contact hinges and oversized movements reject history. Leaf codes stay above the contact-light threshold, with four speed bands and eight directions.
- Water uses the moving surface depth, the simulated local current and an estimate of vertical displacement. Encoded offsets have finer steps near zero. The sea pass stores its existing depth attachment and uses a stencil to reject spray and other overlays. Foamy fronts, exposed edges and strong reflection changes rely on the latest image. A material point is only an approximation to the movement of reflected or refracted light.
- The feature adds texture reads and a depth and stencil store on the sea pass. This matters on [Android tile-based GPUs](https://developer.android.com/agi/frame-trace/renderpasses). Turning tracking off restores the discard path and excludes water and leaves from history. No simulation clock, water solver or plant motion depends on the setting.

Eight Halton offsets move the eye projection by less than half a render pixel. Mirrors and the simulation keep the nominal lens. A single compute pass reconstructs display pixels and stores depth and class at the input resolution. A 2×2 footprint must agree in class and have similar depth. The previous depth, class, color and projected position must also agree. Four previous display samples contribute according to subpixel position. Only matching classes contribute, and together they must carry more than half the interpolation weight. Fast motion or a lighting change reduces the blend. A local range and variance clamp limits how far the previous color can pull a moving shadow. Resizes, camera cuts, changes of lens, clock jumps, frozen time, submersion, resurfacing and resets reject history.

Each pixel starts with a blend of bilinear and smooth interpolation. The same four samples favor the smoother diagonal at a high-contrast edge. Rejected pixels keep this current-frame result. Eight coefficients depend on contrast and render scale. Run `node tools/train-reconstruction.mjs` to regenerate them from island material maps. The test holds out part of each map. It measures interpolation of texture channels, which cannot establish motion quality on rendered waves or leaves. This approach draws on [IM-LUT](https://openaccess.thecvf.com/content/ICCV2025/papers/Park_IM-LUT_Interpolation_Mixing_Look-Up_Tables_for_Image_Super-Resolution_ICCV_2025_paper.pdf), [Qualcomm's mobile temporal upscaler](https://github.com/SnapdragonGameStudios/snapdragon-gsr/blob/main/sgsr/v2/README.md) and [AMD's guidance on reactive surfaces](https://gpuopen.com/manuals/fidelityfx_sdk/techniques/super-resolution-temporal/). It uses the game's own WebGPU shaders and compressed radiance encoding.

History uses two RGBA8 display buffers and two R32Uint input buffers. At 809 × 1465 input and 1079 × 1953 output those buffers total 25.12 MiB, excluding depth/stencil, other targets and driver overhead. On GPUs with timestamps, `reconstruction` is a detail within `exposure`. The additional dispatch, stencil writes and bandwidth cost must be measured. Check swaying leaves, thin foam and newly exposed wet sand, especially during fast turns. Close coplanar surfaces of the same class can still pass the depth test. Motion on a changing surface can still shimmer.

## Verification

Run `node --test tests/motion-inputs.test.mjs tests/reconstruction.test.mjs tests/reconstruction-filter.test.mjs`. For numerical browser checks, serve the built game on loopback with an unused port. Set `PORT` and `CHROME`. Run `node tools/check-super-resolution.mjs` for live mode changes and `node tools/check-reconstruction.mjs` for the diagnostic URL. Use `PC=1` for the desktop launcher, `CLIP_PI=1` for a longer startup timeout and optionally `EXTRA='gpuFoliage=1&clusterLod=1&adaptiveWater=1'` to verify combined activation. These checks read only numeric results and produce no previews.

A separate handheld diagnostic (`/gpu/?verify&msaa=1&motionInputs=1`, `node tools/check-motion-inputs.mjs`) derives an unjittered motion field without reconstructing display color. The two RGBA16F buffers cost 16 bytes per render pixel combined. Red and green store previous UV minus current UV. Blue stores current view depth. Alpha holds the class, negative on rejection, zero for unknown and −4 on water coverage. Normal play and the fused reconstruction never allocate these diagnostic fields.

Compare the same resolution, effects and mirror settings during the cold and warmed-up walks on both target devices. Compare against the full-quality reference separately. A software browser verifies execution and rejection conditions only.
