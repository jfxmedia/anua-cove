# Temporal reconstruction on WebGPU

In **Cove settings → Graphics → Super resolution**, choose how the scene reaches the display. The UI and canvas keep their output size. All four island entries share this WebGPU implementation. It runs locally without an external model or frame generation.

| Mode | Input per axis | What changes |
| --- | --- | --- |
| Native | 100% | Reference with 4× MSAA where supported |
| Native AA | 100% | Temporal anti-aliasing at full size |
| Automatic | 50–85% | Starts at 75% on handhelds and 85% on desktop. Targets 30 and 60 FPS respectively |
| Ultra Quality, Quality, Balanced, Performance | 85%, 75%, 67%, 50% | Single-sample input and temporal reconstruction at display size |
| Custom | Manual or phone Auto | Regular rendering at the selected scale |

Automatic measures sustained frame intervals. It can use a 60% step between Balanced and Performance when a moderate slowdown makes 67% too costly. At 60%, the scene contains about 44% more pixels than at 50%. Severe pressure can skip the intermediate step. This adapts the [input resolution at fixed output size](https://developer.nvidia.com/blog/new-features-to-dlss-coming-to-nvidia-rtx-unreal-engine-4-branch/). It does not use NVIDIA software.

Unless you saved a separate **Effects** setting, Automatic also adjusts effects first, starting at Balanced on phones and Full on desktop. This can preserve more scene detail when secondary targets are expensive. When GPU timestamps are available it uses them to avoid reducing quality during a CPU stall. It can reverse an ineffective reduction. Actual frame rates depend on the device and scene. Native AA, Automatic and the four fixed temporal modes enable **Track water and foliage** by default. Toggle it in place to compare the two motion policies. With **Show performance** enabled, close settings and check for **Temporal reconstruction**.

Select **Quality** and leave sharpness at zero to compare the four **Reconstruction** profiles without changing the input size.

| Profile | Sampling cycle | What to look for |
| --- | --- | --- |
| Advanced | 8–32 frames | Edges of moving leaves, newly exposed sand and small reflections during a slow turn |
| Neural spatial | 8–32 frames | Trained current-frame filter with Advanced history. Look at foam openings, glints and palm tips in motion |
| Linear light | 8–32 frames | Experimental radiance filtering and blending. Compare bright glints for flicker and trails |
| Classic | 8 frames | Conservative filtering that rejects mixed coverage and uses the shared motion encoding |

When Automatic is active, open **Tools → Renderer details** for the last four seconds of foreground frame intervals, mean, P95 and scale or effects changes. The sample includes settling after changes. Optional GPU times are sparse. Reconstruction already contributes to the GPU total. The B walk still locks the starting scale, so use normal movement for testing transitions. Recovery estimates keep display reconstruction time fixed while projecting the cost of more scene pixels. Changes to effects alone retain compatible history. Changing the input grid clears history and replaces depth and class buffers while keeping the two display textures at an unchanged output size.

Automatic requires three completed GPU samples for a measured median. One immediately following incomplete window may keep a reliable low-GPU estimate at unchanged scene/effect settings if delivered cadence has not worsened by more than 20% and no completed sparse query contradicts the low cost. It uses the more expensive available estimate, preserves rather than increments the recovery streak, and cannot authorize a scale increase by itself. An additional incomplete window, foreground pause, resize, or abrupt workload change falls back to ordinary cadence; never reuse an old scale's query. [WebGPU timestamps](https://www.w3.org/TR/webgpu/#timestamp-query) can be unavailable or discontinuous, and [dynamic-resolution hysteresis](https://dev.epicgames.com/documentation/en-us/unreal-engine/dynamic-resolution-in-unreal-engine) keeps unnecessary size changes from disturbing temporal sampling. Deterministic governor tests cover these cases without measuring device FPS.

At reduced temporal scales, sand, terrain, bark and rock pigment use up to half a mip more detail. A milder correction applies to slow, tracked leaf interiors. Cutout coverage, terrain relief, mirrors, shadows and the native reference keep their original footprints. Check for sparkle on oblique surfaces. See [AMD FSR 3.1.6 on mip bias and reactive surfaces](https://gpuopen.com/manuals/fsr_sdk/techniques/super-resolution-upscaler/).

**Sharpness** starts at zero. The temporal path skips four extra samples for mixed silhouettes, reactive pixels and partial leaves. A positive value adds contrast-limited sharpening in the final display pass, outside the stored history. Higher values can emphasize sparkle or noise. The design draws on [AMD CAS 1.2](https://gpuopen.com/manuals/fidelityfx_sdk/techniques/contrast-adaptive-sharpening/).

Each browser remembers the mode, reconstruction profile, sharpness and tracking preference. A saved mode must agree with the saved render resolution. Choose **Custom** to reveal **Scene scale** and the phone shortcuts **Smooth** and **Max Auto**. These use regular rendering. Custom keeps the current input percentage when leaving Automatic. Changing the reconstruction profile, tracking policy, scale or sampling layout discards previous samples. Old manual percentages alone never opt into temporal rendering.

## Neural spatial

Select **Quality → Reconstruction → Neural spatial** and leave **Track water and foliage** on. Switch between Neural spatial and Advanced without changing scale. Each switch starts a fresh history. Automatic and the other three upscaling presets also support it. Native AA uses Advanced when Neural spatial is selected. Native and Custom suspend reconstruction and keep the saved choice.

Each display pixel reuses the four current scene samples. A shared four-unit neural network scores each tap using local brightness, contrast, direction, subpixel position, render scale and surface tags. A bounded multiplier adjusts each positive interpolation weight. The normalized weights apply to all three channels together, so the filter can recover a narrow strand without creating a brighter peak than the source. It cannot recover missing geometry or simulate more foam. Advanced still determines when to blend a previous frame.

The design draws on [edge-aware mobile supersampling](https://github.com/Mob-FGSR/mob-ss). All 52 coefficients ship in the local shader. Only the selected upscaling profile compiles this version. It adds arithmetic to the existing compute pass, without any new texture fetches, history buffers or requests. The estimator clamps its scale feature to the training range of 50–75% at higher settings. Check cost on each target phone and laptop before drawing performance conclusions.

Each tap has just one surface class. The shader selects its learned material coefficient, or zero for an unclassified material, before adding it to each hidden unit. The dedicated neural pipeline always uses Advanced history. Native AA and the other profiles retain their existing choices. Compare colors and metadata with `node tools/check-tiled-resolution.mjs` and check the kernel against CPU references with `node tools/check-spatial-kernel.mjs`.

## Shared samples trial

On either the beach or PC entry, append `?resolveTiles=1`, choose **Balanced** under Super resolution and check for **Shared samples** under Reconstruction. Remove the query to return to the ordinary shader. The trial is per visit. It preserves the selected preset, tracking, sharpening, water and effect sizes. Native and Custom do not run the temporal pass.

Each 8×8 workgroup loads its overlapping input footprint once, including a border. It shares full-precision color, surface code and depth in 2,400 bytes of workgroup memory. Every lane reaches the barrier, including lanes beyond the edge of the output. The history tests and output formats are unchanged. This is similar to [AMD's shared tiles for image filtering](https://gpuopen.com/manuals/fidelityfx_sdk/techniques/blur/). Synchronization, occupancy and texture caches can offset fewer fetch instructions. Compare the same B walk with and without the query at a fixed preset on each target device. Check the local benchmark's `renderPath.resolveTiles` and reconstruction GPU time separately from full frame time.

With the loopback build running, `node tools/check-tiled-resolution.mjs` compares both GPU outputs and metadata across modes, sizes and jitter phases. Its phone-sized source loads are analytical estimates. Use `RESOLVE_TILES=1` with the normal super-resolution or WebGPU browser check to run the tiled shader on the island.

## Matched trials

Explicit sampling studies hide the new controls and leave tracking and user sharpening off for that visit. Compare these links with each other at the same render scale, effects and reflections. Compare Native separately.

| Query | Result below native resolution |
| --- | --- |
| `?upscale=control&msaa=1` | Existing single-frame reconstruction at one sample |
| `?upscale=reconstruct&msaa=1` | Jittered temporal reconstruction with a fitted spatial filter for rejected pixels |

Both links start at 75% if the browser has no saved render resolution. A saved percentage or a supported Auto choice takes priority. The links leave storage alone. The gear menu continues to save manual changes. At 100% both trials use the same single-sample control without reconstruction buffers. Check the current resolution and mode in the menu. A normal visit restores the saved sampling policy. The older camera-only history and spatial diagnostics run separately.

## What moves

A stencil on the scene depth target classifies the visible surface. Ground and static rock use camera motion. The hull and thrown stone use their own previous transforms. Characters, the mooring line and unknown materials use only the current frame.

The temporal pass maps current jittered clip coordinates directly into the previous unjittered view. Combining each transform before uploading it keeps large world positions out of the single-precision shader, especially on the summit. The transformed W is a depth ratio. Multiplying by current view depth restores metres for the rejection tests. Only depth/class lookups add the previous jitter; display history stays unjittered.

Small eased optical zoom steps can retain history through the previous nominal lens. A focal-scale change of more than 8% in a frame, changes of FOV, aspect, near/far or lens shift, and explicit view/setting cuts still start cold. During valid zoom the current display ray uses the selected texel's depth rather than adding an unscaled display offset after projection. Newly revealed edges outside the previous eye reject history. Water and leaf drift already use the previous eye, so that displacement is added once without another focal-scale multiplication. Following [FSR's discontinuous-camera guidance](https://gpuopen.com/manuals/fidelityfx_sdk/techniques/super-resolution-upscaler/), reset on real cuts rather than on every frame of the player's eased optical zoom.

The focused loopback checks are `RESOLVE_ZOOM=1 node tools/check-tiled-resolution.mjs` for zoom-in/out feedback, edge rejection and tracked motion, `RESOLVE_ZOOM_BASELINE=1 node tools/check-tiled-resolution.mjs` for exact ordinary-frame parity with the previous coordinate arithmetic, and `RESOLVE_ZOOM=1 node tools/check-super-resolution.mjs` for the real zoom and profile switch on the island.

With **Track water and foliage** enabled, both shaders estimate where a surface was in the previous frame. They encode the difference from camera-only motion in existing alpha channels. No extra draw or full-screen velocity target is required.

- Palm fronds and broad leaves evaluate the same bend at the previous wind time. Flexible grass and understory use the previous flutter with the same blade seed. Active contact hinges and oversized movements reject history. Leaf codes stay above the contact-light threshold, with four eight-direction speed bands and six additional directions for slow motion near 0.065 input pixels per frame.
- Advanced, Neural spatial and Linear light require majority leaf coverage above 54% for a mixed footprint. They fade trust as coverage falls or a bend accelerates, clamp changes tightly and isolate partial edges from solid leaves. Mixed water and leaf samples stay current. A frond over a climber, wildlife, the hull, a thrown stone, drifting creek litter, blended water droplets/particles or another leaf with invalid motion also stays current. A stencil marker (16) distinguishes untracked moving silhouettes and blended scenery from ordinary background without changing the low four class bits used by the spatial filter. Translucent scenery can replace stencil without writing depth, so it cannot count as a stationary neighbor.
- Water uses the moving surface depth, the simulated local current and an estimate of vertical displacement. Encoded offsets have finer steps near zero. The sea pass stores its existing depth attachment and uses a stencil to reject spray and other overlays. In Advanced, Neural spatial and Linear light, shallow clear windows dominated by the bed use the visible ground or rock depth with camera motion. This class stays separate from both dry ground and the moving surface. Glints, reflection-dominated water, suspended sand, foamy fronts and spray rely on the latest image. A material point is only an approximation to the movement of reflected or refracted light.
- Advanced, Neural spatial and Linear light can follow stable, exposed beach foam separately from open water. Codes 227–251 carry shallow slip and vertical movement, with at most a quarter input pixel of vector quantization error. Old film can retreat as a new front arrives. Never assign its drift to a fresh roller, a pinned pocket or a waterfall overlay. [Muscalus et al. (2025)](https://www2.whoi.edu/staff/elgar/wp-content/uploads/sites/153/2025/07/160.pdf) found direction-dependent biases when tracking currents with foam. Reject uncertain motion and large color changes.
- The feature adds texture reads and a depth and stencil store on the sea pass. This matters on [Android tile-based GPUs](https://developer.android.com/agi/frame-trace/renderpasses). Turning tracking off restores the discard path and excludes water and leaves from history. No simulation clock, water solver or plant motion depends on the setting.

Halton offsets move the eye projection by less than half a render pixel. Advanced, Neural spatial and Linear light round eight times the squared output-to-input width ratio to a cycle of 8–32 frames. This length controls the sampling pattern. The renderer keeps just the last resolved frame and its depth and class data. Mirrors and the simulation keep the nominal lens. A single compute pass reconstructs display pixels and stores depth and class at the input resolution. A 2×2 footprint normally needs a single class and similar depths. Advanced, Neural spatial and Linear light allow a partially covered leaf when its center is on foliage, foliage accounts for more than 54% of the bilinear weight and its other taps are tracked leaves or ordinary background (codes 0 and 1). Only other partial leaf pixels contribute history there, with reduced influence. Depth disagreement in the prior footprint reduces confidence near newly visible surfaces. The previous depth, class, color and projected position must also agree. Four previous display samples contribute according to subpixel position. Only matching classes contribute, and together they must carry more than half the interpolation weight. Fast motion or a lighting change reduces the blend. A local range and variance clamp limits how far the previous color can pull a moving shadow. Resizes, camera cuts, changes of lens, clock jumps, frozen time, submersion, resurfacing and resets reject history.

The original profiles start with a blend of bilinear and smooth interpolation. The same four samples favor the smoother diagonal at a high-contrast edge. Rejected pixels keep this current-frame result. Eight coefficients depend on contrast and render scale. Run `node tools/train-reconstruction.mjs` to regenerate them from island material maps. The test holds out part of each map. It measures interpolation of texture channels, which cannot establish motion quality on rendered waves or leaves. This approach draws on [IM-LUT](https://openaccess.thecvf.com/content/ICCV2025/papers/Park_IM-LUT_Interpolation_Mixing_Look-Up_Tables_for_Image_Super-Resolution_ICCV_2025_paper.pdf), [Qualcomm's mobile temporal upscaler](https://github.com/SnapdragonGameStudios/snapdragon-gsr/blob/main/sgsr/v2/README.md) and [AMD's guidance on reactive surfaces](https://gpuopen.com/manuals/fidelityfx_sdk/techniques/super-resolution-temporal/). The WebGPU shaders store compressed radiance. Linear light decodes individual taps before filtering and blends temporal samples in radiance before re-encoding. The temporal variance clamp and color-change thresholds still use the bounded representation.

History uses two RGBA8 display buffers and two R32Uint input buffers. At 809 × 1465 input and 1079 × 1953 output those buffers total 25.12 MiB, excluding depth/stencil, other targets and driver overhead. On GPUs with timestamps, `reconstruction` is a detail within `exposure`. The additional dispatch, stencil writes and bandwidth cost must be measured. Check swaying leaves, thin foam and newly exposed wet sand, especially during fast turns. Close coplanar surfaces of the same class can still pass the depth test. Motion on a changing surface can still shimmer.

## Verification

Run `node --test tests/motion-inputs.test.mjs tests/reconstruction.test.mjs tests/reconstruction-filter.test.mjs`. For numerical browser checks, serve the built game on loopback with an unused port. Set `PORT` and `CHROME`. Run `node tools/check-temporal-classes.mjs` to check the resolve on controlled water, foam, bed, overlay and mixed footprints, including a moving silhouette beside a frond in Advanced and Neural spatial. Run `node tools/check-super-resolution.mjs` for live mode changes and `node tools/check-reconstruction.mjs` for the diagnostic URL. Use `PC=1` for the desktop launcher, `CLIP_PI=1` for a longer startup timeout and optionally `EXTRA='gpuFoliage=1&clusterLod=1&adaptiveWater=1'` to verify combined activation. These checks read only numeric results and produce no previews.

A separate handheld diagnostic (`/gpu/?verify&msaa=1&motionInputs=1`, `node tools/check-motion-inputs.mjs`) derives an unjittered motion field without reconstructing display color. The two RGBA16F buffers cost 16 bytes per render pixel combined. Red and green store previous UV minus current UV. Blue stores current view depth. Alpha holds the class, negative on rejection, zero for unknown and −4 on water coverage. Normal play and the fused reconstruction never allocate these diagnostic fields.

Compare the same resolution, effects and mirror settings during the cold and warmed-up walks on both target devices. Compare against the full-quality reference separately. A software browser verifies execution and rejection conditions only.

## Batch review

The game never learns from players. A new object goes through the same reconstruction as existing objects. Its pixels need valid motion and depth or a reason to discard history. For example, the opaque rock behind a waterfall can reuse history while spray in front of it may need the current frame. A model cannot fix motion that was never supplied. See [reactive surfaces](https://gpuopen.com/manuals/fidelityfx_sdk/techniques/super-resolution-temporal/) and [the DLSS integration guide](https://github.com/NVIDIA-RTX/Streamline/blob/main/docs/ProgrammingGuideDLSS.md) for the same distinction in other renderers.

**Feature sessions.** Ship the normal feature checks. Note a new kind of motion or a reproducible artifact in the PR. No training step, feature-specific checkpoint, shared log or new CI job is needed.

**Upscaling sessions.** Review a group of visual changes at a milestone, or sooner for a reproducible regression. From the synced repository root run `node tools/history-review.mjs`. To narrow the comparison, supply a baseline such as `origin/main` on a feature branch or a release tag. The read-only command compares the selected commit with the current tree, including uncommitted changes and new non-ignored files. It needs the baseline in the local Git history. It neither renders nor downloads anything.

| Report | Decision |
| --- | --- |
| Spatial fit inputs | The original eight coefficients depend on five material maps and the filter recipe. The neural kernel depends on spatial replay samples and its feature definitions. If the inputs actually changed, compare the incumbent and new fit on held-out regions before regenerating any shipped constants. |
| Replay and motion | Inspect changes to the resolve, row format and motion encoding. A change in meaning requires fresh compatible pairs. Trainer-only changes can often use the same data. |
| Scene coverage | Review new views and movement, including changes to materials that write motion. Add a held-out path for missing behavior. A new tree using existing wind may need no new samples. |

File names are hints. Inspect relevant diffs, including appearance or motion changes outside these paths. Once a batch is assessed, set `reviewed` in `tools/history-review.mjs` to the full source commit covered by the review. Keep the previous marker until gaps are covered or explicitly carried forward. The marker records review progress. Keep the training revision with the private checkpoint. Ordinary branches never advance it.

**Evaluate first.** Keep one stable set of unseen camera runs. Add a distinct validation path for a new challenge, with an independent path for fitting only if needed. On the same path replace old rows instead of concatenating duplicate frames. Keep each sequence on its original side of the split across batches. Reuse compatible older paths for regression coverage. Evaluate before spending time on a refit. Check the number of eligible samples and both errors per path and surface. A path with no eligible rows is a gap in the measurement. A lower overall error can conceal a regression on a short path. Keep the current solution when a candidate fails. Check real motion over successive frames driven by the candidate and measure on both target devices before shipping any learned history correction.

## Offline spatial training

Use a dedicated review session and a loopback build. Set `CHROME` and `PORT` as for verification. Use fresh private paths. Python needs NumPy. Add CuPy for CUDA, or omit `--cuda` for CPU fitting.

```sh
mkdir -p captures
export PC=1 HISTORY_DENSE=1 HISTORY_FRAMES=6
SPATIAL_RUN=train SPATIAL_OUT=captures/fit node tools/check-super-resolution.mjs
python3 tools/train-spatial.py --cuda --candidate captures/net.json --references captures/refs.json captures/fit-*.jsonl
```

The collector keeps each camera path together at 50%, 67% and 75%. It samples four input taps, their classes and subpixel position before rejection. The reference is a linear-light area average from the same high-resolution draw. Training retains every footprint containing exposed foam alongside a deterministic subsample. Only training paths enter the optimizer. Keep raw rows, checks, candidate files and paths private.

After reviewing the candidate, stage only the 13 × 4 numeric array at seven decimal places in the local `gpu/spatial-weights.js` for testing. Training never writes this file. Rebuild, then run the following checks against the same loopback build.

```sh
node tools/check-spatial-kernel.mjs captures/refs.json
node tools/check-tiled-resolution.mjs
SPATIAL_RUN=score SPATIAL_OUT=captures/held node tools/check-super-resolution.mjs
```

Score all pixels across nine held-out paths, including the initial cut and rejected history. The Advanced and neural histories evolve independently. The replay uses a spare diagnostic bit for footprints with exposed foam that lose the foam class at a boundary. Inspect both foam groups, water, foliage, per-path errors and frame-to-frame error changes. This checks a decimated reference proxy before display sharpening. A device walk must still assess motion, aliasing and frame cost. Only reviewed release coefficients belong in a shipping change.

## Offline history training

With the current build served on loopback, set `PORT` and `CHROME` as above. Run one job at a time through the local resource wrapper on the Pi. Use fresh paths inside the ignored captures directory.

```sh
mkdir -p captures
PC=1 HISTORY_DATA=captures/history.ndjson node tools/check-super-resolution.mjs
TOUCH=1 HISTORY_GRID=4 WATER_HISTORY_DATA=captures/waves.ndjson npm run check:webgpu
cat captures/history.ndjson captures/waves.ndjson > captures/combined.ndjson
node tools/train-history.mjs captures/combined.ndjson captures/candidate.json
node tools/train-history.mjs captures/combined.ndjson captures/candidate.json --evaluate
```

For a short follow-up, add `HISTORY_PATHS=palms,backwash` to the first collection command or `HISTORY_PATHS=east-current` to the second. Use a new output name. The collector keeps the scheduled times and resets history at each selected path. Earlier paths can still influence simulation state, so compare candidates on identical rows and repeat the complete sequence before promotion.

The evaluator accepts validation-only rows, so a new holdout can test an existing compatible checkpoint without collecting training paths again. The console includes `heldOut` results per camera from the same bounded sample as the total. Checkpoints omit camera names and retain aggregate statistics and the replay signature. Save the source commit, settings and counts next to private data outside disposable worktrees. The review command points to the local archive when present. Use a new batch directory under `anua-cove/captures/history` in the user state directory. Other machines need their own local data. Only share the code and review marker through Git.

Replay revision 6 distinguishes continuous optical zoom from a cut and maps the current output ray through the prior lens. The fitted spatial classes and water/foliage encoding are unchanged.

Replay revision 5 extends the untracked marker to blended scenery and moving creek litter, so dry leaf outlines cannot reuse a falling drop, bubble or drifting leaf as a stationary background. The fitted spatial classes, water/foam codebook and shader arithmetic are unchanged.

Replay revision 4 also corrects the moving-water encoder to round to the nearest decoded displacement on each axis. It preserves the byte ranges, reactive threshold, bed and foam codes, and decoder. The corrected input vectors change the offline compatibility signature.

Replay revision 3 keeps foam class 8 from revision 2 and excludes moving silhouettes from mixed-leaf history. The trained spatial weights and their input classes are unchanged. Keep the previous pilot for regression studies with its original code. The new rows require a compatible checkpoint. Include retreat, a new lip, waterfall spray and moving leaf edges in the next coverage review.

New rows carry a signature of both offline shaders and their jitter schedules. The two grid sizes can mix. Different signatures cannot mix or be evaluated against each other. Legacy rows and checkpoints still work together in isolation with a warning. Keep unversioned data separate. Only assign a signature retrospectively when the exact replay code and schedule have been verified. The signature cannot detect scene changes or changes to the meaning of inputs upstream. Bump the row revision in `historySignature()` if those semantics change. Keep the build and collection code from the same revision.

Only the offline tool installs the second resolve and reads numerical training rows. It uses the verification page with particle effects enabled, debug overlays off and fixed camera paths. Normal play has no training buffer, collection, model download or training request.

Following [Arm's paired-sample method](https://github.com/arm/neural-graphics-model-gym/blob/main/docs/nss/nss_data_capture_guide.md), the tool derives a jittered half-scale input and a supersampled reference from the same unjittered scene draw. It samples depth, motion and color together and encodes motion in input pixel units. It averages light over 2×2 samples per target pixel by default. Set `HISTORY_GRID=4` for 4×4 samples and `HISTORY_FRAMES=32` to exercise a full cycle per path. The small verification viewport is for a pipeline pilot. Filtering the same high-resolution raster cannot reproduce every low-resolution material choice.

The first run trains on shoreline, understory and shallows and holds out exposed palms, backwash and the waterfall. The second run adds two deeper-water tracks to each split so shallow sand cannot dominate the moving-water measurement. Check sample counts for each group before interpreting scores. Each sequence starts with empty history. A row includes the filtered current color, clipped past color, target, baseline weight, color change, motion distance, contrast, scale, material class and history coverage. The target is excluded from the network inputs. The trainer fits a bounded correction to the history weight with eight hidden units and exports a local JSON checkpoint. Rejected history remains off.

Compare per-channel mean absolute and squared errors against Advanced by surface group. These metrics cover eligible samples before output rounding and use the baseline's previous frames. They cannot establish stability over a full sequence driven by the model, visual quality or device performance. A checkpoint stays offline pending those tests.

### Compact fit

To fit a second model to the same data, run `node tools/train-history.mjs captures/combined.ndjson captures/compact.json --compact`. The original 97-parameter fit remains the default. Both models predict a bounded change in history weight. The compact fit packs four hidden units into one vector and uses clamped activations, with 49 parameters total. It minimizes a smooth absolute color error plus a quadratic penalty. It uses the color difference remaining after clipping in place of the constant training scale.

The compact model keeps the normal weight for drifting foam, which lacks training coverage. On static terrain it fades in only the learned correction as jitter-compensated motion rises from 1/32 to 1/4 input pixel. This keeps ordinary accumulation available when the camera stops. The same fade applies during fitting, CPU evaluation and WebGPU inference.

## Test a private checkpoint

Run the following against the same loopback build. Give each score file a fresh name. With `HISTORY_MODEL`, the verifier runs a numerical comparison in place of the menu checks. Set `PC=1` to use the PC entry. Use one output at a time when filtering by `HISTORY_PATHS`.

```sh
HISTORY_MODEL=captures/candidate.json HISTORY_FRAMES=8 \
  HISTORY_DATA=captures/land-scores.ndjson WATER_HISTORY_DATA=captures/water-scores.ndjson \
  node tools/check-super-resolution.mjs
```

The verifier checks packed WebGPU inference against the CPU predictor. It then draws each held-out view once per frame. Advanced and the candidate each read their own previous RGBA8 output and depth history. A separate pass scores both stored images against the same supersampled reference, including pixels that cannot use history. Each camera starts with a cut. The first reuse decision must agree. Later decisions may diverge as the stored colors change. Check `decisionsChanged`, `reused` (Advanced), `neuralReused` and actual RGB changes by material. Both runs must agree on material, motion and partial leaf flags.

Compare `mae` and `mse` with `temporalMae`, the mean absolute change in signed error at each screen pixel between adjacent frames. This excludes cuts. Camera movement affects the measure, so use matching paths and also check for trails in motion. It cannot establish perceived sharpness or stability by itself.

For interactive testing, use a trusted local checkout with the candidate under ignored `captures/` or outside the project. Run `node tools/serve-neural.mjs captures/candidate.json`. Open `http://127.0.0.1:5175/?neural=1` or `/pc/?neural=1` on that server. Choose a temporal mode and **Advanced · Local neural trial**. Omit the query to compare with ordinary Advanced. Classic and Linear Light keep their usual math. The dev server includes the compiled coefficients in its JavaScript, so keep it private and stop it after use. The production build never loads the trial plugin. The experiment has no extra gameplay passes, readbacks or training requests.

For a matched comparison set `HISTORY_MODEL=captures/compact.json` and `HISTORY_COMPARE=captures/candidate.json`. They run alongside Advanced on the same scene draw with independent histories. Each output record contains the primary `report` and the optional `control` compared against the same Advanced reference. The CLI reports the primary scores. For each additional scale use fresh output paths.

| `HISTORY_SCALE` | Input / output per axis | Reference samples per pixel |
| --- | --- | --- |
| 50 (default) | 1/2 | 2×2 or 4×4 |
| 67 | 2/3 | 2×2 |
| 75 | 3/4 | 3×3 |

Only 50 generates training rows. Leave `HISTORY_GRID` unset at the two evaluation-only scales. Each uses an integer sampling stride and the Advanced jitter period for that ratio. Compare models within a run because the reference sizes differ. The 2/3 replay approximates Balanced. It cannot reproduce the actual device's rounding, derivatives or mip selection.

The review through #310 added a warmed, fixed-height retreat (`stone-foam`) and a separate stationary view followed by a slow turn (`pool-pan`). The retreat informed the motion fade, so treat it as a regression case. To check scarce class 8 samples, use `PC=1 HISTORY_DENSE=1 HISTORY_SCALE=67 HISTORY_PATHS=stone-foam` with a model and only the land output. Inspect foam pixels and reuse separately. A waterfall view can also contain mostly foliage and static bed. Keep waterfall spray reactive. Gaps remain for foam training, moving birds, thin leaf edges, longer motion sequences and sustained hardware timings. Any public model needs a separate review.

The review through #383 adds the upper creek `rapids` and a later interval at the same stone (`stone-late`) to spatial validation after the existing seven paths. Keep both stone intervals out of training. The first can have no eligible film at noon. The PC check now follows the same retreat from 3.20 to 4.95 seconds. Use `PC=1 HISTORY_DENSE=1 HISTORY_FRAMES=6 SPATIAL_RUN=score SPATIAL_OUT=captures/late HISTORY_PATHS=stone-late node tools/check-super-resolution.mjs` to inspect the later film separately.

The new palm atlas has an opaque right edge. The four-tap filter test now holds out the bottom fifth of that map and checks each validation region for detail. Keep the current weights. A refit reduced aggregate interpolation error slightly but raised it on palm, bubble and sand samples. Continue to check bird silhouettes, thin foliage, spray, foam and long turns on physical devices.
