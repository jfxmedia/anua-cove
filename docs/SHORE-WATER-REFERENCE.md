# Shore water dynamics and foam

**The primary target is [2:06–2:15 in The Ultimate Physics Engine - Day at the Beach](https://youtu.be/8AB-Yu6yB_w?t=126) by Olivier St-Laurent.** Use this sequence as the visual goal for water dynamics on every Anua Cove beach. Track the little dark stone until the **next** wave crosses it. Stopping at 2:13 misses the collision.

For the saved recording, search the owner's connected Drive for `Olivier` and open the video reference index. It maps the full 9:22 recording to seven parts. The separate 2:00–2:20 cut shows the primary shot at 6–15 seconds. Keep recordings, frames and private links out of Git, builds and public reports.

## Follow the lip through two arrivals

| Time | Visible motion | What to look for in game |
| --- | --- | --- |
| 2:06–2:07.5 | A thin streak reaches seaward. The next raised front casts a shadow ahead of itself. | A bright crown curves down into a shaded face all the way to the sand. The front is denser than the perforated sheet behind it. Check the shadow direction against the stone. |
| 2:08–2:09 | The lip divides around the stone. The arms round the corners at different speeds, leaving a thick horseshoe of small bubbles. | Foam piles against the upstream side. Keep the front connected around the bend and let clear openings grow behind it. |
| 2:09–2:11.5 | A broader web thins into streaks and specks. A dense patch is still attached to the stone. | The sand shows through widening holes. Some bubbles stay on wet grains while the rest travel with the sheet. |
| 2:11.5–2:13.5 | The streak pivots around the stone and forks toward the sea as the surrounding specks disappear. | Follow the current through reversal. The strand stays wider at the stone than at its free ends. |
| 2:13.8–2:15 | The new lip meets the free ends first. Short fingers remain at the stone until the front overtakes it. | Watch the old pattern disappear progressively under the approaching face. Reject a simultaneous fade, a permanent ring or two parallel rims. |

In the saved cut, the front reaches the tips around 2:13.7–2:13.9 and the stone around 2:14.8–2:15.0. Measure these two contacts separately. The roughly one-second interval belongs to this shot. In Anua let the distance and local front speed determine the interval. Use the stone as a fixed point because the camera turns during the retreat.

At 2:12–2:14 count the separate ends leaving the rock. A broad, bubbly patch tapers into a few uneven lobes with clear water between them. Watch the gaps in front of the new wave. Its shaded lower face stays smooth as it crosses the old foam. A comb of pointed lines growing from that face, or a dense net across all the gaps, misses the motion. The video shows the ends disappearing under the lip. It cannot tell us how the engine handles submerged bubbles.

## Check what stays behind

| Full recording | Test in Anua |
| --- | --- |
| [5:23–5:28 · lifting a stone](https://youtu.be/8AB-Yu6yB_w?t=323) | The sheet retreats across the sand while white patches remain in separate hollows. Check where the water can drain. A hollow can hold aerated water after the surrounding slope clears. Compare that with stranded bubbles on exposed wet grains. |
| [5:50–5:56 · setting a stone down](https://youtu.be/8AB-Yu6yB_w?t=350) | A short wash crosses the top and drains into a pocket beside the stone. The next breaker then covers it again. Check for two distinct events with a visible patch of bare rock between them. |

## Read the foam at three scales

| Watch | What matters in Anua |
| --- | --- |
| [0:05–0:08 · looking down](https://youtu.be/8AB-Yu6yB_w?t=5) | Follow the bright edge past the small rock. It leads the visible clear sheet. Give the rim an uneven outline with water showing between lobes. Keep every bubble within the wet reach of that wave. |
| [0:15–0:19 · low beside the boulder](https://youtu.be/8AB-Yu6yB_w?t=15) | Look across the lip. Where the two curved fronts meet, follow the short raised seam until the foam spreads out again. Sunlit crowns, shaded creases and overlapping tufts should convey thickness even when the edge is only a few pixels tall. |
| [2:06–2:15 · reversal at the stone](https://youtu.be/8AB-Yu6yB_w?t=126) | At first, small cells pack tightly against one another. Look for bright shared walls and watery centres. On retreat, larger fragments move seaward while smaller groups cling to wet sand and the sheltered side of the stone. Watch the holes widen through the web. |
| [2:21–2:25 · pebble close-up](https://youtu.be/8AB-Yu6yB_w?t=141) | Use the pebble as a fixed scale. Follow one surviving group. The sand should reappear through openings as individual walls thin and break. A continuous white stripe fading uniformly fails this comparison. |

Times are approximate. At speed the smallest cells blend together. Judge the web in motion and inspect the larger bubbles when the camera slows. Keep David Pickup’s [19-second real beach clip](https://www.pexels.com/video/crystal-clear-beach-waves-gently-washing-ashore-31719916/) for the natural variation between bright, broken and almost clear arrivals at 3–4, 6–8 and 10–12 seconds.

## What the creator confirms

The original description links to [The Most Realistic Game](https://youtu.be/pRxf0iEnzio). St-laurent describes a [custom engine](https://www.youtube.com/watch?v=pRxf0iEnzio&lc=UgxmIKKDgSBIn4Iq_wZ4AaABAg.AeUIIif5-vxAeURO8BE5kE) using C++, Vulkan and GLSL on RTX hardware, generating the scene procedurally without loading texture, model or audio files. His reported RTX 5080 performance is specific to his setup.

He identifies [procedural bubbles](https://www.youtube.com/watch?v=8AB-Yu6yB_w&lc=Ugzs3BxnXYZX_XBdaKN4AaABAg.AeQYHq9-0b-AeQYZ8iJVOQ), discusses [a height field and transitions for sand](https://www.youtube.com/watch?v=8AB-Yu6yB_w&lc=UgwKFIhKIUheEHYNAqR4AaABAg.AeRLo9DFb1sAeSKvORHhjM) and confirms [a simpler simulation offshore](https://www.youtube.com/watch?v=pRxf0iEnzio&lc=UgxGJuIA5BGJDLIjR4h4AaABAg.AeU-sXdmW5yAeU0UjCG-pt). These sources leave the water solver and bubble representation unspecified. Visible bubbles alone cannot establish whether each one is a simulated particle.

A **height map for the foam itself remains a hypothesis**. A water height field can carry a separately shaded bubble layer. A bright rim in this video cannot tell us how much comes from geometry, a height texture or procedural lighting. Use the visible result as our standard.

## Compare interactive solvers

- **[Zicore’s Swash](https://zicore.github.io/swash/) is the standing goal for interactive beach physics.** Dig a channel or throw a stone and follow the next two waves. Check where the front splits, where the arms rejoin and which hollows still hold water. Compare the [simulation and rendering code](https://github.com/Zicore/swash) with Anua’s [shore grids](ISLAND-SURF.md).
- Compare [Tidewater](https://dgreenheck.github.io/tidewater/) with [its swash simulation disabled](https://dgreenheck.github.io/tidewater/?noSim) at the same shore. Inspect [ShoreSim](https://github.com/dgreenheck/tidewater/blob/main/src/ocean/ShoreSim.js) to separate the effects of transport, stranded foam and wetness on the retreat.
- For wave travel and damping, compare the shallow-water and Boussinesq options in [Celeris](https://plynett.github.io/) on the same beach with the same incident waves. Check the [FluxCell numerics](https://github.com/uihilab/fluxcell) when evaluating higher-order transport near wet and dry cells. Measure crest speed, retained height and run-up separately.

## How Anua renders the close-up

- **Fresh break.** The [water vertex shader](../src/water.js) lifts the aerated skin with `frothHeight`. The fragment shader derives a normal from changes in film thickness. [Rolling clusters](../src/foam-clusters.js) give the break additional volume.
- **Every web.** The [surface shader](../src/water.js) derives the slope of a moving height field from the existing foam coverage and clumps. The [folded sheets](../src/foam-relief.js) use their own material coordinates to follow collisions and impacts even where the water turns vertical. Both use a [baked patch](../tools/shore-bubbles.mjs) of tightly packed caps. Red and green give the outward slope, blue encodes height over a 7 mm range, and alpha controls persistence. Low walls scatter white light around taller transparent windows. This changes shading on the existing geometry. It cannot change the silhouette of an individual bubble.
- **Last centimetres.** On a rising aerated sheet, the [leading lip](../src/swash-front.js) curves up from 0.5 mm of water to a crown up to 23 mm above the sheet at 8.5 mm of depth. A stack of [transported bubbles](../src/foam-drift.js) can hold up to 28 mm of relief through reversal. Both profiles follow the same quarter ellipse down to the sand. This keeps a stalled lip rounded as it curls around a stone. The mesh and the resolved caps take the taller profile. This optical lift leaves water volume, contact and buoyancy unchanged.
- **Near the camera.** On the central beach the [shore mesh](../src/shore-mesh.js) splits shared edges in thirds within 1.48 m of a centre snapped to half metres. Slopes from the original grid reconstruct the bed. A [four-tap cubic filter](https://developer.nvidia.com/gpugems/gpugems2/part-iii-high-quality-rendering/chapter-20-fast-third-order-texture-filtering) rounds the liquid surface near the wet edge by up to 3 mm. Only the drawn height is smoothed. Air and flow still come from the local solution.
- **Reversal.** Dense bubbles shelter one another through the pause, following the principle of [density-dependent foam erosion](https://www.sidefx.com/docs/houdini/nodes/sop/whitewatersolver.html#erosion). At slow speeds the two flow paths can share up to half a cell of motion when one restarts. In water shallower than 12 mm the draining edge can sweep the stack into a deeper wet neighbour. Still water cannot move it. Bubbles held by the [wet sand](../src/ground-shader.js) keep their original coordinates.
- **Stretch.** Where the current pulls away from a slower bank into deeper water, the loose ends travel faster than the packed base. Both draw from the same supply. A uniform current over flat sand carries the patch intact and fresh bubbles dilute the stretched fraction. The loose ends can cross the 12 cm depth contour while the water moves. They drain faster as the incoming face lifts through them and clear by 17 cm. These limits and the estimated surface speed are visual approximations. The separate motion and decay draw on [surface drift in Swash](https://github.com/Zicore/swash/blob/339d120f44c268ef43c3d9b30b94b7cc63fcadc8/src/sim/surf.wgsl#L125-L178) and [dilution in Tidewater](https://github.com/dgreenheck/tidewater/blob/4811ba48d795197de5621985f404e765c0b7c0ef/src/ocean/ShoreSim.js#L217-L242).
- **Light and motion.** The [face atlas](../src/swash-roller.js) carries packing in blue and the stretched fraction in alpha alongside the signed height correction. The water mesh and [sand shadow](../src/shore-light.js) use the same [coverage curve](../src/swash-front.js). On the water, the height and slope of each moving bubble determine the shaded centre and lit inner wall. Check that the pits travel with the lip and stay visible through the turn.
- **At a stone.** In solved swash, the [surface film](../src/foam-drift.js) collects where aerated water flows into an exposed obstacle. A dense patch holds through the slow turn. Faster currents and thinning loosen its grip. The free ends peel away and break into rounded groups. The visible film and its sand shadow use the exposed air and the stretched patch together. A pressure pulse alone cannot light the patch. The extra coverage never adds water, forces or entrained air.
- **Cost.** [Swash](https://github.com/Zicore/swash/blob/main/src/render/foam/foamBake.wgsl) precomputes bubble shapes and [Three.js Water2Mesh](https://github.com/mrdoob/three.js/blob/dev/examples/jsm/objects/Water2Mesh.js) blends two moving normals. Anua generates its own 20 cm patch offline. Both paths read the same [array layer](WEBGPU.md#texture-capacity). [Explicit mip levels](https://www.w3.org/TR/WGSL/#texturesamplelevel) filter the pattern inside conditional water shading. Cap detail fades out by 9 mm per pixel. Folded sheets read one sample and moving surface webs usually read two. The flow boundary and the transfer to sand can cost extra samples. Confirm frame times on a phone.

### Sunlight on the sand

The [sand shader](../src/shore-light.js) traces the sunward offset through the water using a refractive index of 1.333. It adds a short path through air for the raised foam. It samples the same two moving paths and order of breakup as the visible film. Direct light passes through the openings, while the walls and fresh rollers shade the grains. The sky fill and reflected coast are independent of that shadow. The water then refracts the lit bed toward the eye.

This approximates a locally level interface and estimates the bed slope from the ground normal. The [sunlight projector](../src/caustics.js) handles focusing and defocusing from waves and wakes, including thin swash. The fine shadow gives way to the projected average between 14 and 42 cm of water. A change in sun direction should move the shadow across the sand. A camera turn alone should leave it on the same grains.

The [water shader](../src/water.js) also shades the water immediately below the floating film, including wakes, sheltered pockets and pool foam. It uses the visible coverage, height and sun-facing slope already available there. The lee side gets more shade. The contribution falls where the beach already receives a projected shadow, in shade and after sunset. This local approximation uses no extra samples or render targets. It leaves the reflected coast and highlights alone.

### Keeping caps visible across scales

The two [drift paths](../src/foam-drift.js) share an origin. As they overlap, [filmGain](../src/foam-relief.js) removes the contrast boost used for independent samples. Below 0.25 mm of separation a single read covers both paths. Otherwise each cap competes according to its height, survival and phase. A narrow transition softens the crossover. The persistent markers still control irreversible rupture and the division between the moving and stranded web.

Between 0.6 and 4 mm per pixel the surface and fringe blend toward their mean coverage. To recalibrate `meanFilm`, evaluate `bubbleWall` and the survival threshold at all 512 × 512 texel centres without parallax or glint. Sweep support from −0.31 to 0.47 and wall overlap from 0 to 0.33. Average the two **clamped** opacity multipliers separately. This follows the filtering approach in [Swash](https://github.com/Zicore/swash/blob/339d120/src/shaders/foam.wgsl#L810-L842) using a polynomial fit for our existing texture. Normals and glints can still resolve until 9 mm per pixel.

### Turning and opening in the shallows

Compare how [Swash separates free and stranded foam](https://github.com/Zicore/swash/blob/339d120f44c268ef43c3d9b30b94b7cc63fcadc8/src/sim/surf.wgsl#L125-L178) and how [Tidewater thins its moving film as the flow spreads](https://github.com/dgreenheck/tidewater/blob/4811ba48d795197de5621985f404e765c0b7c0ef/src/ocean/ShoreSim.js#L217-L243). In Cove the outgoing flux already dilutes the lip. Check for a slow start to the return followed by acceleration, as in [laboratory swash measurements](https://doi.org/10.3389/fmars.2022.956379). Let the local current set the timing. The packing, sweep and lift coefficients are visual estimates.

In the real clip around 3–5 seconds, the solid edge spreads out and clear sand appears between separate white strings. [Foam patches](../src/foam-trails.js) follow the local flow with three distinct responses. Shear stretches a patch, rotation turns its long axis and positive divergence reduces its packed fraction. If the moving area doubles, half the packed fraction survives before normal ageing. Compression alone cannot restore a broken film. The change transfers existing coverage into the web and leaves the water and air budgets to the solver.

In close views the [bubble shader](../src/foam-relief.js) estimates where the viewing ray meets the parabolic cap baked into the height map. The apparent height and slope move together, on the water and on wet sand. The correction fades for unresolved caps and limits the ray angle near the horizon. It samples no additional textures, changes no scene depth and cannot bend the background. The two moving samples favour taller cells during crossover to preserve more of their clear centres.

### When sheets meet and pull apart

Compare [0:15–0:18](https://youtu.be/8AB-Yu6yB_w?t=15) with [2:13–2:15](https://youtu.be/8AB-Yu6yB_w?t=133). At the join, incoming water can still feed the ridge when the centre barely moves. The [2026 wave and swash study](https://doi.org/10.9753/icce.v39.sediment.26) describes rapid changes in velocity as a bore overtakes backwash. The [2025 oblique bore experiments](https://doi.org/10.1017/jfm.2025.10777) motivate checking alongshore flow too. Both are abstract-level references. The following limits are visual approximations.

The [roller](../src/swash-roller.js) checks opposing flows across the beach, along it and on both diagonals. The weaker flow and its available foam limit the extra height. Normal velocity head starts the ridge. Each step adds the paired inflow to the remaining stack across a width that narrows as the flows converge. The strongest direction wins, capped at twice the thinner depth or 25 mm, whichever is lower. Without renewed compression the height decays with a 140 ms time constant. Wet sheets can bunch even while the level falls. The existing hydraulic jump still owns the transfer of water and momentum.

At a balanced impact, the meeting line can stand still while water feeds it from both sides. The [surface roller](../src/swash-roller.js) divides the new foam along the line in two directions. The weaker of the opposing flow speed and the speed available from the local rise limits its spread. Air arrives throughout a step, so its mean travel time is half that step. Blocked portions stay at the impact. This redistributes the surface foam only. The underlying water, pressure impulse and submerged air still follow the basin solve.

### Air released through sand

In the [stone sequence](https://youtu.be/8AB-Yu6yB_w?t=323) white pockets linger in hollows. The recording cannot establish the origin of individual bubbles. For the smaller bursts on exposed wet sand, the [1945 account of trapped air](https://doi.org/10.1306/D4269215-2B26-11D7-8648000102C1865D) links water entering beach sand to displaced pore air. The [2025 field study](https://doi.org/10.9753/icce.v38.currents.7) describes the exchange between runup and groundwater. These abstracts motivate using the infiltration history of each spot.

[Sparse outlets](../src/sand-vents.js) retain up to 4 mm of infiltrated depth as a proxy for trapped air while covered by over 3 mm of water. Below 1.8 mm the outlet can release a short bubble stream once. The last runoff and local slope steer the bubbles. Rewetting drowns them. This approximation uses the existing lit cluster draw and adds no groundwater solve.

### Retreat and breakup

The [stranded lip](../src/runup-edge.js) records the air present at the furthest crossing. Once the returning sheet clears the width of that strip, a wet point farther downhill can no longer keep it fresh. The [sand shader](../src/ground-shader.js) uses the local surface film, the grain pattern and the radius inferred from each cap's height and slope. As the film drains, exposed broad bubbles open sooner than small ones nestled in hollows. This is a visual approximation around the capillary length of water. The model does not resolve drainage between individual bubbles.

As the edge starts to retreat, the returning sheet can lift part of the strip once per crossing. The [transfer](../src/foam-trails.js) measures flow toward deeper water along the local depth gradient. This catches oblique backwash that a single survey axis can miss. The share depends on that speed relative to the shallow-water wave speed, the air retained at the furthest crossing and how readily the sand drains. There must still be wet, aerated water at pickup. On an oblique crossing two smaller groups can carry the same area along different paths. A [moving patch](../src/foam-trails.js) takes that share from the fixed rim and follows the current until its film breaks. A falling water level alone leaves the rim in place. The transfer tracks groups of bubbles and leaves the solver’s water and air unchanged.

The [return film](../src/return-film.js) keeps a link to the original sand coordinates. Each lifted group carries the distance it has moved from that crossing. Nearby groups stretch into short strands that tear when a gap dries, a rock intervenes or the current pulls them too far apart. The two axes of the repeating bubble patch are encoded as pairs of sine and cosine values, so filtering across a tile seam preserves the same cells. Their strength falls as the strand drains. The [water shader](../src/water.js) carries connected strands across the [larger openings](SWASH-INTERACTIONS.md#foam-between-waves) even at viewing distances where individual caps have become too small to resolve.

The two regions in the existing RGBA8 pool map occupy 410 KiB at the normal island resolution. The renderer uploads the old and new occupied rectangles and clears the last footprint on reset. The same map now carries connected foam from opposed currents and shear as well as the returning lip. A coherent patch uses one coordinate lookup, one cap sample and one lace sample. At a weak boundary the shader blends back to the underlying flow paths.

As an aerated sheet thins below 7.5 cm, some of its existing bubbles remain exposed. The [drifting film](../src/foam-drift.js) keeps the stronger of this coverage and the layer already on top. In still shallow water its half-life is about 1.7 s. Incoming transfers can accumulate below the visible threshold before rounding to a byte. A dry patch or 12 cm of overtaking water clears this layer. Look for gaps widening between the moving strands as the next lip arrives.

### Connected volume and drainage

The [breaking front](../src/breaking-front.js) keeps its original four parcels per active cell. Each half of a volume follows a surviving neighbour along the crest. The launch grid determines which parcels can be neighbours, so crossing sheets cannot weld together. The [vertex shader](../src/foam-clusters.js) contracts the common cross section as the ends stretch and transforms the lighting normal with the inverse transpose. Each volume and dome uses one 12-vertex, 20-triangle shell. Fine bubbles come from surface relief. A separated end rounds off when its neighbour lands or their link breaks.

In the shallow wake the stretching direction comes from the symmetric part of the local velocity gradient. Each connected marker carries a relative film thickness. It drains faster over permeable sand. Neighbouring films exchange liquid according to their thickness difference and local surface elevation, weighted by their areas. Extension and spreading can rupture a thin link permanently. The rates and rupture thresholds approximate unresolved motion. They affect optical tracers only. The shallow-water solver keeps its water, air and momentum budgets.

Each surviving link distributes coverage along a rounded strip. Integrating the squared falloff over its two ends and middle gives `πw²/3 + 16wL/15` for radius `w` and straight length `L`. Matching this to the original patch area narrows the strip as the flow stretches it. The water mesh lifts by at most 6 mm under the remaining foam, limited by the local air column. It takes the greater of that height and the fresh roll.

For a close view, one larger bubble per marked group has a persistent radius, strain and rupture state. These domes occupy unused instances after breaking parcels and trapped air. Their opacity rises between 0.8 and 2.5 pixels of projected diameter at the internal render resolution. The active lens controls visibility even during paused camera flight. Each instance adds two four-component vectors to the existing draw. Most cells still use the baked height field. Run `node tools/shore-bubbles.mjs` to regenerate it. The two highest nearby caps define a shared trough, and a third can hold a longer-lived junction. The shader samples this field on the moving web and the sand. Individual films do not solve refraction or exchange gas.

## What to check next

Keep the wave input, foam quantity and render scale fixed when comparing captures.

1. **Separate height from whiteness.** Give each visible group a low mound driven by local air and water supply. Within it, use curved caps for the larger resolved cells. A transparent centre can sit higher than a bright shared wall. Use height gradients for moving highlights and shading, wall thickness for scattering, and open gaps for clear water. Keep the silhouette on the existing lifted surface.
2. **Preserve the pattern when the lip stalls.** Carry cell centres with the existing flow paths. At maximum reach, freeze the stranded fraction’s coordinates, size and age at the [measured crossing](../src/runup-edge.js). Let the rest move back with the current. Transfer coverage once so the two layers cannot double the brightness or widen the rim.
3. **Drain from inside the web.** Let neighbouring openings join as their shared walls fail. Keep a few rounded beads at junctions and in sheltered clusters. Thin and lower each cluster as it loses air. Keep its highlights responsive to the camera until it vanishes.
4. **Limit the cost.** Check the overhead of close-up shading with the same pose and resolution on a phone. Reserve geometry for shapes that change the silhouette.

[Crest’s foam shader](https://github.com/wave-harmonic/crest/blob/03cad6837584918bfcc9c8cb54b8888b987178cc/crest/Assets/Crest/Crest/Shaders/OceanFoam.hlsl#L124-L144) shows how neighbouring samples produce a foam lighting normal. [GPU Gems 2, chapter 8](https://developer.nvidia.com/gpugems/gpugems2/part-i-geometric-complexity/chapter-8-pixel-displacement-mapping-distance-functions) explains view-dependent displacement. These are implementation references for Anua. Neither establishes how St-laurent rendered his bubbles.

## Acceptance shot

Use one short, normal-speed close-up at a shallow angle with a pebble in frame. Match camera, sun, simulation time and render scale. Track one group through the turn. Its highlights should roll across curved cells, its web should stretch seaward, and a few bubbles should remain fixed on the wet sand as clear gaps grow. Reject a texture swap, an expanding stamp, a straight white line or a second ghost edge. Keep the creator’s footage external to the game and repository.

For a repeatable comparison with v0.123, use the western cove at noon, camera `[x, y, z, yaw, pitch] = [-4.655, 0.955, -0.425, -0.65, -0.96]`. Warm the water from 1.30 s at 30 Hz, then advance from 3.17 s at 24 Hz and record every other step for 3.5 s. Use 512 × 288, 100% scale, Balanced effects and Adaptive reflections. On v0.123 the front becomes a thin broken stripe and the stone loses much of its foam early. Compare the advancing edge, the pause beside the stone and the arrival from the upper right.
