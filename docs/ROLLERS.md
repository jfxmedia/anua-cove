# Small rollers on the sheltered beach

[Play on High](https://anua-cove.jesf777.workers.dev/?quality=high&view=first&start=rollers&hour=9.5) · [Scrub the capture and compare levels](rollers/compare.html) · [Three-minute measurements](rollers/readings.json)

![The first wave from the public High link](rollers/live.png)

Stand still for two sets. Look along the crest as it turns toward the boulder, then down at the sand. A narrower white edge runs inland. A thin patch of water retreats down the slope and meets the next crest. The [normal entrance](https://anua-cove.jesf777.workers.dev/) and [PC launcher](https://anua-cove.jesf777.workers.dev/pc/) start at eye level facing the western break at 08:30.

## What I used from real shores

This is a sheltered tropical cove with a gently sloping beach. An exposed Hawaiian surf break would give very different conditions. I used offshore observations for the slower motion and coastal research for what happens as a wave reaches the sand.

| Source | Observation and application |
|---|---|
| [PacIOOS Mōkapu Point](https://www.pacioos.hawaii.edu/waves/buoy-mokapu/) · [NOAA 51202 spectra](https://www.ndbc.noaa.gov/data/realtime2/51202.data_spec) | The windward buoy is about 4.5 km offshore. The median period of the strongest spectral bin was 9.09 s across 1,083 usable records. |
| [PacIOOS Kalaeloa Barbers Point](https://www.pacioos.hawaii.edu/waves/buoy-kalaeloa/) · [NOAA 51212 spectra](https://www.ndbc.noaa.gov/data/realtime2/51212.data_spec) | The leeward buoy is about 2.75 km offshore. The median dominant period was 13.33 s across 346 usable records. Longer-period energy and weaker short waves can coexist. |
| [Ferrario et al., Nature Communications](https://doi.org/10.1038/ncomms4794) | The review found an average 84% reduction in wave height across whole reef transects. Shelter and bathymetry matter. I used the direction of this change and tuned amplitude to the game’s cove. The study’s percentage is specific to its sites. |
| [Waves on the Shore, Roger Williams University](https://rwu.pressbooks.pub/webboceanography/chapter/10-3-waves-on-the-shore/) · [Swash zone dynamics](https://www.coastalwiki.org/wiki/Swash_zone_dynamics) | Waves slow and steepen in shoaling water. Gentle beach slopes favor spilling. Backwash from one wave can encounter a new uprush. This informs the timing, crest profile and foam transport. |

The [saved NOAA records](rollers/oahu.json) cover 30 October through 14 December 2026 UTC. [The analysis](../tools/oahu-waves.mjs) finds the maximum energy-density bin between 0.03 and 0.50 Hz and takes its reciprocal. It excludes incomplete spectra with no usable main, slow or short band. The feeds roll forward. The saved data keeps the comparison repeatable. Buoys sample offshore sea states. Arrival times at this fictional shoreline are a modeling choice.

## How the motion works

1. A low-amplitude, 11.34 s swell and weaker 7.15 s and 4.53 s waves run through the terrain and rock scattering calculation. The longest component has a 2.9 cm input amplitude. Several small waves can ride the same gradual rise and fall.
2. The [incident sea](../src/incident-sea.js) varies frequency and amplitude smoothly around a random starting phase. The 48 Hz field covers 1,149 seconds. Its phase closes across the wrap. Wind, swell and lateral variation keep advancing independently. The game draws one seed on load. Use `?verify` for the same sea across runs.
3. [The wave bake](../tools/rollers.mjs) solves for arrival time through the cove using local depth, finite-depth dispersion and rock barriers. The game generates the fourth texture section during loading. The shallow profile has a steep front and a longer shoulder. The incoming sea has zero mean displacement before quantization. A [player wave](../src/sets.js) draws water from ahead to sustain its trailing shoulder.
4. [Surface calculations](../src/surf.js) on the CPU and GPU use the same texture. Its four sections store two sets of wave coefficients, a travel-time and shoaling map, and the wave sequence. Foam and spray depend on the advancing face, water depth and local obstruction. The same water reaches the sand, caustics, footprints, rock wetting and [west pool](TIDE-POOL.md).
5. I lowered the sand sill at the west inlet by up to 7.9 cm, leaving the rock meshes in place. I rebuilt the wave map and lighting data. At 4.5 s on High the inlet had 2.8 cm of water, while the hollow held 16.3 cm. Both grids still produced recirculation and transported foam through the inlet in both directions over [90 seconds](pool/flow.json).

## Earlier roller measurements

The comparisons below use the historical fixed wave train. Current timing and foam checks are in [the island surf guide](ISLAND-SURF.md).

The [study](../tools/roller-study.mjs) samples each location 60 times per simulated second for three minutes. The table compares the standard deviation of surface elevation in the [preceding public release](rollers/previous.json) and this build. It includes all base wave components and excludes local impact ripples. Values use the same metre-based coordinates on both builds.

| Location X, Z in metres | Earlier | Current | Reduction |
|---|---:|---:|---:|
| −2, −7 | 9.61 cm | 3.92 cm | 59% |
| −2, −4 | 16.05 cm | 4.94 cm | 69% |
| −2, −2 | 15.88 cm | 5.24 cm | 67% |
| −2, −0.8 | 14.90 cm | 5.36 cm | 64% |
| 0, −2 | 10.57 cm | 5.12 cm | 52% |
| 1, −2 | 7.48 cm | 5.30 cm | 29% |

At the replay marker (−2, −2), 58 modeled roller peaks crossed in three minutes. The middle 80% of intervals ranged from 2.28 s to 4.28 s. Median crest elevation above the slow background was 8.3 cm. Along X = 0 the modeled front slowed from 2.65 m/s on the outer transect to 1.20 m/s in the last two metres. The speed calculation uses baked travel times before alongshore variation.

The [WebGL readback](rollers/parity.json) compared 128 calls to the surface shader in Chromium against the running simulation, including 32 in the pool. Maximum absolute difference was 0.030 mm. This tests the shared height function before mesh interpolation and wavelet displacement. Physical accuracy would require synchronized observations of a real cove with surveyed bathymetry.

The roller model represents one first-arriving front. It omits overturning and air trapped below a plunging lip. The scattered waves, smaller ripple field and the local shallow-water grid handle much of the reflected motion. The next visual check is how narrow foam strands peel from the ledges during the smallest sets.

## Running the checks

The [public High check](rollers/public.json) opened the game in a signed-out session at 960 × 540, threw a stone, reset to the jungle and walked with keyboard and mouse. The separate [landscape test](rollers/touch/checks.json) used synthetic multitouch in Chromium. The standalone file loaded in an offline context. The [comparison](rollers/compare.html) uses [135 timed frames](rollers/film.json) at 15 frames per simulated second, starting at simulation time 0.6 s. This is frame-stepped footage. The [coast walk](walk-rollers-loaded.json) uses actual browser frame intervals.

The timed run used Three.js r187 and WebGL 2 in Chromium 156 on a Linux cloud CPU with ANGLE SwiftShader. With Mobile at 640 × 360, Advanced lighting and GI off it recorded 19 intervals over 37.59 s, averaging 1,978 ms per frame (0.51 FPS), with 23 wet steps and one stone splash. The solver catch-up limit skipped 31.85 seconds under this software rendering load. The fixed-step clip skipped zero. Performance and sustained thermals on the Galaxy and G16 remain unmeasured.

To check the phone and laptop, use the same preset, camera, orientation and internal resolution for both runs. From a cold start, watch two rollers, choose **Explore → Run coast walk** or press **B**, then **Save measurements**. Keep the tab rendering in the foreground for ten minutes and repeat. Compare FPS, p95 interval, wet steps and skipped pool time. The route resets to the jungle and lasts 37 simulated seconds.

From the project folder, `npm ci`, `npm run build` and `npm start` set up the local build. Run these separately with the server running. FFmpeg is required to remake the clip. The analysis uses the saved observations and needs no internet connection.

```sh
npm test
node tools/oahu-waves.mjs
node tools/roller-study.mjs
node tools/roller-parity.mjs
node tools/pool-study.mjs
node tools/pool-capture.mjs --rollers
node tools/roller-replay.mjs
node tools/roller-replay-check.mjs
node tools/profile.mjs --after-load --rollers
LIGHTING=advanced SCREENSHOTS=docs/rollers/touch node tools/landscape-check.mjs
node tools/standalone.mjs
node tools/offline-check.mjs
```

To regenerate the swell texture, run `node tools/wave-field.mjs` and rebuild the site. Changes to the terrain also require the existing [lighting](LIGHTING.md) and [indirect illumination](GI.md) bakes. `node tools/release-check.mjs --rollers` tests the already published game.
