# Finding hidden work in the WebGPU island

The coast walk groups the main island draw, its visibility work and depth resolve under **scenery**. **Sea** includes a full-screen background, water and effects. **Lighting** includes contact, atmosphere and shafts. A large time in one of these groups needs a more specific experiment before changing quality.

## Fixed views

These diagnostic runs used the built WebGPU island at `e6cb5c2` in Chromium with SwiftShader, first person, GI off, adaptive reflections, 4× MSAA and a 288 × 522 touch viewport. The table measures coverage in individual frames. It cannot predict device frame times.

| View | Water coverage | Ground with zero soil weight | Shadow comparisons eligible to skip | Scenery writes per pixel, baseline → ground last |
| --- | ---: | ---: | ---: | ---: |
| Trail | 3.0% | 1.2% | 1.7% | 1.93 → 1.55 |
| Beach | 17.0% | 32.9% | 5.1% | 1.45 → 1.31 |
| Boulder | 1.2% | 25.3% | 2.1% | 1.60 → 1.54 |
| Shallows | 78.0% | 61.7% | 33.3% | 1.06 → 1.06 |
| Look back | 30.8% | 32.3% | 17.9% | 1.44 → 1.39 |
| Turn | 30.7% | 30.4% | 18.2% | 1.43 → 1.38 |
| Brush | 0.1% | 0.0% | 0.0% | 2.35 → 1.86 |

To replay these poses, stop automatic updates at readiness on `/gpu/?verify&hour=9.7` and pass the rows in order to `anua.frame(x, z, yaw, pitch, seconds, 9.7)`. Wait for `anua.renderer.settle()` after each call. Angles are radians.

```js
[
  [-0.45, 19.35, -0.027, -0.146, 2],
  [-0.52, 2.38, -0.53, -0.27, 3.2],
  [5.82, 1.75, 1.25, -0.23, 4],
  [-1.06, -5.03, 0, -0.48, 5],
  [-1.06, -5.6, Math.PI + 0.24, 0.13, 6],
  [-1.04, -5.53, Math.PI + 0.40, 0.13, 6.0582],
  [-0.7, 20.66, 3.04, -0.46, 7],
]
```

The instrumentation ran only in separate offline builds. The two coverage columns use different targets and can overlap. Water coverage used the composite before exposure, with a white water shader and black background and overlay writes disabled. Ground coverage used the resolved scenery target, marking terrain where `soil == 0` while retaining original alpha. The lighting count marked each of 30 ray steps where both beam and thickness were zero, or the shadow blend weight was zero. Each eligible step has two comparison reads.

To measure layers, accumulate 8/255 in red at each passing scenery sample with additive color blending. Preserve depth tests, depth writes, source alpha and alpha-to-coverage. Read the resolved target after the frame, average the red bytes and divide by eight. This approximates writes, including the sky, with saturation near 32 layers. Failed depth tests, discarded fragments, helper pixels and actual tile memory traffic remain unmeasured.

## What to try on hardware

1. **Reduce work behind the water.** Draw opaque water into the existing composite first. Let a far-plane background pass fill only the remaining pixels. Keep refraction inputs, the land rejection and transparent draw order unchanged. Check the distant horizon, rolling wave edges and submerged camera.
2. **Avoid forest-floor reads on sand.** Where the soil blend is exactly zero, bypass eight litter, plant, humus and normal reads. Compute all UV derivatives before branching and use explicit gradients within the branch. Watch for extra register pressure and divergence around material transitions.
3. **Specialize the camera shader.** A pipeline constant can remove the reflection clip from solid materials. Preserve actual cutouts on leaves. Check first-turn pipeline compilation and measure whether earlier depth rejection occurs on each GPU.
4. **Use the lighting channels that carry data.** The second light target uses one eight-bit contact-shadow value. Two R8 history targets instead of two RGBA8 targets save six logical bytes per light-field pixel. Validate device format support and actual bandwidth separately. Skip shadow lookups only at zero contribution, using explicit mip zero for comparisons in divergent control flow. Dense brush offers little leverage for this skip.
5. **Measure geometry separately.** Test occlusion and distance-based simplification on dense plant batches, keeping nearby silhouettes, interaction and shadow casters intact. The caustic ray grid has its own resolution. Test tighter conservative receiver bounds including reflected and submerged views before changing its density.

The first four ideas together produced identical final RGB values and the same draw and triangle counts in 12 paired small-screen views and three larger portrait views. The extended set includes dawn, night, the spring, the horizon and a submerged camera. This finite image check gives no evidence of a speedup or temporal stability. Profile each change independently and together on real hardware.

Drawing rocks first or moving the ground to the end of the main opaque group reduced some covered writes. Both variants changed occasional pixels at surface intersections. Depth ties, leaf boundaries and motion need review before adopting either order. No experimental rendering path is enabled by the measurement update.

## Implementation and follow-up measurements

The subsequent renderer update retains the full water grid, world, textures, camera, moving shadows, sample counts and resolution settings. It implements the first four experiments above, plus the following changes.

- The WebGPU compiler specializes the mirror flag. Startup prepares the single-sample mirror with the flag on and the multisampled eye with it off. Contact visibility uses WGSL `countOneBits`. WebGL keeps its portable bit count.
- The caustic map only needs levels 0 through 4. The highest sample is 3.82, with trilinear filtering. Reflections need levels 0 through 5, covering both the ocean footprint and rough sand. WebGPU allocates and generates those levels only. Revisit these bounds when changing any consumer, including the water comparison shaders.
- The light projector builds typed position, slope and index buffers directly in [ray-grid.js](../../src/ray-grid.js). Its 640 × 800 cells retain the original two oriented triangles each. It saves 10,268,820 bytes of position-independent normal and UV arrays at construction. Those attributes were unused by this shader. The 6 × 16 cell blocks keep related wave calculations close in index order. This order is specific to additive light projection. The normal scenery order stays intact.

The original comparison of plane and blocked orders with 1.6 m tiles reduced modeled vertex evaluations from 1,088,000 to 673,194 with a 32-entry FIFO. Batches of 128 triangles reduced modeled evaluations by 12.5%. A 128-entry FIFO regressed by 5.8%.

