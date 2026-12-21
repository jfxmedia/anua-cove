# Water in the west inlet

The [smaller roller release](ROLLERS.md) supersedes the original pool conditions. The original capture and signed-out screenshots below show the stronger surf. The table and linked simulation log use the current shore and the lower sandy sill.

[Stand at the hollow](https://anua-cove.jesf777.workers.dev/?quality=high&view=first&start=pool&hour=9.5) · [Look back from the sea](https://anua-cove.jesf777.workers.dev/?quality=high&view=first&start=inlet&hour=13.65) · [Scrub the captured wave](pool/replay.html) · [Read the measurements](pool/flow.json)

![Game frame from the signed-out public High link](pool/live.png)

Look for the low slab on the left. A wave spills over the slab and runs between it and the taller rock. The narrow gap nearly empties before the water behind it drains. As the flow reverses, the lip of the slab darkens and reflects the sky. Drop a stone with **F** or **Drop stone**, then walk forward through the gap. **V** switches perspective. Both links start in first person for an unobstructed view. The [main entrance](https://anua-cove.jesf777.workers.dev/) starts in third person under the trees.

## What changed

I moved three of the existing western rocks and shaped a shallow sand hollow and sill beneath them. I regenerated the swell, sky visibility and optional indirect light maps. The same [scans and credits](../public/credits.txt) apply.

- [TidePool](../src/tide-pool.js) builds a bed from the ground and the transformed rock triangles. Low ledges can flood. Taller rock columns obstruct the current. Only the outside strip of the grid exchanges water with the [incoming swell](SURF.md). A smooth transition over the outer 1.06 m joins the two water surfaces.
- [ShallowWater](../src/shallow-water.js) solves for water depth and horizontal momentum. It reconstructs the states on both sides of each bed step before computing a common flux across the face. That keeps a still surface level against uneven sand. Bed friction slows thin films. When the sea withdraws, the hollow can drain only where the water surface is above a route out.
- Converging, fast shallow flows and strong local shear generate a foam tracer. The water crossing each cell face carries that tracer. [Small foam patches](../src/foam-trails.js) sample current twice per movement step to trace curves between grid cells. Foam breaks up, ages and disappears on dry ground. The underlying current determines where it goes.
- The renderer, [wetness history](../src/swash.js), shore contact, caustics, camera clearance, feet and projectiles share the local water level. A step or stone also pushes the nearby water outwards. The smaller [wavelet and spray system](WAVELETS.md) handles the capillary detail and returning drops. **Wavelets → Off** disables those fine ripples. The shallow current and the tide pool continue running.

The west rock pool covers 5.625 × 6.75 metres. The shared island runs 60 × 72 cells at 120 steps per second on desktop and phone. The compact test grid uses 45 × 54 at 90. The sand grid begins under the western rocks at X −5.625 and extends to the spring boundary at X 2.25. Both grids share one WebGPU texture with the roaming window and spring.

## Measurements on the earlier 7.5 m pool

The [90-second run](pool/flow.json) uses the shipped rock meshes and swell data. The measurements describe simulated water. The test samples the pool near (−7.94, −1.24) and the inlet near (−7.66, −2.29), in metres on the XZ plane.

| Recorded quantity | Mobile | High |
|---|---:|---:|
| Inlet current toward shore at 2.0 s | 0.47 m/s | 0.63 m/s |
| Inlet current toward sea at 4.5 s | 0.28 m/s | 0.32 m/s |
| Inlet depth at 4.5 s | 2.37 cm | 2.83 cm |
| Hollow depth at 4.5 s | 16.45 cm | 16.31 cm |
| Foam patch crossings toward shore / sea | 30 / 1 | 103 / 5 |
| Mean tangential speed at the strongest measured eddy | 0.26 m/s | 0.12 m/s |
| Maximum water balance error after boundary exchange | 3.6 × 10⁻¹⁴ m³ | 4.8 × 10⁻¹⁴ m³ |
| Local simulation time per 1/60 s update, mean / p95 | 0.59 / 1.02 ms | 1.47 / 1.74 ms |

- A crossing tracks the same patch between two lines 46 cm apart within the gap. Counts depend on particle density. Each crossing counts as one event. The separate discharge estimate sums depth times shoreward speed times cell width across the inlet near Z = −2.36 m.
- Near 71.5 s, seven of eight wet samples around a circle turned the same way on both grids. The strongest measured rings had radii of 28 cm on Mobile and 21 cm on High. The reported speed averages the signed tangential components around that circle. These are transient eddies.
- The water balance check subtracts net volume added or removed along the outer strip. It tests the accounting of the solver. The figures do not establish agreement with a real coastline. Foam has sources and decay. The isolated [wall and gap test](../tests/pool.test.mjs) checks conservation of passive tracer with both disabled.
- The timing uses Node.js on the cloud CPU after two simulated seconds of warmup. It includes the pool update and texture packing only. Browser rendering, GPU uploads and the rest of the cove cost additional time.
- The [replay](pool/replay.html) shows 78 actual Mobile game frames, starting at simulation time 1.40 s. Choose **Backwash** to see what remains after the surge. Its elapsed clock starts at zero. The [capture log](pool/film.json) uses simulation time. The camera projects markers onto the two sampled grid cells. The replay hides the current below a 2 mm film. Frames were stepped at 15 per simulated second for review.
- A separate run with the actual colliders from the new start produced one stone impact and four wet steps over about 3.12 m on both grids. The [public High check](pool/public.json) also registered the stone with both the walker and the solver.

## Browser and device checks

[Public touch and graphics check](pool/settings/quality.json) · [Landscape and multitouch](pool/touch/checks.json) · [Timed walk](walk-pool-loaded.json) · [Report image](test-report-pool-loaded.png)

Headless Chromium 156 on Linux opened both public links signed out. The High test used 960 × 540. The phone viewport used 844 × 390 with synthetic touch events. The presets rebuilt the corresponding grids. GI started off and Compact and Full loaded on demand. A separate local test exercised movement, looking and jumping together with browser rotation denied. The standalone file launched in an offline context as the only document.

The coast walk used the Mobile preset and actual browser callbacks on ANGLE SwiftShader, a software renderer. At 640 × 360 it recorded 19 intervals over 38.62 s, averaging 2,032 ms per frame or 0.49 FPS. It completed 47.75 m with 20 wet steps and one stone splash. The 0.2 s catch-up budget skipped 32.90 s of local solver time under that load. The fixed-step study and the recorded clip ran with no skipped time. The timed route starts on the trail and does not stop at the western pool.

For the Galaxy and G16, open the same link cold, select the desired preset and turn on performance readings. Watch the pool through several waves. Choose **Explore → Run coast walk** or press **B**, then **Save measurements**. Keep the cove rendering in the foreground for ten minutes. Repeat with the same orientation, resolution, lighting and camera, then compare the two files. Check p95 frame time, average FPS and `shallowWater.skipped`. A sustained 60 FPS has a 16.7 ms frame budget and 30 FPS has 33.3 ms. These devices have not been benchmarked on this build.

## Scope and next step

The model resolves a single water surface and depth-averaged currents. It approximates rock overhangs as columns, limits current speed to 2.45 m/s and supplies spray as particles. It cannot resolve submerged caves, plunging barrels or vertical circulation. The outer ocean supplies the boundary waves and does not receive outgoing disturbances. Changing quality recreates the local history. A future improvement would concentrate finer water cells along the wet edges of the rock scans and compare the resulting backwash against this same measured sequence.

## Reproduce

Run from the project directory. The capture needs Chromium and FFmpeg. The profile and capture use the built site served on port 3000 by `npm start`.

```sh
npm ci
npm test
npm run build
node tools/standalone.mjs
node tools/pool-study.mjs
# With npm start running in another terminal
node tools/profile.mjs --after-load --pool
node tools/pool-capture.mjs
node tools/pool-replay.mjs
node tools/pool-replay-check.mjs
LIGHTING=advanced SCREENSHOTS=docs/pool/touch node tools/landscape-check.mjs
node tools/offline-check.mjs
# Against the public build
node tools/release-check.mjs --pool
COVE_URL=https://anua-cove.jesf777.workers.dev/ SCREENSHOTS=docs/pool/settings node tools/hybrid-quality.mjs --inlet
```

The initial code and rendering references are in [Rendering](RENDERING.md), [Surf](SURF.md) and [Wavelets](WAVELETS.md). The bed treatment follows the hydrostatic reconstruction approach of [Audusse et al., 2004](https://doi.org/10.1137/S1064827503431090).

## Resting waterlines

Look down between the flat slab and the small dark rock on the eastern shelf. For a repeatable view, use the first-person eye at (12.38, 1.69, −1.38), yaw 0.265 and pitch −1.085 radians at noon. Start the shore at zero and watch from 2 seconds through the next arrival. Check the reflected sun where the water meets sand. Also look at the western hollow, the creek banks and a receding front on the sand fan.

The [water shader](../src/water.js) carries signed depth across each triangle so a dry vertex retains its distance above the surface. [Bank coverage](../src/swash-front.js) uses the local slope to round the crossing and fades reflections into the lit bed as the remaining water thins. The scene depth keeps rocks and shells in front. On coarse outer tiles it also restores water over a visibly submerged bed even if the interpolated profile crosses a dry ridge. This applies to every shore, including the spring and areas close to rock faces. The solver still determines the water level, flow and contact with the player.

## Eastern shelf

[Start above the eastern pools](https://anua-cove.jesf777.workers.dev/gpu/?start=east). Watch the two gaps on the seaward side through the set at about 19–21 seconds of simulation time. The entry starts at 16.4 seconds.

The two pockets use the existing 18.75 cm eastern shallow-water grid. The bed in `src/coast.js` and the scanned boulders set the wet volume. The low saddles feed an asymmetric jet into each pool. The solver carries foam through the return flow. A fast inflow meeting a deepening water column can trigger a local impact. The foam clumps start in opposing pairs within each cell. Their visible width is limited to the scale of a 12.5 cm cell. The strands between them thin with separation even while the moving front stays connected. Shell deposits are stationary.

For a close check, run `node tools/water-clip.mjs pools` against the local build. At 18.65 s, look across the submerged slab between the two large boulders for pointed fins. Over the next half second, check that the whitewater spreads into both gaps without forming parallel rows.

The shell meshes in `src/strand.js` are original parametric surfaces. The NACRE material generates markings in shell coordinates and uses the existing noise texture for variation. No external models or images are needed for these four forms. Broken valves use a fixed seed around hand-placed crevices. The existing rock scans share their normal and drainage maps. After sculpting the bed, regenerate the swell field with `node tools/wave-field.mjs` and follow the sky and bounce recipes in [Island](ISLAND.md) and [Architecture](ARCHITECTURE.md). The shell banks are excluded from the light bake.

References include [NOAA on retained water and wave replenishment](https://oceanservice.noaa.gov/facts/tide-pool.html), [rocky shoreline footage](https://www.pexels.com/video/breaking-waves-on-a-rocky-shore-11167093/), [cowrie shells](https://en.wikipedia.org/wiki/Mauritia_mauritiana) and [flared conch lips](https://en.wikipedia.org/wiki/Lambis_lambis).
