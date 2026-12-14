# Swimming and shore break

[Start afloat](https://anua-cove.jesf777.workers.dev/?start=swim) · [Watch the west slab](https://anua-cove.jesf777.workers.dev/?start=set&view=first&hour=9.2) · [Watch the beach drain](https://anua-cove.jesf777.workers.dev/?start=pools&view=first&hour=9.5)

[Compare the five pairs of game captures](swim/compare.html)

## Try it

From the new beach start, walk around the right side of the slanted boulder. From the [jungle trail](https://anua-cove.jesf777.workers.dev/?start=trail), walk seaward past the left side of the central boulder. You start floating in about 1.29 m of water. Stay still to tread water or push forward to swim. With the button that normally jumps, tap **Dive** and swim forward while looking down. Turn toward the beach. Choose third person to watch the swimming stroke. Look up, then tap **Surface**. On a keyboard, **Space** does all three actions and **V** switches cameras. You also rise if you stop swimming underwater for about three seconds.

![Dive on the public build](swim/dive.png)

The old offshore stop is gone. A current starts gradually carrying you toward the cove beyond about 30 m, reaching full strength at 44 m. Lateral currents keep the swimmer within the mapped coastline. These are deliberate navigation aids. The distant islands remain scenery.

## What changed at the shoreline

A deterministic sequence varies the time, strength and width of occasional large swells. Their mean spacing is 57 seconds with irregular gaps. The same arrival function runs in JavaScript and GLSL. Each swell travels through the wave map, so parts of the shore see it at different times. A lower trough balances the crest over time at a fixed location. Small rollers continue independently. The larger wave can cover a low shelf, break into spray and leave a small supply of water that drains from exposed lips.

| Before the crest | Over the slab | Draining |
|---|---|---|
| ![Approach](swim/shore/incoming.png) | ![Overwash](swim/shore/surge.png) | ![Runoff](swim/shore/runoff.png) |
| 16.40 s | 18.57 s | 19.97 s |

The stone shader reconstructs the wet film with a cubic B-spline so the wet edge can cross cells smoothly. It also samples the wave at the surface and breaks the runoff into fine rivulets. Exposed ledges release gravity-driven drops. Faster rises, colliding flow and curved wave fronts increase the chance of emitting spray. Returning particles can add new disturbances. The water mesh is denser close to the action. Its surface still has one height at each horizontal position. Overhangs, detached sheets and the thinnest drips are approximations, and some hard rock silhouettes can remain.

A second shallow-water grid covers a 4.5 × 4.125 m patch of beach. Water flows down the actual slope, curls around small ridges and fills hollows. The 48 × 44 grid and the 80 × 72 west inlet run at 120 steps per simulated second under normal load. Both limit catch-up work after a stall. The sand grid removes a small amount through infiltration. A thin reflective film fades faster than the underlying wet stain. This local behavior is concentrated in the modeled hollows. Elsewhere, the existing swash, wetness and wavelet fields continue along the shore.

| Run-up | Retreat and ponding |
|---|---|
| ![Wash](swim/shore/sand.png) | ![Retained water](swim/shore/pools.png) |

## Numbers from this build

The [jungle-to-sea crossing](swim/crossing.json) ran the browser’s player and water simulation at fixed 1/30 s steps with 78 rock, 36 palm and 63 tree colliders. The player entered swimming at 1.30 m of water, swam 19.7 m including a dive, then regained footing at 1.05 m. There was one transition in each direction. This check skips rendering between steps.

The [32-second run](swim/swash.json) samples the production rock scans and beach with 30 updates per second. It compares two equal windows at the same observer position. The depth probe is on the western shelf at x = −8.85 m, z = −2.45 m. Positive depth means the point is underwater.

| Measurement | Ordinary waves, 2–7 s | Large swell, 17–22 s |
|---|---:|---:|
| Peak depth above the probe | −8.44 cm | +4.50 cm |
| Largest count of raised rock samples covered at once, out of 847 | 35 | 398 |
| Requested drop emissions including runoff | 2,301 | 5,037 |
| Of those, runoff drops | 358 | 695 |

The drop counts measure source activity over five seconds. The renderer recycles a pool of up to 770 airborne drops and simulates returns separately. At 14.5 s, the main sand hollow retained **5.9 cm** with a local speed of **3.5 cm/s**, while the nearby sill was exposed. At 21.2 s the same point had about **24 cm** and a speed of **1.38 m/s**. The values are results of the game simulation. Calibrating these values to a particular beach would require field measurements.

Across [128 wave samples](swim/parity.json), including swells and both shallow-water areas, the largest difference between JavaScript and a WebGL2 shader readback was **0.026 mm**. That checks the shared height calculation. Actual gameplay also adds short wavelets, interpolates the mesh and filters the camera.

## Swimming and light

The swimmer responds to local depth, a damped buoyancy force, drag, stroke impulses and surface motion. Footing returns below 1.05 m to avoid switching on and off with every wave. A dive gives an initial downward and forward impulse. The target depth changes as you swim and is limited to 6.4 m or roughly half a metre above the seabed. The camera checks the land and rocks along its path. Sculling, the arm pull, alternating kicks and torso rotation blend into the walking rig. The body uses a controller and joint animation. Limbs have no independent fluid solver, so near rocks or the bottom there can be clipping.

![Sky through the moving surface](swim/window.png)

Light attenuates over distance, with a higher loss in red than in green or blue. The underside uses refraction, Fresnel reflectance and total internal reflection around the edge of Snell's window. The reflected view combines screen samples with an approximation for directions off screen. The 1280 × 960 caustic map covers 32 × 24 m of the existing shoreline. It also modulates a five-sample estimate of underwater light shafts. Air bubbles rise until they reach the wave surface. Sun glints depend on the viewing direction, wave slopes, light visibility and the area covered by a pixel. Moving into shade or turning away from the reflection reduces them. No new underwater region or wildlife was added.

[Seabed](swim/bottom.png) · [Surface glints](swim/shore/sparkles.png) · [Rock detail](swim/shore/rock.png)

## Research behind the choices

- [Coastal Wiki, Swash zone dynamics](https://www.coastalwiki.org/wiki/Swash_zone_dynamics) describes the fast advance, thin returning flow, infiltration and collisions with the next wave. These informed the asymmetric profiles and locally draining sand.
- [Bridson and Müller-Fischer, Fluid Simulation for Computer Graphics](https://www.cs.ubc.ca/~rbridson/fluidsimulation/fluids_notes.pdf) discusses particle and grid approaches, including particle spray. [SideFX FLIP Solver](https://www.sidefx.com/docs/houdini/nodes/dop/flipsolver.html) explains transferring velocity changes between a grid and particles. A full three-dimensional FLIP solve would require pressure projection, particle management and surface reconstruction. The browser here uses height fields, shallow-water momentum, transported foam and secondary particles. FLIP is a reference for future localized or offline work.
- [FLIP Fluids whitewater settings](https://github.com/rlguy/Blender-FLIP-Fluids/wiki/Domain-Whitewater-Settings) and [SideFX Whitewater Source](https://www.sidefx.com/docs/houdini/nodes/sop/whitewatersource.html) discuss energy, curvature and sources for spray, foam and bubbles. These informed which wave contacts generate extra drops and how airborne and submerged particles behave.
- [Malan, Water in Horizon Forbidden West, SIGGRAPH 2022](https://advances.realtimerendering.com/s2022/SIGGRAPH2022-Advances-Water-Malan.pdf) describes localized water effects and offline data used in a real-time scene. The cove retains its own precomputed coastal wave map with live localized flows. A useful next experiment would be a small offline FLIP simulation on the actual ledge to compare sheet breakup with the present model.

## Reproduce the checks

Use the [build and verification commands](../README.md#verification-and-limits). The [touch recording](swim/touch/swim.json) and [public keyboard recording](swim/swim.json) are state logs from controlled Chromium steps. The [wave frames](swim/shore/report.json) were captured with fixed poses and warmed local water. They are separate renders, so individual particles can differ from a continuous play session. The [walk timing](walk-swim-loaded.json) uses actual frame callbacks. The test machine uses SwiftShader. It recorded only six intervals at 640 × 360, averaging 6,921 ms per frame or 0.14 FPS. The timed route advanced through longer gaps than the water solver could follow. The separate fixed-step run above recorded no skipped sand steps. Only a cold run and another after ten minutes on your devices can characterize their sustained frame rates. For a quick swim check, repeat the instructions above from the same [floating start with telemetry](https://anua-cove.jesf777.workers.dev/?start=swim&stats) at each temperature.
