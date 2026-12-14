# Surf and sunlight at Anua Cove

For current swell and crest timing see [Small rollers](ROLLERS.md). The [west tide pool](TIDE-POOL.md) now has its own shallow-water model. The surface wavelets, spray and wet stone below still apply. The earlier comparison frames and performance logs predate the change to the west inlet.

[Begin in breaking water](https://anua-cove.jesf777.workers.dev/?quality=high&view=first&start=surf) · [Look down through the shallows](https://anua-cove.jesf777.workers.dev/?quality=high&view=first&start=shallows&hour=9.1) · [Start on the trail](https://anua-cove.jesf777.workers.dev/?quality=high) · [Drag to compare six frames](surf/compare.html)

![A breaker rolling over the shallows in the morning](surf/high/surf.png)

At the first start, stand still through a few waves. Watch the next crest catch the seaward wash. Turn toward a boulder and follow the white edge as it splits around the stone. In the second start, throw a stone with **F** or **Drop stone**. Watch for a bright network on the bed changing beneath the surface reflections. **R** or **Return to trail** takes you back to the palms. These are normal playable locations.

See [the local wave and wet stone study](WAVELETS.md) for the current interaction layer, measurements and comparisons. The original images here document the earlier surf build.

## Graphics and water controls

The sliders icon or **M** opens settings. **Explore** contains the camera, clock, performance overlay and measured coast walk. [Graphics](wavelets/touch/graphics.png) and [Water](wavelets/touch/water.png) control rendering independently.

| Option | Mobile | High | What to look for |
|---|---|---|---|
| GI | Off | Off | Both start without bounced sunlight or the live ground lighting pass. Direct sun, sky visibility and moving shadows remain. |
| Lighting | Advanced | Advanced | Retains contact shadows and ambient occlusion. AO only is a diagnostic view. |
| Render scale | Up to 1.04 MP budget | Up to 3.95 MP budget | The menu shows the actual drawing buffer. Manual range is 30–100% per dimension. |
| Caustics | Soft, 640 × 320 | Fine, 1280 × 640 | The simulated sunlight pattern has its own resolution. Off skips the projection. |
| Reflections | Coast | Fine | Sky omits the extra scene draw. Coast and Fine include the shoreline and refresh at different rates. |
| Wavelets | Full, 512 × 224 | Full, 768 × 336 | Local ripples from rock contacts and returning spray. Soft halves the source strength. Off skips the local solver. |
| Sea mist | On | On | Switch the airborne haze separately from foam and larger drops. |
| Foam amount | 100% | 100% | Adjust the visible amount from 50 to 150% while retaining wave timing and wetness. |

Changing presets resets the water choices and selects a new render scale. It preserves your GI and lighting choice. **Restore preset defaults** also selects Advanced and turns GI off. Settings apply to this visit. A fresh link starts with GI off unless the URL requests a different mode. Press **G** or tap **GI** to cycle Off → Base → Compact → Full → Off. The extra Compact and Full maps download on demand on the website.

## What informed the motion

- The [NOAA overview of ocean waves](https://www.noaa.gov/jetstream/ocean/waves) and Roger Williams University’s [Waves at Sea](https://rwu.pressbooks.pub/webboceanography/chapter/10-2-waves-at-sea/) explain groups and constructive and destructive interference. Several trains arrive at different angles. Their heights add and cancel as their phases change.
- [Waves on the Shore](https://rwu.pressbooks.pub/webboceanography/chapter/10-3-waves-on-the-shore/) and [Wave breaking](https://www.coastalwiki.org/wiki/Wave_breaking) describe slower travel over shoals, refraction, crest steepening and breaking. A gently sloping beach calls for spilling crests. The simulation accounts for depth when estimating wave speed and produces white water where a crest is rising into shallower water.
- [Swash zone dynamics](https://www.coastalwiki.org/wiki/Swash_zone_dynamics) describes run-up, backwash and interactions with the next bore. A returning sheet meets incoming water at a different place on successive waves. [NOAA’s account of sea foam](https://oceanservice.noaa.gov/facts/seafoam.html) connects agitation and bubbles. Foam here gathers at impacts and flow reversals, drifts with the water and decays. Its persistence is an artistic parameter. The simulator does not model dissolved organic matter.
- [Evan Wallace’s WebGL Water](https://madebyevan.com/webgl-water/) illustrates concentration of refracted rays. The cove uses a custom terrain-aware projection with the same animated surface slopes that change the view into the water. All comparison images are unedited game captures.

## How it runs

1. [Wave preparation](../tools/wave-field.mjs) builds a 48 × 18 m grid at 12.5 cm spacing from the actual beach elevations and mean-sea-level cross sections of scanned rock meshes. A finite-difference wave solver finds the response to each of three incident frequencies. Local phase speed comes from solving ω² = g k tanh(k h) at each frequency. Solid cells block normal flux. Mesh openings, shoals and reflections alter arrival time and strength. The response is sampled over three cycles after settling. Six signed coefficients per cell fit into [one 153,538-byte PNG](../public/assets/swell.png).
2. [Runtime waves](../src/surf.js) reconstruct those phases continuously with two smaller crossing waves and a crest-shaping term. The vertex shader, the walker, thrown stones, shore wetness and splash sources all reference this wave description. The short ripples that change the surface normal can be smaller than the displacement grid.
3. [Swash](../src/swash.js) estimates flow direction from spatial phase changes. A two-component velocity field retains some momentum, redirects incoming flow along rock faces and drains toward the sea. It transports foam at about 20 updates per second at normal frame rates. The shore grid uses 512 × 384 cells on High and 384 × 288 on Mobile. The film drains faster than moisture in sand and stone. [Inspect the wetness traces](waterline.html).
4. [Caustics](../src/caustics.js) project sunlight through the evolving wave normals and local impact rings. Refraction uses a water index of 1.333. Rays meet a local tangent approximation of the seabed. The area change of each projected patch concentrates or dilutes light. Overlapping patches add light. Depth, foam and low sun reduce the effect. Shaded surfaces receive no additional direct sunlight. Submerged stone and the traveler sample the same horizontal light field as the sand.
5. [Water](../src/water.js) combines depth-dependent transmission, refraction, changing reflection strength at grazing angles, disturbed sediment and moving strands of foam. [Spray](../src/spray.js) comes from rising water hitting rock, shedding crest droplets and local disturbances. [Fine sea mist](../src/sea-haze.js) expands, drifts downwind, catches sunlight and fades against opaque surfaces. Its sources and controls are separate from jungle fog.

The swell response assumes a fixed beach and fixed rocks. The solver uses a minimum hydraulic depth of 14.5 cm near the dry boundary to approximate run-up. Changing the terrain, rocks or incoming wave recipe requires regenerating the wave field. This is a height surface with local transport and particles. It cannot overturn into barrels, conserve fluid volume in tide pools or send a large disturbance back into the precomputed offshore swell. The next useful step is a small conservative wetting and drying solver around the rocks to retain water in hollows. Profile that area on both devices before extending it.

## Evidence

- [With and without the rock boundaries](surf/field.json), the RMS changes in complex response relative to the rock-inclusive field were 0.66, 0.55 and 0.60 over 8,772 sampled cells per band. This measures how strongly the geometry alters the result. It does not measure accuracy against an ocean survey. The maximum Courant number was 0.572 or lower.
- [Tests](../tests/swell.test.mjs) check shorter wavelengths on the inner shelf, agreement between the cached shoreline and direct height sampling, currents in both directions, wetness after retreat, foam persistence and a stone impact under four simulation cadences.
- [High](surf/high/checks.json) and [Mobile](surf/mobile/checks.json) each rendered ten controlled poses in Chromium 156. All WebGL error checks were clear. At 09:06, the High light map had 689 of 5,600 sampled points above 1.45 times incident intensity. After 0.35 seconds the mean absolute change over that patch was 0.543. Mobile gave 148 of 1,400 and 0.480 respectively. These are shader readbacks.
- In [matched High frames](surf/frame-differences.json), switching caustics changed 365,916 of 518,400 pixels by at least eight levels in one RGB channel in the downward view. Sea mist changed 24,200 pixels in the impact view. The fixed-time comparisons isolate the switches. The two rock wash frames are 1.72 s apart.
- The [37-second coast walk](walk-surf-loaded.json) on Linux software Chromium used Three.js r187, WebGL 2, ANGLE SwiftShader, Mobile, 640 × 360, Advanced and GI Off. Over 38.75 s of actual callback time it recorded 20 intervals, mean 1,937 ms, p95 2,722 ms, and 0.52 FPS. The route traveled 47.73 m, with 21 wet steps and one stone splash. All 20 intervals updated caustics and moving shadows. Live GI updates stayed at zero. Those CPU-rendered timings give no estimate for a phone or laptop GPU.
- Signed-out public checks cover [desktop movement](surf/public.json), [phone layout and simultaneous gestures](surf/touch/checks.json), [touch graphics controls](surf/touch/quality.json) and [the shallow start, a stone, the GI shortcut and a return to the trail](surf/shallows.json). Phone controls used browser emulation. The S26 Ultra and G16 still need the [cold and ten-minute runs](../README.md#repeat-the-same-walk-cold-and-warm).

![Stone ring interrupting the sunlit shallows in the public build](surf/impact.png)

## Reproduce

The prepared field is included. Run the first command after editing the beach or rock layout. Keep the same assets when comparing devices.

```sh
node tools/wave-field.mjs
npm test
npm run build
node tools/standalone.mjs
node tools/serve.mjs
```

With the server open on port 3000, run the following from another terminal. The two review scripts create and test a standalone comparison in the project’s parent folder. The final command checks the public game.

```sh
node tools/surf-check.mjs mobile
node tools/surf-check.mjs high
node tools/surf-review.mjs
node tools/surf-review-check.mjs
node tools/shallows-check.mjs
node tools/hybrid-quality.mjs
node tools/profile.mjs --after-load --surf
node tools/offline-check.mjs
node tools/release-check.mjs --surf
```