Chromium with SwiftShader compared the same 12 small views on WebGPU and WebGL 2 against `9d0195a`, plus three larger WebGPU views against the earlier reference. Final RGB, draw counts and triangle counts matched in all 27 pairs. Across the 12 small WebGPU frames, the render pass count fell from 497 to 389. Downsampling accounted for the entire difference, from 216 passes to 108. These frames all refreshed the mirror. The removed mip levels cover few pixels. The benefit to test is reduced pass setup and synchronization. Both versions created 100 WebGPU render pipelines by the first measured view and zero additional pipelines during the sequence.

Reordering additive caustic draws can change intermediate rounding. Comparing level zero before filtering found nine values that differed by one 8-bit step across the 12 WebGPU scenes. One was in the look back view and eight in the dive. None affected displayed RGB in these tests.

For device validation, repeat the same coast walk at the same output and internal sizes. Compare caustics, scenery, lighting and sea timings separately. Check the first turn, leaf cutouts, moving reflections, wave edges and the submerged view. Compare both average and P95 time after sustained play.

## Mobile projector and foam shading

The 0.8 m square visibility tiles split six-column strips across tile boundaries. Grouping rays in strips six cells wide and one metre long keeps more shared vertices together. Every triangle still contributes all three corners to the bounds. Refraction margins, slope sampling and map resolution stay unchanged. Narrower strips can increase CPU visibility checks, so compare both CPU and GPU timings on device.

Run `node tools/ray-grid-study.mjs` for the 512 × 640 grid or pass `320` or `640` as the column count. With the entire 512-column grid visible, a 32-entry FIFO model falls from 466,336 to 423,169 vertex evaluations (9.3%). Across the tested FIFO and batch sizes the reduction ranges from 2.3% to 11.5%. These models cannot predict phone frame time.

Foam sheets compute derivatives across the whole pixel group, then skip bubble sampling and lighting wherever the existing opacity or depth test rules out coverage. Bubble relief can only reduce film opacity. The falling crest also defers shadow filtering until after the cutout.

Against `07bd41f`, four noon views in Chromium WebGPU on SwiftShader matched every displayed RGB pixel at 85% scale (734 × 1328, Balanced, adaptive reflections, 4× MSAA). Three frames turning toward the sea and one looking down into the shallows submitted 2,750 to 4,380 fewer projector triangles per frame. Software timings varied by view. Physical phone performance remains unmeasured.

## From ocean forcing to draining foam

This audit follows one wave through the shared engine at `937dc05`. Time each stage separately. A faster inlet calculation can reduce a simulation spike even when the frame is limited by the water shader.

| Stage | What carries the signal | Decision |
| --- | --- | --- |
| Ocean | The measured atlas, island travel times and scheduled sets supply the boundary. | Keep phase, exposure and the single-set replacement. An FFT can supply open-water detail but cannot determine how much backwash is left around a ledge. |
| Inlet | The porous solver derives momentum from admitted depth. The spring and rock basin also read the incoming rate and crest. | Specialize the Wasm loop for height alone on porous inlets. Keep the full kernel for all other callers. |
| Bed | Only surveyed, permeable cells above the water table drain. | Index those cells on survey and window shifts. Preserve the accumulation order and 64-bit limits. The two full-sized buffers cost 12 bytes per cell. |
| Break | A difference in surface elevation drives a travelling lip. Opposing sheets at equal height can still push a column upward. | Where no lip formed, use the actual transferred depth to bound bubble lift. Centre four parcels on the momentum-balanced contact. Existing budgets, water volume, momentum and spray spacing stay in force. |
| Surface | The same foam can be bright in a deep fold and in a very thin web. | Limit spent web relief using the local air fraction times effective water depth. Keep separate height for the leading edge. Retain full-resolution bubble walls, mips and geometry. |
| Lighting | Opaque and transmitted pixels use a depth-aware 3 × 3 filter. The sun projector also feeds underwater shafts. | Skip nine contact reads beyond the encoded 16 m reach plus quantization and filter support. Skip bed lighting only at full optical replacement. Skip projection at low light angles only above the underwater transition. |
| Spray | A shore survey fixes the wave coefficients until a local basin takes over. | Reuse coefficients on both sides of the time difference outside the basin. Defer level sampling until a burst survives spacing and budget tests. |

### Measurements and limits

- With Node 24, the measured swell atlas and a full-resolution island without rock meshes, the 1,148-cell sand inlet took about 121 µs with the full sampler and 95 µs with height alone. A 981-cell moving inlet near (−42, 17) took 106 and 63 µs respectively. These are medians of 17 alternating batches of 380 calls after three warmups. The embedded Wasm module adds 4,034 bytes. Compare every height against the full sampler through a manual set and after moving the window.
- The fixed beach visited 3,043 of 6,144 cells for drainage. A western window visited 1,394 of 3,600. Tests compare every depth and the accumulated loss against the original calculation at both simulation rates.
- Two sheets 5 cm deep moving at ±0.55 m/s with a 7 mm rise produced about 18.5 mm of conservative pile-up. A height-difference test alone missed this case. Check both grid sizes, unequal flows, solid barriers, insufficient head and a travelling lip that already owns the break.
- Before the change in foam relief, the lighting shortcuts matched four WebGPU frames at 85% scale, pixel for pixel. Separate SwiftShader runs were noisy. Alternating the two lighting branches in the same browser at 434 × 785 gave roughly equal median sea-pass times looking out and a lower median looking down. Three warm samples per case are insufficient for a device speed claim. Check sustained ocean and beach P95 on hardware before changing defaults.

### Rolling foam visibility

At the `backwash` pose, replay the warm-up and 72 samples from [water-clip](../../tools/water-clip.mjs) with the scenery, registered rocks and vegetation from [shore-profile](../../tools/shore-profile.mjs). At each step call `front.cull()` to count all instances, then pass the current lens volume to count the visible subset. The 0.5 m margin includes stretched links and the bead fringe. The complete list remains available to the paused camera.

| View | Instances before | After | Fewer triangles per frame, mean |
| --- | ---: | ---: | ---: |
| 16:9 landscape | 55,362 | 50,496 | 2,298 |
| 9:16 portrait | 55,362 | 48,535 | 3,224 |

The two solvers produced identical signed relief bytes in this replay. Uploading only the band spanning the previous and current occupied rows reduced the requested relief data from 597,504 to 110,080 bytes across the sequence. A simplified fixture without registered island geometry overestimated the culling benefit at 40.6%. Measure the cost of packing, the vertex texture read and actual frame intervals on hardware before drawing conclusions about FPS.

