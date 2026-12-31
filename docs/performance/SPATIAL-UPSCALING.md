# Handheld spatial reconstruction experiment

The normal 4× MSAA and exposure reconstruction path remains the reference, on mobile and PC. This optional handheld-only comparison runs from `?msaa=1&upscale=spatial` (or `&` if a query already exists). AA and reconstruction are independent switches. Choose a fixed 67%, Balanced effect tier and Adaptive reflections in the existing display menu for initial comparison. The URL does not write saved settings. At native resolution the spatial filter is bypassed. `?upscale=spatial` takes precedence over the older camera-history diagnostic; it never adds history. PC retains its existing path.

## Why spatial first

- [Three r187 TAAU](https://github.com/mrdoob/three.js/blob/r187/examples/jsm/tsl/display/TAAUNode.js) reconstructs jittered beauty, depth and velocity buffers with history. Cove uses a custom WebGPU renderer, not Three's TSL post graph. The final composite presently has color but not reliable per-fragment motion vectors and depth for all surfaces.
- [pmndrs/upscaler engine contract](https://github.com/pmndrs/upscaler/blob/main/docs/engine-contract.md) supports raw WebGPU and requires stable jitter-free motion vectors, depth and reactive handling. Those are missing for Cove's displaced ocean, optical/refraction detail, foam, dynamic vegetation, skinned traveler and transparent particles. The existing camera-only history diagnostic samples opaque depth, so it is not a general temporal reconstruction solution.
- [Qualcomm Snapdragon GSR 2](https://github.com/SnapdragonGameStudios/snapdragon-gsr/blob/main/sgsr/v2/README.md) targets Adreno but likewise needs velocity, jitter and depth/history. Porting this before generating valid guides risks shoreline trails and silhouette ghosts. The next temporal experiment must supply trustworthy motion vectors in the opaque pass and water coverage/depth, then conservatively reject water and transparent/reactive pixels until their correct motion is available.
- [Qualcomm Snapdragon GSR 1](https://github.com/SnapdragonGameStudios/snapdragon-gsr/blob/d926f074bcb9d714e179f1ce0fcb9ee2eeb5074e/sgsr/v1/README.md) is a spatial edge-directed Lanczos-like reconstruction with a cheap flat-area path. The BSD-licensed shader adaptation in `src/spatial-upscale.js` uses four green-channel gathers for 12 taps and the bilinear base sample. It shares Cove's existing presentation and tone-mapping pass rather than allocating a new full-size target. The gain is restrained for our compressed-radiance encoding, including highlights. This is a spatial reconstruction/sharpening experiment, **not** a proven replacement for multisample or temporal anti-aliasing: subpixel leaves can still flicker. It cannot recover missing geometry.

## Test and decision

Compare the same scene, hour, camera, 1× sample count, settings and render scale with and without the spatial flag. Also compare a higher-scale reference; reductions in render pixels are not upscaler speed improvements. Inspect moving leaves against a bright sky, brush, shimmer, shoreline foam, water-edge motion and a fast camera turn at the native output resolution. Native default shader compilation must remain unchanged. Use real Galaxy S26 Ultra device GPU pass times, sustained frame-time P95 and battery/thermal behavior for performance decisions; software render verifies correctness only.

```sh
VIEW_WIDTH=1079 VIEW_HEIGHT=1953 MSAA=1 SCALE=67 EFFECTS=balanced REFLECTIONS=adaptive \
  CAPTURE=1 UPSCALE=spatial SCENES=cove,shallows,brush,lookback node tools/mobile-loop.mjs captures/spatial-67
# Repeat without UPSCALE, then original 4× / 75%; same physical resolution and effect options.
```

Use `COMPARE_UPSCALE=1 node tools/compare-mobile-loop.mjs BASELINE_DIR CANDIDATE_DIR` for an intentional reconstruction or render-scale trial. Other settings, output dimensions, camera inputs, and sample counts must match unless `COMPARE_MSAA=1` is explicitly selected too. Each measured frame must use stable internal and effect dimensions; note that smaller internal resolutions also reduce the mirror, lighting, and sometimes caustic targets.

## Presentation eye arithmetic

The shared native, spatial and temporal finish pass reads the same single nearest-filtered exposure texel across the display. Move its decode, exponential gain and constant night desaturation term to the existing four-vertex indexed quad; pass both factors with [flat interpolation](https://www.w3.org/TR/WGSL/#interpolation) rather than recomputing them for every fragment. This follows [Android GPU shader guidance](https://developer.android.com/agi/frame-trace/shader-performance) for fragment-invariant work. The scene, halos, tone curve, dithering and both sharpening controls still use their existing formulas and textures. At a 1079×1953 output this changes 2,107,287 exposure sample/exp2/constant smoothstep evaluations to at most six vertex evaluations per frame. These are shader invocation counts, not texture-cache misses, throughput or timings.

With a loopback build running, `node tools/check-presentation-exposure.mjs` compares the original fragment math against the vertex path byte-for-byte across native, low-resolution spatial and temporal inputs, multiple eye levels, sharpening strengths, halos and reactive flags. Run both normal island presentation checks and physical-device exposure pass A–B timings before claiming savings; a 1×1 sampler may already hit a cache.