### Comparisons that influenced the decisions

- [Swash surf](https://github.com/Zicore/swash/blob/339d120f44c268ef43c3d9b30b94b7cc63fcadc8/src/sim/surf.wgsl#L541-L563) samples both sides of a bore and accounts for the kinetic head of thin backwash. Anua can use the conservative transfer it already computes. [Swash foam](https://github.com/Zicore/swash/blob/339d120f44c268ef43c3d9b30b94b7cc63fcadc8/src/shaders/foam.wgsl#L146-L177) separates density, thickness and slope. A useful next comparison is variance-aware filtering of distant webs at grazing angles.
- [Crest](https://github.com/wave-harmonic/crest/blob/03cad6837584918bfcc9c8cb54b8888b987178cc/crest/Assets/Crest/Crest/Shaders/Resources/UpdateFoam.compute#L45-L115) transports and decays existing foam and uses compression to feed more. Its separate shallow-depth source could whiten still stream banks here. Require a rise, opposed wet flow and a positive transfer for the new bubbles.
- [GPU Gems](https://developer.nvidia.com/gpugems/gpugems/part-i-natural-effects/chapter-1-effective-water-simulation-physical-models) separates geometric motion from fine surface detail. [Mikkelsen's surface gradients](https://mmikk.github.io/papers3d/mm_sfgrad_bump.pdf) explain how changing film thickness affects shading on a deformed surface. Keep the transport in world coordinates and the bubble relief in the material. Screen-space offsets risk bending foreground silhouettes again.

## References

- [Khronos specialization constants](https://docs.vulkan.org/samples/latest/samples/performance/specialization_constants/README.html), [WGSL pipeline constants](https://www.w3.org/TR/WGSL/#override-decls) and [WebGPU constants](https://www.w3.org/TR/webgpu/#dom-gpuprogrammablestage-constants) cover compile-time specialization.
- [Vertex cache optimization](https://meshoptimizer.org/#vertex-cache-optimization) explains why reuse is hardware dependent.
- [Android GPU Inspector on render passes and binning](https://developer.android.com/agi/frame-trace/renderpasses) and [Mesa's Adreno architecture notes](https://docs.mesa3d.org/drivers/freedreno.html) explain what to measure on a tile-based device. Browser access to hardware counters depends on the driver and device.
- [Early depth testing experiments](https://therealmjp.github.io/posts/to-earlyz-or-not-to-earlyz/) show why discard, depth writes and driver behavior matter. The results are architecture dependent.
- [WGSL texture comparison at mip zero](https://www.w3.org/TR/WGSL/#texturesamplecomparelevel) and [explicit gradients](https://www.w3.org/TR/WGSL/#texturesamplegrad) describe the sampling rules.
- [Khronos MSAA guidance](https://docs.vulkan.org/samples/latest/samples/performance/msaa/README.html) and [Chrome's transient attachment guidance](https://developer.chrome.com/blog/new-in-webgpu-146) explain the bandwidth cost of storing multisampled targets. The current renderer already discards transient color samples after resolve. The contact and refraction paths still need depth.
- [AMD's temporal reconstruction requirements](https://gpuopen.com/manuals/fidelityfx_sdk/techniques/super-resolution-temporal/) include jitter, depth and motion vectors. A future prototype needs animated foliage, moving foam, refracted edges and disocclusions in its comparison set.

## Contact shadows in the sea pass

The background resolve and the refracted seabed both use a depth-weighted 3 × 3 filter. Nearby pixels previously requested nine RGBA lighting samples and nine single-channel contact samples per lookup. Four overlapping [WGSL gathers](https://www.w3.org/TR/WGSL/#texturegather) now supply the nine contact values. This reduces texture operations from 18 to 13 per nearby lookup. The depth weights, contact cutoff, clamped borders and nine RGBA samples stay the same. Distant pixels still skip the contact texture.

On SwiftShader, four fixed frames covering foliage, a turn and shallow water matched the original PNGs byte for byte using [Dawn for Node](https://dawn.googlesource.com/dawn/+/refs/heads/main/src/dawn/node/README.md) with Vulkan, 384 × 216, Balanced, Adaptive and the separate sea textures. This exercised the existing JS scene and shaders offscreen. It excludes Android presentation and gives no estimate of APK speed.

Compare sea GPU time and frame P95 on the [same cold and sustained walks](PLATFORMS.md). Gathers fetch overlapping texels and keep more values live. Check [Adreno texture bandwidth and cache misses](https://developer.android.com/android-performance-analyzer/analyze/texture-mem-bw) if time rises or stays flat. A lower instruction count alone cannot establish bandwidth or frame savings.

### Particle bank hydraulic coefficients

In FoamBank.advance, all parcels in a solved cell now share cached double-precision drag and mobility for the current step. The cache is allocated only when the first live parcel is advanced; solver-only water does not allocate it. A new stamp invalidates coefficients on each step (including relocation, reset, or a changed dt), and zero grip shares the exact free-drag value. A flying parcel no longer computes the obsolete index before integrating its position. No particle capacity, coupling, solver, terrain, foam coverage or shader is changed.

A 30 Hz, eight-second cove impact replay with all particles enabled compared three alternating runs of the original and the cache prototype. Bank-stage means were 7.931 / 7.493 / 7.829 ms versus 7.539 / 7.398 / 7.475 ms (3.6% less on average); whole main-thread water means were 31.674 / 31.799 / 33.366 versus 32.055 / 30.376 / 30.971 ms. All six produced the identical SHA-256 digest and identical contact/drop counts. A further replay of the final lazy-allocation implementation produced the same digest (stage 8.211 ms in a noisier run). These are cloud CPU replay observations, not Android frame-rate improvement; the cache is inactive with particle simulation off. The focused regression samples multiple depths, exposed peaks and time steps, including stamp wraparound.

## Direct ocean geometry construction

The water plane reuses the grid's normal slots for bed elevation and central
slope. On a fresh load, the generic flat-grid constructor previously built
number arrays, converted them, calculated every vertex normal, and immediately
overwrote the normals. Construct the final typed attributes directly instead.
Keep the original double-precision trim, float32 survey coordinates, outer
zero slopes, corner labels, exact index order and all shore-detail topology.
The full island retains 718,815 vertices and 1,198,406 triangles before culling;
this does not reduce the resident mesh or sustained frame workload. Five alternating
Node 24.22.3 construction pairs (including the bed survey, no other benchmarks
running) reduced the full mesh time by 37–56% (median paired 43%) and the compact
mesh by 37–65% (median paired 50%). These are cloud CPU construction timings,
not phone loading or frame times.

The regression test compares every position, bed and index byte with the original
procedure for both island sizes. No visual, physical or LOD change is intended.

### Hidden-water depth experiment (not shipped)

[Arm's early-Z guidance](https://developer.arm.com/community/arm-community-blogs/b/mobile-graphics-and-gaming-blog/posts/console-quality-game-rendering-on-mobile)
and [Android's depth-prepass case study](https://developer.android.com/stories/games/new-state-mobile)
motivate trying opaque depth before ocean shading. In a task-local native
WebGPU experiment, move the lit background copy before the ocean and write the
resolved opaque depth (with a conservative 0.000002 depth offset) in the same
draw; preserve the ocean's own depth reject. This avoids another draw but
prevents the original background copy from skipping already-painted sea pixels.

Five frozen 360 × 664 touch views with 4× MSAA on Chrome SwiftShader matched every
composite RGB pixel, including the rock and shallows. Five alternating GPU
timestamp pairs per view covered the entire composite pass, not just the
ocean material. Candidate/reference median ratios were 0.987 (beach), 1.138
(rock), 1.036 (shallows), 1.069 (inland trail), and 0.974 (look back); only 12
of 25 pairs improved. The trial does not establish Adreno behavior, and the
possible extra clipping of transparent effects needs broader validation.
Keep the original composite order; don't enable this variant by default.

## Spatial forest resident selection

The non-reflecting mature and secondary eastern tree batches span long,
interleaved generation rows. Group their existing expanded bounds in 36 m
cells inside 144 m regions. Keep original IDs, transforms, color data and
shadow predicates. The GPU still receives the same mask and prefix stream;
only the CPU rejection hierarchy changes. Leave reflecting and interactive
soft foliage on the original path.

In an offline Node 24.22.3 replay of the actual seeded forest generation,
14 qualifying batches contained 41,373 wood and leaf instances. On 28
fixed cove and mountain-route views, every mask word, prefix, visible count
and batch visibility matched the original for the eye and both sun passes,
including the all-visible initialization. Five alternating three-pass
mean times per pose along the route were 0.704 / 0.768 / 0.806 / 0.856 /
0.722 ms with generation-order culling and 0.294 / 0.311 / 0.293 / 0.312 /
0.390 ms with the spatial hierarchy. The cove/trail pair remained near zero
(0.013–0.020 ms versus 0.017–0.038 ms). Isolated hierarchy and bounds
construction measured 32.7 versus 40.1 ms in that replay. This is a CPU
visibility improvement inland, not a reduction in submitted triangles,
shore shader cost, or a measured Android FPS gain.

## Shared-gradient regression investigation

The former direct four-tap atlas shortcut removed work from the local
wave slope but produced an observable rectangular foam/water boundary.
Do not restore it: the shared sampler is the single authority across the
fixed basin, moving window, channel and analytic wave transitions.

In a fixed-input 281 × 523 four-sample touch WebGPU replay, two
shader-only probes retained the common height formula: an early-zero
channel margin branch and an explicit height-only specialization of the
existing waveSample body. Both matched every RGBA8 component of the
complete frozen sea composite in three cove, shallow and channel views
with the same submitted geometry. Three alternating pairs per probe in
the cove were all slower on SwiftShader; shallows and channel had some
faster pairs. The result does not establish device performance and does
not justify shipping either probe. Keep the exact seam fix and pursue
larger structural savings, not an independent optical region boundary.

### Staging the fragment slope calculation

The ocean fragment shader samples the same local model at +x, +z, −x
and −z, each 12.2 cm from the centre. The four weights belong to the
individual taps. A weight of exactly one already supplies the final
height. A single loop handles the remaining taps, including the complete
incident wave train and the original blend at every fractional weight.
There is no new region test or direct atlas shortcut. The vertex shader
keeps its forward and centred stencils.

A loop over the entire sampler moved address arithmetic into the loop.
It changed some clear-water, inlet and underwater colour bytes on
SwiftShader. The final version keeps the spring lookup with the local
sample and forms both the wave and island map coordinates at the original
points before the loop. Check each slope component as well as the complete
pre-exposure sea composite. [WGSL floating-point evaluation](https://www.w3.org/TR/WGSL/#floating-point-evaluation)
allows rounding differences between equivalent expressions.

A [frozen sea replay](PLATFORMS.md#frozen-sea-raster-comparison) against
v0.204 used Chromium SwiftShader at 809 × 1465, Balanced effects, Adaptive
reflections, 4× MSAA and particle simulation off. A separate coverage
probe counted the local stencil on 61% of visible ocean pixels at the foam
lip, 55% in clear shallows and 5% at runoff. With six alternating pairs per
view, median paired sea raster time fell 1.9% at the lip (11 of 12 pairs
faster across morning and noon), rose 0.6% in clear shallows (2 of 6
faster) and fell 0.9% at runoff (4 of 6 faster).

At a low camera during a second morning replay at 809 × 1465, the ocean
covered 1,037,801 pixels. All used the local stencil. All eight pairs were faster,
with a median reduction of 6.6%. In this batch clear shallows fell 3.4%
(6 of 8 faster) and the foam lip fell 6.9% (8 of 8 faster). The median
difference in 12 interleaved reference-only pairs was −0.35%. Across both
batches at 809 × 1465, 39 of 48 pairs were faster (median −3.5%).
Three close views at 450 × 814 were less consistent (14 of 24 faster,
median −2.3%).

All 35 complete sea composites matched in RGBA8. Both measured slope
components also matched across 29 probes, including moving foam, a foot
impact, the survey edge, eastern pools, inlet and dive. A phone driver
could unroll the loop or spill its four temporary coordinate vectors.
These software measurements cannot predict sustained device FPS.

### Fixed inlet wave coefficients

The v0.197 S26 water-detail report identified both the fixed pool and swash
sand as significant contributors to CPU time in the clear shallows. Keep
the finite-volume solver and its forcing unchanged: the
[Clawpack shallow-water reference](https://www.clawpack.org/riemann_book/html/Shallow_water.html)
describes the conservation-law model, and the
[Android profiling guidance](https://developer.android.com/games/optimize/optimization-tips)
recommends isolating expensive CPU functions before changing workload.

The fixed pool and sand inlet samplers now reuse eight invariant
double-precision coefficients of the existing wave formula. Dynamic wave
phase, wet depth, reflections, breaking, and manual waves are evaluated
exactly as before. Roaming, spring and worker survey paths retain the
original sampler. The cached formula handles both height-only and full
height/rise/swell output. It adds about 243 KiB of fixed inlet storage in
the full island (3,892 inlets). No smaller timestep, grid, precision or
altered simulation state.

On a controlled cloud CPU replay, 960 wave clocks over 2,786 fixed pool
inlets and 1,106 sand inlets (including a manual swell) matched every
output byte against the previous Wasm sampler. Across six paired timed
series, aggregate isolated sampling time fell 14.2% for the pool and
10.9% for the sand. The spring's mixed result was held. In three
alternating six-second, particle-off integrated runs at clear shallows,
foam lip, and clear shallows with impacts, matching packed water/foam
state hashes were retained. Combined basin mean ms/frame changed
7.639→7.249, 7.952→8.608, 7.437→6.087; complete CPU P95 ms changed
34.69→28.64, 36.58→33.21, 31.36→24.72. The whole-run mean is noisy;
these results support the isolated work savings, not a physical S26 FPS
claim. No change to the render shader or visual detail.

## Sea impact selection and visible index reuse

[Android's shader profiling guide](https://developer.android.com/agi/frame-trace/shader-performance)
recommends measuring repeated computation and branch cost. The sea used to
check seven impact ages per fragment. The clock and effect switches are
uniform across both sea meshes. Select contributing slots once per view in
original order, matching the shader's f32 clock subtraction. A ring lasts
0.34 s, a plankton flash 0.78 s and suspended fines at most 2.52 s.
The first packed cloud's spare w component carries the loop count. Only
the sea draw sees this list. The caustics, wakes and drifting plumes keep
their original slots and timestamps.

For a [frozen comparison](PLATFORMS.md#frozen-sea-raster-comparison), use
the new build as the candidate. Its unused event slots have expired
timestamps so an older fixed-length reference shader can read them safely.
For a change to the selection rules, also compare against the original
seven unpacked events and plumes at **each** ocean uniform offset. Check
daytime rings, glow after sunset, particle toggles, slot wrap and retreat.
A shared packed list alone could hide an incorrectly dropped event.

The visible tile planner can keep the middle of a growing or merged run
at its previous destination. It gathers the uncovered ends only when they
fit the original span budget. On a 28-view camera replay with six moving
samples per view, WebGPU readback matched all 325,883,508 source indices
across Balanced and Full. Compared with v0.203, copied indices fell 12.4%
and 17.2% respectively. Workgroups fell 6.1% and 9.8%. Three of the 336
frames copied more indices as the preferred offset changed. CPU planning
cost rose about 0.003–0.004 ms per frame in the isolated median. Neither
the draw order nor the number of dispatches changed.

In an alternating Chromium SwiftShader replay at 809 × 1465, Balanced,
Adaptive and 4× MSAA, median paired sea raster time fell 4.4% with zero
or two active impacts (22 of 24 pairs faster). With all seven slots active
it rose 0.6% (6 of 18 pairs faster). These are isolated software measurements.
Use the same water-detail route on hardware for frame pacing and thermal
behavior. The 17-frame foot-contact sequence matched the v0.203 sea
composite byte for byte across both effects profiles, including night glow,
slot reuse and particle toggles.

At runoff, a synthetic inactive-slot comparison differed by one level in
one RGBA8 channel. Repeating the original shader on identical input also
varied by one level across up to three channels on two adjacent pixels.
With the actual inactive game slots, the original and candidate matched
on both repeated draws. Keep the zero-difference gate and repeat the
reference against itself if this recurs. The origin of this variation is
unresolved.

## Sea bubble shading and refined shore visibility

The film takes two staggered samples along a drifting current or two
along the transported paths. Only the transition between them uses all
four. Keep the drift reset, transported phase and final beach weight
independent. The same procedural rim and centre function now runs in a
loop over those samples. The translated WGSL has one call site for
`swashBead` instead of four. The number of bubble evaluations at each
pixel is unchanged. A driver can still unroll the loop.

Following [Android shader analysis](https://developer.android.com/agi/frame-trace/shader-performance)
(February 2026), measure the whole sea pass and check the actual coverage
of each branch. In a [frozen replay](PLATFORMS.md#frozen-sea-raster-comparison)
against v0.205 at 809 × 1465, Balanced, Adaptive, 4× MSAA and particle
simulation off, the trapped-air branch evaluated beads on 30.2% of visible
water pixels in close swash. No visible pixels used it in clear shallows.
That view also timed faster, so the timing differences cannot be attributed
to fewer bubble samples.

With eight alternating pairs per view, median paired sea raster time
fell 5.5% at the foam lip (14 of 16 faster across morning and noon),
2.6% in close swash, 5.0% in clear shallows and 3.5% at runoff. Across
all 40 pairs the median reduction was 4.1%, with 33 faster. Twenty
interleaved reference-only pairs had a median difference of +1.4%.
These are isolated Chromium SwiftShader timings. Device performance and
sustained frame pacing remain unmeasured.

The shader-only comparison matched all 30 pre-exposure RGBA8 composites
across the five timed views and 25 other frames. Both computed bubble
components also matched bit for bit in a separate 262,144-input probe
of the translated shader functions. Keep the drifting, transported and
mixed profiles in `tools/swash-front-check.mjs` independent of the camera.

[Android render pass guidance](https://developer.android.com/agi/frame-trace/renderpasses)
(February 2026) separates vertex binning from fragment shading. The
refined shore mesh keeps all its shared edge subdivisions and changes
only the first index and count of one contiguous draw. Trim whole tiles
from either end outside the frustum, keeping extra displacement margin.
Keep interior gaps, wire labels and depth order. The outer mesh stitches
fans across tiles and retains its entire draw. Camera turns require no
new index data.

A geometry replay using full-density shore patches, seven poses, six
camera headings, two aspect ratios and both wire settings retained
2,909,472 of 3,520,608 submitted patch triangles. Distinct vertex indices
per frame fell 17.8% in aggregate. These counts exclude the base ocean.
The replay checked the swept bounds of every omitted triangle.

## Rigid stone visibility at the waterline

A rotated scan's world box can reach inside the view when the entire
rock misses it. After the normal box test, check rigid stones against
the four eye side planes in object space. Keep the rock unless a single
plane excludes every vertex by at least 5 mm in world space. Do not
combine rejections from different planes. Shadows, reflections, rock
contacts and the order of surviving instances keep their existing paths.

Following [Android frame profiling guidance](https://developer.android.com/agi/frame-trace/renderpasses),
separate geometry saved from time saved. At the start of the water-detail
views, a portrait replay at 315 × 570, Balanced, Adaptive and 4× MSAA
removed 37,994 scenery triangles at the foam lip, 41,246 at runoff,
8,930 in the cove and 10,478 at the eastern pools. Resolved RGBA8 and
all four depth samples matched v0.206 across those four views, clear
shallows, dive and two morning turns. The median paired scenery time
fell 2.1% across 20 Chromium SwiftShader pairs, with only 11 faster.
Ten interleaved baseline pairs had a median change of +0.9%.

Across 156 seeded portrait and landscape views, stone triangles fell
from 9,943,840 to 8,774,862. A separate projection check covered every
vertex of all 616 additional omissions. In isolated Node 24 selection
replays the extra median CPU cost was about 0.085 ms at the lip and
0.065 ms at runoff. These measurements establish fewer submitted
triangles. The net frame-time effect on hardware remains open.

### Sea shader experiments held at v0.206

In frozen sea replays, changing the placement of implicit foam texture
reads or moving height sample positions into a loop changed some RGBA8
values. Preparing positions and map coordinates first restored byte
parity for the tested vertex variant. Preserve both position and output
checks when changing [floating-point evaluation](https://www.w3.org/TR/WGSL/#floating-point-evaluation).

At 809 × 1465, Balanced, Adaptive and 4× MSAA in the 16-texture path,
the local slope calculation ran on 100% of visible ocean pixels in
close swash and 70.6% at the foam lip. Detailed bubble shading ran
on 47.7% and 31.5% respectively, and on none in clear shallows.
Across these three views the prepared vertex loop was faster in only
5 of 18 pairs. Median paired time changed by +2.4% versus +2.5% in
nine interleaved reference-only pairs. Keep the existing shaders.

### Reusing the centre blend for local water slopes

Against `38d4fdd`, keep all four height reads at their original coordinates.
In sand and roaming water, test the centre against the end of the blend
plus 0.125 m. The offsets are 0.122 m along one axis at a time. The
steepest lateral taper is 0.585 m per metre and roaming windows cannot
overlap the fixed basins. Inside that margin every tap has unit local
weight and zero channel weight. Elsewhere evaluate the original weights
individually, including through the spring and the western rocks.

Frozen WebGPU draws on Chromium SwiftShader used the 16-texture path,
809 × 1465 at 75%, 4× MSAA, Balanced, Adaptive, GI and particles off.
The mirror was 356 × 645, lighting 470 × 850 and caustics 640 × 800.
Count eligible pixels in the visible ocean only. Each avoids four
channel and basin weight evaluations. The counts exclude overdraw.

| View | Eligible / visible | Median sea time change | Identical shader control |
| --- | ---: | ---: | ---: |
| Close swash | 974,840 / 1,037,801 | −3.0% | +0.1% |
| Noon foam lip | 536,840 / 764,783 | −0.2% | −0.8% |
| Morning foam lip | 545,898 / 789,930 | −3.3% | −0.6% |
| Clear shallows | 0 / 1,185,185 | −2.9% | −0.4% |
| Rock runoff | 927 / 691,792 | −1.2% | −1.7% |

The complete sea pass was faster in 25 of 34 alternating pairs.
The median paired change was −2.3% versus −1.1% for 34 interleaved
control pairs. At four other wave phases, one candidate rotated among
two reference draws. Compared with their geometric mean, the candidate
was faster in 19 of 24 triplets (median −2.1%). Close swash changed by
−3.4%, morning foam by −3.1%, noon foam by −0.7% and clear water by
−2.1%. Both noon results are within control variation. Clear water
never qualified, so avoid attributing its timing to the shortcut.

The smaller 465 × 840 probe ending at the slope
was faster in 23 of 30 pairs, with a median change of −2.4% versus
−0.1% for the controls. A version that also rejected distant basins
and reorganized texture addresses did better in this probe, but worse
in the complete draw. Keep the smaller change.

Both slope components and 3,145,728 tap weights matched bit for bit
across 786,432 test positions, including 894,780 fractional weights.
A separate attempt to specialize the texture read changed slope bits
at 65,665 positions and was discarded. Use the
[frozen sea comparison](PLATFORMS.md#frozen-sea-raster-comparison)
for repeatable full draws. [Android shader guidance](https://developer.android.com/agi/frame-trace/shader-performance)
explains why different compiler choices for branching and loop unrolling
can affect register use. The counts describe work removed in the shader.
Device frame times remain unmeasured for this change.

### Tile uploads and island frame gaps

The visibility planner still chooses the same runs. For upload, split each
copy into at most 1,024 indices and pack its length minus one into the
five high bits of each of the two offsets. The remaining 27 bits per
offset address up to 134,217,728 indices per mesh. A 128 KiB staging
table holds the changed runs across a submission. The
[dynamic storage offsets](https://www.w3.org/TR/webgpu/#dom-gpubindingcommandsmixin-setbindgroup)
follow the device alignment. Submit the table with one
[queue write](https://www.w3.org/TR/webgpu/#dom-gpuqueue-writebuffer)
before its command buffer. A table that cannot fit uses its own buffer.

In an isolated Chromium WebGPU replay against `d1ff86d`, use the first
80 measured frames of Brush, Fast turns, Jungle sprint, Sunset, Big wave
and Beach at a fixed 30 Hz, portrait aspect and every other mirror update.
Replay the selected scenery runs once per view. Alternate the two paths,
discard one warmup pair and count only span writes over five pairs per
stop. Calls fell from 47,960 to 5,935 and bytes from 30,341,496 to
27,167,440 including alignment. Padding increased bytes at Fast turns
and Jungle sprint. CPU encoding was faster in 18 of 30 pairs. A separate
sparse readback checked 35,561,682 indices against the original ranges
using deterministic source values. Full-frame and hardware gains remain
unmeasured.

The local island report pairs completed GPU samples with frame intervals
at the 60 FPS budget. Water detail keeps its 30 FPS grouping. Both show
callback misses at both budgets. Gaps measure time outside the union of
timestamped passes between the earliest start and latest finish. Check
the local trace for gaps by following pass. Those gaps can include
unmeasured work and scheduling delays. They cannot identify a stall's
cause or establish when the display presented a frame.

### Brush and fast turns at the edge of the camera

Keep the original bed tiles for range fades, reflections and moving
shadows. Inside a tile crossing a camera plane, bound consecutive groups
of up to 512 blade triangles or 128 rigid root and chip triangles. Include
all three corners, maximum flutter and a rounding margin. When an active
hinge can affect a tile, retain the whole parent through spring recovery.
This changes neither source indices nor the order of surviving triangles.

A shadow gather can overwrite the compacted camera indices every frame.
For flexible grass, blades and stalks, use the immutable source directly
when there are at most 12 shadow ranges with at least 4,096 triangles
per additional draw. The camera can then reuse its previous output.
Count each source draw in the pass totals. More fragmented shadow lists
keep the original gather.

Against `08b2e0b`, replay the island route with a first-person portrait
camera at 60 simulation ticks per second, Balanced ranges and a mirror
refresh every third tick. After two seconds of settling, count eight
seconds per stop. These means cover the affected scenery batches only.

| Stop | Camera triangles before → after | Gathered indices across passes before → after | Extra draws per frame |
| --- | ---: | ---: | ---: |
| Brush | 462,101 → 420,909 | 222,700 → 203,969 | 17.9 |
| Fast turns | 111,009 → 105,172 | 205,890 → 150,709 | 3.4 |

The extra tests cost about 0.13 ms in warmed Brush selection on the Pi.
Fast turns selection was close to even. Brush P95 gathered indices
rose from 436,140 to 443,799. Fast turns P95 fell from 1,052,406 to
791,577. Check those tradeoffs on the target GPU before inferring a
change in pacing.

A second replay used 16:9, Full ranges, 30 ticks per second and a mirror
refresh every other tick. Across both replays of Brush, Fast turns,
Sunset and Beach, all 33,601,257 additional triangle omissions had a
common excluding plane for all three corners including wind. No omission
contained an active hinge. Shadow and mirror selections matched. A
separate WebGPU readback checked 38,030,175 indices using deterministic
source values and sampled ranges from Brush and Fast turns.

### Foliage draw order and shared surface uniforms

In the handheld Balanced and Economy main view with 4× MSAA, draw
soft understory after other opaque scenery at the same render order.
Keep material and mesh order within each group. A fixed group avoids
distance-based order changes during turns. Transparent draws, Full
effects, desktop, single-sample, mirror and shadow passes retain their
original order.

Use the additive coverage method above with a second channel for
alpha-to-coverage materials. Keep the original shader alpha in both
runs. Compare with `e7a87fe` on Chromium SwiftShader at 809 × 1465,
Balanced, 4× MSAA, noon and simulation time 3 s.

| Eye x, z, yaw, pitch | All passing scenery writes | Alpha-to-coverage writes |
| --- | ---: | ---: |
| −0.70, 20.66, 0, −0.30 | −4.67% | −11.85% |
| 5.82, 1.75, 2.8, −0.23 | −0.46% | −1.57% |

Passing writes include partially covered edges. They cannot measure
early rejection, shader invocations or bandwidth. Without instrumentation
all four depth samples matched at every pixel. At equal depth the last
surface can change. Two resolved scenery pixels differed in Brush and
five in the turn, with maximum differences of 13/255 RGB and 61/255
alpha across the two views. Moving palm fronds too increased the turn
differences to 25 pixels. Putting blades ahead of terrain regressed one
turn timing in a separate 315 × 570 sweep. Keep both groups in place.

The CPU comparison isolates uniform reuse at 315 × 570. Replay
the original sorted draw lists from those two views through material and parameter preparation. Use the compiled
shader catalogue and live uniforms, with geometry and device calls
stubbed out. Compare the full block at each draw's dynamic offset.
Camera and shadow draws have independent lifetimes, including inside
one command submission. Skinned draws retain individual blocks.

| Draw list | Uniform bytes before → after | Bind-group calls before → after |
| --- | ---: | ---: |
| Brush camera | 90,880 → 23,296 | 90 → 42 |
| Brush moving shadows | 7,936 → 2,560 | 31 → 14 |
| Turn camera | 103,424 → 18,432 | 102 → 35 |
| Turn moving shadows | 9,728 → 3,072 | 38 → 16 |

The camera and shadow replays matched all 261 uniform blocks. Each
draw still checks textures for uploads. Skip a bind only if the active
pipeline, group and dynamic offset match in the same pass. These
measurements isolate preparation and coverage. Check sustained frame
pacing and leaf intersections separately on hardware.

### Current-view vegetation occlusion

On handheld Balanced and Economy, test in-range instanced plants
against the ground and up to four large stone interiors before compacting
the main view. Index the same nonuniform survey knots as the renderer.
The entire near plane has to start above one patch, and a cross section
of rays to the entire wind-expanded box must pass below it. Keep the
outermost vertices of each possible distant fan in the test. Use closed
rock scans only, with an asset test checking both LODs for welded edges,
interior and clearance. Skip active contacts. Reset the blockers on every
camera prepare, including flight and turns. The mixed terrain diagnostic
retains its own selection path.

A fully contained tile group can submit one contiguous span. A complete
group of in-range compound leaves can keep its original mask in one
operation. Descend through groups that cross a frustum or range edge.
The spatial index for large inland batches also covers soft plants.

Compare with `d1412b9` in a Node replay of Island test 1. Use the full
scene, portrait aspect 1079/1953 and 30 simulation steps per second.
Alternate the order of the two visibility calls at each pose after two
settling seconds. Count only the matched instanced foliage in the eye
pass. The timing covers the entire main camera visibility selection.

| Section | Mean foliage triangles before → after | Median selection ms before → after | P95 ms before → after |
| --- | ---: | ---: | ---: |
| Brush | 217,400 → 216,495 | 5.07 → 4.90 | 5.83 → 5.61 |
| Fast turns | 144,325 → 140,290 | 3.80 → 3.28 | 4.79 → 4.29 |
| Jungle sprint | 149,403 → 140,357 | 3.84 → 3.86 | 4.25 → 4.36 |
| Climb | 54,727 → 54,059 | 3.53 → 2.75 | 3.85 → 3.49 |

Across 2,160 measured poses, 62,940 fewer instance submissions included
repeated appearances of the same plants. The compared mirror and moving
shadow masks, non-foliage masks and tile spans matched. Jungle sprint
had less geometry with a small CPU cost in this run. Dive had no
instanced foliage savings and selection P95 rose from 2.76 to 3.02 ms.

In the handheld 4× MSAA path, draw distant canopy cards after foreground
plants. Let actual per-sample depth cover the background through wind
and alpha-tested edges. No density threshold or previous-frame mask is
used. In an isolated SwiftShader order comparison at 315 × 570, passing
scenery writes fell 0.35% and 0.49% at two Brush positions, 0.08% in
Jungle sprint and stayed level in two turns. All five resolved colors
and all depth samples matched. Delaying every compound crown also
changed three pixels in one turn, so keep those crowns in place.
These measurements describe CPU selection and submitted work. Measure
frame pacing separately on hardware.

For the integrated comparison, toggle the occlusion decision and restore
the previous canopy order in an offline build. Compare at 809 × 1465
with Balanced effects, a 356 × 645 reflection target, 470 × 850 lighting
and a 640 × 800 caustic target. Use high-omission poses from the route
and a return to the first pose. On SwiftShader the resolved RGBA bytes
and four depth samples per pixel matched in all five comparisons.
The selected Brush, turn, inland and climb frames omitted 3,220, 29,168,
23,625 and 1,846 triangles respectively. The return repeated the Brush
result. The final defensive checks for disabled depth testing and custom
frustum methods have separate unit coverage.

### Distant crown selection

The offshore and inland crown batches cover 9,015 resident tiles in
generation order. Group them spatially once, keep the expanded corners
at double precision and test surviving cells against the current view.
Only planes crossing a cell can reject its children. Test each reflected
child against the waterline. At the inland distance transition keep the
original far-corner test relative to the player's anchor. A fresh bit per
tile restores the original index runs, including across word boundaries.
The bounds, tile IDs, start offsets and bits use about 0.48 MiB of typed
array data. No visibility result carries across views.

Compare with `f08775f` on Island test 1 at 30 simulation steps per second,
1079/1953 aspect and a mirror refresh every other step. In a paired Node
replay, switch only the crown selector on the same scene. Alternate which
runs first for both mirror and main passes and reverse that order on the
second measured lap. Discard a warmup lap and the two settling seconds
per stop. Sum CPU visibility preparation for camera, mirror and scheduled
shadow passes per step. Across 4,320 measured steps P95 fell from 9.60
to 8.08 ms. Brush went from 10.42 to 8.79 ms and Fast turns from 8.02
to 7.83 ms. The smaller turn result varied with scene setup in separate
replays. These times exclude the GPU and the rest of the frame.

A separate nine-stop comparison included settling, loading and camera
cuts. Every selected span, instance mask and GPU copy plan matched. An
extra shortcut for repeated GPU copy plans had mixed timings and stayed
out of the renderer.

### Terrain selection during turns

Fast turns often refresh the reflection on consecutive frames. Group
the home survey, outer patches and headlands into spatial cells once.
Keep the two outer patch resolutions in separate cells and advance the
distance thresholds even when the reflected lens turns away. Survey
regions with independent detail choices retain their original selector.
The packed data for 14,782 tiles uses about 0.79 MiB of typed arrays.
Each pass still selects its own tiles in the original draw order.

Compare with `b9ebc70` using the paired Node replay above. Use the Island
test clock, the adaptive mirror motion and age tests, and a 45 ms shore
step threshold. Omit receiver probes and water solves. Across 4,320
measured steps at 30 Hz, P95 CPU time preparing visibility for the main
view, mirror and scheduled shadows fell from 7.70 to 5.90 ms. Fast turns
went from 8.72 to 6.72 ms and Brush from 8.16 to 6.38 ms. Use the same
nearest-rank percentile as the game. A 60 Hz replay of Fast turns, Brush
and Jungle sprint measured 960 steps per stop. Their respective P95s
went from 7.85 to 6.37 ms, 7.45 to 5.95 ms and 5.74 to 5.30 ms.

In a separate nine-stop replay, refresh every Fast turns step and every
other step elsewhere. Include startup, settling and cuts. Both scenes
produced identical instance masks, 2,530,909 draw spans and 64,999 GPU
copy plans. These CPU replays exclude rendering and presentation.

### Plant ranges and moving shadow selection

In the eye, reflection and sun views, evaluate the farthest corner of a
box against each plane directly. Preserve Three r187's dot product order
and keep boxes touching a plane. Test the squared distance from the
anchor to the closest point on the wind bounds before applying contact
motion. Keep the shadow sweep, mirror cutoff and all fade radii. A custom
box filter must still be able to split a fully visible group.

Compare two copies of the island with the same cameras, light and active
plant contacts, using `254d1b5` as the control. Vary which scene runs
first by step and reverse the order for the second measured lap. Use the
portrait aspect, adaptive mirror schedule and settling periods above.
At 60 simulation steps per second, measure 960 steps per stop after a
warmup lap. Sum the CPU visibility preparation times across scheduled
passes before taking P95. Moving shadow time is included in the total.

| Stop | Visibility P95 ms before → after | Moving shadow selection P95 ms before → after |
| --- | ---: | ---: |
| Fast turns | 6.75 → 5.00 | 2.08 → 1.57 |
| Brush | 6.45 → 5.06 | 1.93 → 1.51 |
| Jungle sprint | 5.33 → 4.33 | 1.30 → 1.05 |

Across these three stops, visibility P95 fell from 6.44 to 5.01 ms.
Including warmup, settling and startup, the two scenes matched on
instance masks, 5,903,093 draw spans and 176,002 copy plans. A separate
16:9 replay with Full ranges at 30 Hz matched all nine stops, including
3,133,800 spans. The replays omit water solves, receiver probes, GPU
execution and presentation.
