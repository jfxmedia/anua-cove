# Where a calm cove should move fastest

**Start at the west rock gap.** Keep the offshore swell, let streaks race through the opening and leave clear water in the sheltered hollow. On the sand, look for a short, broken seam where incoming water meets the retreating sheet. A patch of foam should survive the reversal long enough to show which way the water went.

This is an offline study of the [v0.052 source](https://github.com/jfxmedia/anua-cove/tree/5aefbd1880950be84a251572ef715d00ecb8bc80). The [implementation notes](#rendered-water) cover the changes made after this study.

## Watch the motion

Start with [Day at the Beach and the shore foam standard](SHORE-WATER-REFERENCE.md). The field clips below give additional evidence for individual behaviours.

| Reference and clip time | What to look for | Direction for Anua |
| --- | --- | --- |
| [Tropical beach landscape, Thailand · Mixkit](https://mixkit.co/free-stock-video/tropical-beach-landscape-7060/) · 00:21–00:28 | A white patch runs up the left slab. Wash on the right swells later. The deeper blue gap between them stays mostly clear. | Stagger the two sides of an obstacle. Let pockets clear between impacts. |
| [Beach in Thailand · Atlantic Ambience](https://www.pexels.com/video/beach-in-thailand-7356537/) · 00:02–00:05 | The leading edge scallops and the darker strip of wet beach changes width along the shore. People move very quickly in this sequence. | Use the shape and wet footprint only. The playback speed is unsuitable for timing. |
| [Waves on sand · Nirjhar Basak](https://www.pexels.com/video/tranquil-ocean-waves-on-sandy-beach-35102235/) · 00:03–00:08 and 00:10.7–00:14.7 | Clear windows open in the sheet. A new crest crumbles in sections while old foam drains toward it, leaving thin fingers on the sand. | Give the breaking front and the older foam independent motion. |
| [Gentle waves on Tulum beach · Mixkit](https://mixkit.co/free-stock-video/gentle-waves-on-tulum-beach-25292/) · 00:25.2–00:26.5 | From the front, a small patch of froth expands sideways and downward. The adjacent green face still transmits light. | Let sections of the same crest turn over at different times. |
| [Tropical beach with calm waves · Mixkit](https://mixkit.co/free-stock-video/tropical-beach-with-calm-waves-16498/) · 00:04.9–00:06.7 | Viewed from above the beach, the start of the break travels along the shore. The water behind the fold stays raised. | Preserve a trailing shoulder and the drawdown between crests. |
| [Beach shore with foamy waves arriving · Mixkit](https://mixkit.co/free-stock-video/beach-shore-with-foamy-waves-arriving-51481/) · 00:05.8–00:07.1 | In the oblique close-up a thin glassy lip splits into strands around 00:06.2. A much wider white patch follows over the next half second. | Release a connected sheet at the lip. Let it thin and tear as particles separate, then scatter light at impact. |
| [Bubbles on wet sand · K](https://www.pexels.com/video/a-close-up-of-a-wet-sand-with-bubbles-19923967/) · 00:00.6–00:07.5 | In close-up, bright arcs catch the light on larger clear bubbles. Smaller bubbles crowd the spaces between them. The wet grains reappear in patches. | Keep stranded foam fixed to the grains. Use the packed dome normals and wall thickness from `node tools/shore-bubbles.mjs` for the last foamy edge. |
| [Sun reflections and gentle waves · Mixkit](https://mixkit.co/free-stock-video/sun-reflections-and-gentle-waves-in-the-beach-25163/) · 00:03.1–00:04.4 | At a low angle in backlight the small rim glints before it spills. Portions of the edge remain clear beside the whitewater. | Keep clear water reflective and allow gaps in the foam. |
| [Rocky shore · Peggy Anke](https://www.pexels.com/video/breaking-waves-on-a-rocky-shore-11167093/) · 00:01.4–00:03.4 | A localized fan of drops clears the foreground rock around 00:02.4. The face is wet and the spray nearly gone a second later. | Use the timing of the stronger hits and the draining skin. |

The first two clips are identified as Thailand by their publishers. The last two are detail references for more energetic events. All times are clip positions. There is no calibrated distance or clock for estimating speeds from these shots.

## Crossings and sand pickup

In [the incoming sheet at 00:05–00:11](https://mixkit.co/free-stock-video/beach-shore-with-foamy-waves-arriving-51481/) the compact white edge spreads into islands of foam separated by open water. [The stronger breaking shore at 00:03–00:08](https://mixkit.co/free-stock-video/sea-waves-reaching-the-beach-sand-35094/) shows a warmer, cloudier band close to the bed. Color alone cannot identify suspended sand. [Swash zone dynamics](https://www.coastalwiki.org/wiki/Swash_zone_dynamics) describes pickup by the collapsing bore and local shear, transport in the uprush and renewed pickup in fast backwash. [Swash](https://www.coastalwiki.org/wiki/Swash) discusses settling and infiltration.

[Surf contact](../src/surf-contact.js) samples the completed velocity and depth fields on both coastal surveys. Rising water with converging wet neighbors can fold at an angle or head-on. A fast parallel current, a rotating eddy and a dry gap do not qualify. A strong impact can lift two ribbons of water and entrain bubbles. This responds to motion resolved by the shore simulation and leaves the source wave heights and momentum unchanged.

When a fresh fold traps air, a short fringe of froth spreads along the collision line. Its projected width is capped at 11 cm, a visual tuning choice. Only wet neighbors receive it. The fringe travels and drains with the existing foam.

Gentle meetings can raise a clear ridge before they entrain air. Compare the previous and current lift at the same world location. Feed only the increase to the [ripple grid](../src/wavelets.js) as a narrow crest with a trough on either side. The input per segment is capped at 12 mm and 26% of the water depth. These are tuning limits on visual displacement. The grid propagates the disturbance at a depth-dependent speed, allowing it to split, intersect other waves and fade.

A 15 m square around the player carries sand and foam independently. With no new source the concentration falls to about 37% after 0.19 s for sand and 0.52 s for the collision foam. These are visual tuning values. They do not measure individual grain velocities or sediment mass. The water shader colors the transmitted light below the foam and suppresses unresolved specks. The fields share the blue and alpha channels above the sand tile with nighttime flashes in red and green, so the sampler count stays fixed.

## A wave in the existing game simulation

The [inlet](TIDE-POOL.md) and [sand](ROLLERS.md) already have a depth-averaged, finite-volume solver with a mobile foam tracer. These are fixed cells in that model. Positive Z points inland here.

| Simulation time | Observation |
| --- | --- |
| 18.50 s | A 3.6 cm sheet races over the ledge at 1.259 m/s. The gap is still draining seaward at 0.238 m/s along Z. |
| 19.20 s | Speed is 0.956 m/s in the gap and 0.055 m/s in the hollow about a metre away. The gap carries 0.590 foam concentration and the hollow rounds to zero. |
| 19.67 s | The hollow has responded. Water moves at 0.335 m/s there with just 0.017 foam concentration. Clear water needs visible moving highlights too. |
| 20.57 s | On sand, 29 cells simultaneously meet the opposing-flow test below. The sill probe still reads −0.160 m/s along Z. |
| 21.00 → 23.00 s | At the sill, shoreward velocity changes from +1.533 to −0.543 m/s. Tracer concentration falls from 0.655 to 0.227. Follow the surviving flecks back down the slope. |

### Can the material tell when two flows meet?

[Whitewater generation](../src/tide-pool.js) includes compression, curl and speed relative to shallow-wave speed. Its fresh source fades to zero when center speed falls to 0.12 m/s. Two fast flows can produce a slow center. The [impact channel](../native/shore.cpp) also uses reversal at the same cell over time, shear and rock contact. A spatial meeting can precede a local reversal.

For a simple diagnostic, take three adjacent cells along Z. Require all three to be fully inside the local solve and deeper than 1 cm. The seaward neighbor must flow inland faster than 0.10 m/s and the inland neighbor seaward faster than 0.10 m/s. Call the two cues weak when **both** packed impact and packed shear are below 0.10 on a 0–1 scale. This ignores lateral collisions and can include water diverted sideways. One event spans many correlated samples.

| Cell samples over 36 s | West pool | Sand |
| --- | ---: | ---: |
| Wet center cells across all frames | 676,660 | 256,373 |
| Opposing flows with both cues weak | 837 / 2,367 (35%) | 911 / 1,525 (60%) |
| Same test on current-map refreshes only | 399 / 1,180 (34%) | 438 / 766 (57%) |
| Same test when center speed ≤ 0.12 m/s | 516 / 693 (74%) | 312 / 350 (89%) |
| Same test with both approach speeds > 0.20 m/s | 86 / 825 (10%) | 244 / 576 (42%) |

These thresholds are diagnostic choices. Existing tracer, rafts, lighting and spray can still show a break. The table measures two inputs before texture filtering and shading. Only 48 of 933,033 wet samples had a velocity component outside the current texture's representable range. Keep its precision for the first experiment.

## Experiments in priority order

1. **Show where the current goes.** [Tsakiris, chapter 3, figure 3.8 and chapter 6](https://doi.org/10.17077/etd.005711) measured acceleration at a boulder's flanks and different wakes as submergence changed. Transfer that pattern cautiously from a steady stream. Let fast tangential flow stretch highlights along the sides, lose speed against the upstream face and turn downstream only where the solver does. For a moving object use velocity relative to the object at contact. Retain the existing [wake inputs](WAKES.md). Avoid a permanent white outline or scripted whirlpool.

   In [water.js](../src/water.js), the two-phase texture offset uses 0.68 times the supplied velocity under steady flow. The fine cellular pattern has chop offsets but no direct current term. [Foam trails](../src/foam-trails.js) already travel with the model. Compare one variant that ties the fine pattern to moving rafts and shifts an existing near-water normal sample along the flow. Leave offshore chop and spring shading alone. Check for sliding, phase pulses and stretching during reversal. [Vlachos's flow-map talk](https://cdn.cloudflare.steamstatic.com/apps/valve/2010/siggraph2010_vlachos_waterflow.pdf) demonstrates the reset artifact and phase staggering.

2. **Let a crest spill in pieces.** [Deng et al., figures 5–6](https://doi.org/10.3389/fmars.2022.956379) measured rapid initial uprush, slowing at maximum reach and an accelerating retreat. [Chen and Kikkert, figures 3–5](https://journals.tdl.org/icce/index.php/icce/article/download/7626/pdf_843) distinguish one bore catching another from a strong collision with backwash. A following crest can merge. Opposing flow can delay the front and throw a narrow ridge of air across it. Keep the [wave arrival field](../src/surf.js) and let neighboring segments break at different times.

   The [offline trial](../tools/swash-interactions.mjs) multiplies three smooth ramps using the weaker approach speed (0.10–0.32 m/s), local depth increase (0.015–0.16 m/s) and depth (1–3.5 cm). Multiply the result by 0.65. It beats both cues by over 0.10 in **704 west and 596 sand samples**, about 0.14% of wet samples overall. This measures selectivity only. Try it as a brief optical accent with the existing shear data, isolated from momentum, foam mass and gameplay. Rotate the test into the local front direction before expanding beyond this beach. Inspect sideways escape, dry ledges and normally draining water for false breaks.

3. **Make bubbles age together in small patches.** [Callaghan et al., figure 1](https://doi.org/10.1002/2016GL071226) relate the growth and decay of visible foam to air entrainment and plume depth. [Their companion experiment](https://doi.org/10.1002/2017JC012809) shows that surface chemistry can change persistence after the peak. [Néel and Deike's abstract](https://doi.org/10.1017/jfm.2021.272) describes coalescence, rafts and bursting. Use the sequence as guidance. Oceanic whitecap lifetimes do not calibrate this beach.

   The basin tracer already decays with a half-life of about 0.86 seconds in the absence of transport and new sources. Keep its motion and let a dense, slightly translucent patch form just behind a spilling lip. Open connected holes as it drains, let small clusters collapse at different times and leave a few streaks carried by the return flow. Use existing raft age and a persistent patch seed. Test storing strength-weighted youth beside density in an unused channel of the raft region, reading both in the same filtered fetch. The 3.125 cm raft texels represent groups. Resolve fine rims only where large enough on screen, blending to coverage at distance. [Fujisawa et al.](https://doi.org/10.2197/ipsjjip.25.486) describe a related split between shallow motion and local 3D splashes.

## Rendered water

The WebGPU water material uses the coastal current field. In fast channels the two offset phases approach 99% of measured current speed under steady flow. In sheltered areas the highlights relax. A wave facing away from the sun transmits a blue-green tint toward the eye when the crest rises between viewer and sun. Direct light and shadow visibility limit this term. Air beneath the surface changes the water colour before reflection. White foam above it stays separate.

The existing pool atlas carries all four values for drifting groups of bubbles. Red holds coverage, green holds fresh coverage and blue and alpha encode the two outward slopes, weighted by coverage. This lets sunlit edges and shaded edges follow each group as its centre clears. Reusing the fine moving texture removes one fixed foam lookup. The shader needs no additional samplers or full-screen passes.

Every 1/30 second, the local solves check for opposing velocities across a rising, already wet cell. The optical seam fades with a 100 ms time constant and disappears in shallow film. The original experiment below only changed shading. The sand solver now also transfers water at the onset of strong compression, as described under [small collisions](#small-collisions-on-wet-sand-and-rock).

The 40-second replay above produced identical JSON with JavaScript and WebAssembly. In the 36 measured seconds, the packed cue exceeded both earlier inputs by more than 0.10 in **820 of 2,367** opposed samples at the rocks and **676 of 1,525** on the sand. The tool reports these as `visibleLift`. Those counts measure the input to shading, including short persistence. A single wave can contribute many samples.

In a paired Node 24 replay of the same 1,080 presentations, painting the two drift maps took a median 0.078 ms before and 0.137 ms after adding age and rim data. The two paths received the same groups, with 278 live groups at the median. The comparison alternated call order and checked coverage bytes every tenth frame. The physical shear and tracer arrays matched at each update. These are local CPU observations. Repeat the full coast walk on Android and PC to measure actual frame pacing.

### Last few centimetres on the sand

In [Waves on sand](https://www.pexels.com/video/tranquil-ocean-waves-on-sandy-beach-35102235/) at 2–4 s the incoming sheet has a rounded edge that advances in lobes. At 12.5–15 s, narrow wet streaks survive as the foam thins. Use the [measured change of velocity during run-up](https://doi.org/10.3389/fmars.2022.956379) to time the effect. The clip has no scale reference for the height of that edge.

The [swash profile](../src/swash-front.js) uses the component of the existing current pointing toward thinner water. It fades in from 0.10 to 0.41 m/s. Where wave data provides a rise rate, the shader also estimates how fast the wet edge travels by dividing that rate by the local depth gradient. This catches fronts that the coarse outer grid smooths away. The local solver supplies both current and rate of rise. The [rounded lip and collision ridge](SHORE-WATER-REFERENCE.md#when-sheets-meet-and-pull-apart) lift the surface mesh above the solved liquid level. The shader places the front of the roll at the interpolated wet edge. The visible water column places the tip. Bed depth prevents submerged objects in deeper water from drawing their own edges.

The advancing roll concentrates bubbles according to the estimated discharge per metre of front. The shader extrapolates the water depth 6 cm back into the sheet from the local gradient and multiplies it by the speed toward thinner water. The [bubble generator](../tools/shore-bubbles.mjs) packs cap slopes, height and persistence into a [shared array layer](WEBGPU.md#texture-capacity). Both flow paths carry those channels together. The contribution from advancing water drops to zero when the sheet stops.

At maximum reach, the [stranded rim](../src/runup-edge.js) retains the position of the wet-to-dry crossing. Its width is the smaller of the depth at the last wet sample and the narrowest rolling lip depth, divided by the local depth gradient, up to 6 cm. The two shore samples encode position by their ratio and width by their sum. The ground shader draws bubbles only on the water side of that crossing. As the trapped air drains, the strip narrows toward this same point.

The interpolated bed slope keeps the tip smooth across triangle edges. As the water recedes, the surface foam stretches with local changes in velocity. The wet sand loses its gloss along drainage tracks while the porous solver lowers the mesh to 12 mm below the bed. Starting the fade at 12 mm would hide it throughout the fully solved patch.

In [Gentle waves on Tulum beach](https://mixkit.co/free-stock-video/gentle-waves-on-tulum-beach-25292/) at 1–5 s, only part of a small crest spills at once. In the sand close-up, froth gathers along the advancing rim while gaps open behind it. The shader uses the moving foam texture and local aeration to vary the width and density of that rim. [Hwang, section 1](https://arxiv.org/abs/1906.11202) reviews the concentration of entrained air volume around millimetre radii. At eye height most of that detail blends into white film. Only larger surface bubbles get individual rims, translucent centres and separate burst times. Their sizes are visual choices. The new bubbles fade with the advancing edge while the existing foam tracer can drift back out.

The [water material](../src/water.js) uses the same transported clumps for foam coverage and fragmentation. The advancing face transmits light through clear water. Only the measured breaking, shear, air and contact fields supply whitewater. A crest passing the camera no longer scrolls a separate texture over the film.

The incoming wave train supplies the offshore boundary. The west pool and the sandy beach each relax to the incident sea around their edges. The old join at X −3.75 ran through open sand. As the sea drew down it could erase water in the middle of an advancing bore. The [shared edge](../src/wave-layout.js) now runs at X −5.625 under the western rocks. Both sides of the exposed fan use one solved surface for rendering, forces, transport and wetting.

Check at X −5.155, Z 0.775, yaw −0.632, pitch −0.61 in portrait. From 3.17 to 4.63 seconds follow the water behind the small stones. For the stronger set, compare the rise at X −3.70 and −2.95, Z −0.797 at about 19 seconds. The [regression](../tests/rollers.test.mjs) also checks that the middle stays wet on both grid spacings. Allow the wave to bend around shallows and break unevenly.

The [WebGPU check](../tools/swash-front-check.mjs) runs the profile at 1 mm intervals in a test-only compute pass. It checks that dense bubbles peak ahead of the roll, change over time and clear on retreat. For a visual check, face seaward at X −1.69, Z 1.90, pitch −0.93 radians at 09:42. Advance from reset at 30 Hz. Compare the incoming edge at 2.13 s, the slowing wave at 2.67 s and the retreat at 3.07 s. Check the same wave from the side for angular seams and lingering bright lines.

### Collision sheets and contact foam

Watch the glassy shoulder in the [sand close-up](https://mixkit.co/free-stock-video/beach-shore-with-foamy-waves-arriving-51481/) and the brief jet above the [rock](https://www.pexels.com/video/breaking-waves-on-a-rocky-shore-11167093/). The [rock film](../src/rock-sheets.js) follows the scanned surface. The [shared material](../src/impact-sheets.js) shades both rock films and opposing water currents. A lone incoming crest launches neither a timed curl nor a second pair of jets.

The [Codrops fluid study](https://tympanus.net/codrops/2025/02/26/webgpu-fluid-simulations-high-performance-real-time-rendering/), [Gelatin](https://github.com/IanCadle/Gelatin) and [Ultra Water](https://github.com/IanCadle/gelatin-ultra-water-native) informed the particle budget. The local FLIP/APIC solver retains 24 patch histories. Desktops and handhelds on Full effects can dispatch all 24 visible patches of 96 connected vertices. Reduced handheld effects and the device fallback cap dispatches at 16. The compute pass writes position, film and triangle indices.

Both flows must close on the moving seam. The [WebGPU probe](../tools/breaker-check.mjs) checks 120 connected faces, 112 after a single split and zero after submersion. These patches follow local pressure and gravity. They do not exchange water volume with the shallow-water grid.

Impact bubbles plunge briefly, drift and rise. Larger bubbles reaching open water add a small air-only mark at their final position. At most 24 such marks wait for the next wake tick, separately from the pressure impulses. On the beach, the foam and bubble rims follow the same pair of current paths. Look for larger clear gaps between the clumps as the water drains.

### Raised foam banks

In the close-up of the [foam on wet sand](https://unsplash.com/photos/a-close-up-of-a-wave-on-a-beach-M7dCJkEL9n0), a rounded lip catches many separate points of light over a continuous pale surface. Follow the larger groups near the stone at 2:08–2:11 in [Olivier's footage](SHORE-WATER-REFERENCE.md). Keep the fine perimeter distinct. [Meta Meow’s rendering study](https://www.metameow.com/research/articles/approaches-to-realtime-foam-rendering/) separates light on each film from scatter below it. In Cove the two fixed bubble sizes share the same current. Only the lighting of the water surface uses the broader domes. The base film still decides where the sand is visible. The raised parcels blend fine walls and larger caps according to their packing and slope.

[Surface parcels](../src/foam-bank.js) use the same 30 Hz step on fixed sand, the moving beach and the western rock pool. A rising fold entrains air. Incoming water can also sweep existing air into the lip or compress it at a wall. The volume fractions, distances and drainage rates are estimates for this secondary layer. Each parcel represents a group of bubbles. Its air and liquid describe the structure of the froth and never take additional volume from the depth solver or push the player.

A local search sums neighboring volumes with a normalized radial kernel to estimate height. A wet bridge draws separated parcels together, crowded parcels repel, and relative velocity damps the motion. Head differences move liquid downhill. The layer drains and loses air more quickly as it dries. An exposed wall blocks normal travel until overtopped. The [shared mesh](../src/foam-clusters.js) draws overlapping caps with that height, local shading from taller neighbors and translucent bubble walls. The thickness shown on screen saturates with height. The high mark on exposed sand remains a separate path.

When the current separates from a slower wet edge, [foam drift](../src/foam-drift.js) passes the newly stretched fraction to [foam trails](../src/foam-trails.js). A strong separating current can also draw out a packed patch away from rocks. Linked groups of four markers follow the local velocity. The root resists slip until it drains or flushes free. The [shared mesh](../src/breaking-front.js) draws a narrowing neck between surviving caps. A broken link releases tension and cannot rejoin on reversal. The markers describe existing foam without extracting more air from the water column.

Opposing currents and flow into an exposed rock can divert a fraction of the forming bank into flight. The impact strength and rate of rise set the launch probability. Gravity returns those parcels to the moving surface. Hitting dry stone or sand ends the flight. Ordinary flow along a wall supplies no launch energy.

This borrows the surface constraint from [Guided Bubbles and Wet Foam (2022)](https://alexey.stomakhin.com/research/whitewater.html). [Foam drainage experiments (2002)](https://pubmed.ncbi.nlm.nih.gov/11863979/) motivate tracking the liquid separately. [Foam around an obstacle (2007)](https://arxiv.org/abs/physics/0606170) motivates separating deformation from loss of contact. The grip, tension and launch coefficients are visual estimates. The method approximates groups of bubbles and omits individual gas diffusion and two-way coupling to the bulk water.

Use the `peel` shot to compare the bank at the stone with the thinning film behind it. During a reversal the bank should move and release. Check for gaps between lobes, a fully cleared bed after drainage, and no row of equal-sized caps. The WebGPU check replays two seconds at 30 and 60 updates per second under Balanced and Full, then compares the parcel state, water depth and air field before drawing.

[Airborne sheets at rocks](../src/rock-webs.js) sample incoming normal velocity, rise, wet depth and the scanned crest across the face. The attached sheet has its own rearm time. The free film can keep forming for as long as the flow supplies it. Reversing and glancing flows should leave wet stone without a repeated burst. Footfalls, stone entries and drainage retain their separate paths.

[Wall-impact experiments](https://pmc.ncbi.nlm.nih.gov/articles/PMC5095444/) show the rising film splitting into ligaments and drops. [Work on breaking waves](https://pubs.aip.org/aip/pof/article-abstract/38/9/092120/3404798/Millimeter-scale-splash-droplet-generation-and) also identifies sheet rupture and pinch-off as separate sources of droplets. In Cove, a 60 Hz secondary calculation estimates the thin fraction of the flow that can clear the ledge. The local Weber number compares inertia and surface tension. Neighboring parcels share tension while their sheet stretches. The [Taylor–Culick retraction speed](https://www.cambridge.org/core/journals/journal-of-fluid-mechanics/article/taylorculick-retractions-and-the-influence-of-the-surroundings/8F245EC9BB4BC42D887271686136D59A) supplies a speed scale for breakup. The separation threshold and energy partition are modeling choices. They are not measurements from the footage.

The film loses volume when drops detach. Gravity returns them to the moving waterline, sand or scanned stone. Rock contact adds to wetness and water contact returns air. As with the attached film, the shallow solver retains its bulk water volume. Up to 32 patches share the existing impact material and draw, with separate storage for the twelve climbing sheets. The [tide-pool clusters](../src/foam-clusters.js) thin as they rise and follow their links. The [impact shader](../src/impact-sheets.js) opens the gaps in the opposing sheets too.

Use the `strike` and `shelf` shots to follow the low western ledge near the boat and the eastern pool gap. Check the approach, the first separate strands at the top, the landing and the clear water after each hit. The shot clocks select the camera replay only.

### Water under the sand

After a wave retreats, the skin over saturated sand stays shiny longer. A second sheet can travel farther over it. [Field observations and modelling at Cape Henlopen](https://doi.org/10.1002/2017WR021248) link available pore space to infiltration. [Transparent-sand experiments](https://doi.org/10.1029/2024JC021293) show how the wetting front and water table meet. Neither supplies a soil calibration for the island.

The fixed beach and moving survey share [SandWater](../src/sand-water.js). As in [Daedala's groundwater solve](https://github.com/metavert-io/daedala/blob/v0.1.6/src/solvers/wetsand.js#L183-L228), intake removes surface water and fills a finite store. Every 30 Hz step moves water between connected sand cells according to the difference in hydraulic head. Each face has equal and opposite transfers. Stones block them. Water can seep back through a thinning sheet only when pressure below the bed exceeds the weight of the water above. Clear seepage dilutes horizontal velocity and air concentration while preserving momentum and the amount of air.

The 20% drainable fraction, 28 cm conducting layer and 18 s drainage time are tuning choices. The deeper loss represents water leaving the shallow layer. The grid tracks no sediment motion. For a fixed survey, net `stats.infiltrated` equals water still in the bed plus `stats.percolated`. Add `stats.exfiltrated` to net intake for gross intake. For moving windows, add `stats.groundExchange` to net intake to account for the stored water crossing the window boundary. Only actual intake can charge [sand vents](../src/sand-vents.js). Both wet-sand maps use pore fill to retain the existing sheen without feeding it back into the water solve.

### Small collisions on wet sand and rock

Watch the [clear tropical shallows](https://www.pexels.com/video/a-beach-with-clear-water-and-blue-sky-27554111/) from 0 to 2 seconds. A clear ripple crosses old foam strands before sections of its lip fall into the wash. The [side view](https://www.pexels.com/video/crashing-waves-on-the-seashore-8950663/) at 2–5 seconds shows the break moving along the shore. In the [boulder gap](https://www.pexels.com/video/a-beach-waves-in-the-middle-of-boulders-9116189/) at 2–5 seconds, the white patch starts between the rocks and spreads out over the sand.

Use David Pickup’s [19-second beach clip](https://www.pexels.com/video/crystal-clear-beach-waves-gently-washing-ashore-31719916/) for small-wave timing. Below the submerged rock the first clear swell tips into a bright rim at 3–4 s. The next edge breaks in sections and leaves strands at 6–8 s. The third barely whitens at 10–12 s while the rock stays visible. In [a low side view](https://www.pexels.com/video/tranquil-ocean-waves-lapping-at-sandy-beach-40033235/) at 4–6.4 seconds, the smooth lip becomes a cluster of low, uneven splashes. The [tropical rock shelf](https://www.pexels.com/video/tranquil-beach-waves-in-tropical-setting-35599570/) at 7–15 seconds shows a stronger strike, separate jets and white strands draining over exposed stone.

In the [Hawaii shoreline footage](https://www.pexels.com/video/beach-waves-rushing-to-the-shore-9098007/) at 11–14 seconds, a narrow rim appears in sections while the shallow water behind it stays transparent. In the [low close-up](https://www.pexels.com/video/peaceful-ocean-waves-on-sandy-beach-40033236/) at 1.8–3.6 seconds, uneven lobes fold over one another and separate into beads. Use the latter for shape only. The location and recording speed are unverified. In [clear water over rocks](https://www.pexels.com/video/tranquil-beach-waves-gently-hitting-shore-36081795/) at 1–6 seconds, submerged stones stay visible as a thin broken edge comes ashore.

For two wet, opposing currents, the harmonic mean of their inward speeds sets the compression cue. Estimate drift along the collision normal by balancing the two incoming momentum fluxes in the moving frame. This drift locates the pinch at the base of the sheets. Probes within 34 cm share a burst. At a rock, use a wet neighbour outside the deflected flow and measure depth over the local bed. The scanned rock sheet still follows the actual surface profile.

On sand, record the first strong compression before moving any columns. Reject dry neighbours, blocked diagonals and tangential shear. The [column transfer](../src/swash-roller.js) takes water, horizontal momentum and tracer from each side in proportion to the arriving discharge. The available surface drop and kinetic energy lost to mixing bound the rise, with an additional 32 mm cap per transfer. The ordinary pressure flux releases this short ridge. View distance has no role in this step.

The two measured inward speeds, tangential flow, drift and rise feed the [local particle solver](../gpu/breaker-kernel.js). Two sheets each have three rows of 16 connected vertices on a shared pressure grid. Both skins follow the moving surface and tear under stretch. The renderer thins distant sheets by projected width. There is no particle readback in play.

The [shallow solver](../src/shallow-water.js) reduces bed drag during rapid wetting below 55 mm depth. [Surface drift](../src/foam-drift.js) transports additional air between wet neighbours with the current, up to 24% above the depth mean in fast, thin water. The measured flow also moves the bubble groups and the two foam texture paths. As the sheet slows, the extra drift subsides and the film can reverse with the drainage.

For a repeatable check, sample the western sand grid at 30 Hz for 600 frames starting at 1.3 s, with the observer at (−2.28, 0.82). Use the full island geometry and omit spray feedback. Count local maxima in surface elevation across the three cells along z at recorded strikes with −2.7 < x < 1.25, −2 < z < 0.82, normal z above 0.9 and both neighbours deeper than 1 cm approaching each other above 0.1 m/s. The v0.096 replay had 0 peaks in 462 samples. With the transfer, 213 of 418 had a peak immediately and 147 still had one at the end of that display step. A wave can contribute several samples. These counts describe the grid before shading.

At the rocks, [climbing sheets](../src/rock-sheets.js) and [rolling bubbles](../src/breaking-front.js) follow the impact. The basin seeds small rafts along the strike and advects them with its existing tracer. The old eight arches per contact folded over themselves and exposed triangle tips in the gaps between the rocks. The separate draw has been removed.

Check the western beach at (−2.93, 0.68), yaw −0.55, pitch −0.72 from 2.4 to 3.9 seconds. At (−8.06, −1.19), yaw 0.92, pitch −0.78, watch the rock gap from 2.5 to 3.4 seconds. Check for separated bursts, clear water between them and drainage after the wave passes.

### Quiet rock contacts

Look across the stream from (8.24, 4.41), yaw 1.57, pitch −1.015. Follow the dark pebble at (7.36, 4.39) as the leaves pass. The surface should remain clear between real impacts. Check the western gap above for the opposite case, where a rising wave climbs the rock and drains back.

The [contact signal](../src/rock-contact.js) records local rise in metres per second. Rock sheets, forced ripples and new air from channel shear start at 0.035 m/s and reach full strength at 0.11 m/s. A sheet can launch again once the rise drops below 0.018 m/s and the previous sheet clears. These are visual tuning thresholds. The current still transports existing foam, the spring vent still releases bubbles and direct impacts can still disturb calm water.

### One incoming crest

Watch the sand below the submerged rock at 3–5 seconds in [David Pickup's shoreline clip](https://www.pexels.com/video/crystal-clear-beach-waves-gently-washing-ashore-31719916/). One edge rolls over, runs up the beach and thins into strands. The next break spreads unevenly at 6–8 seconds. The smaller ripple at 10–12 seconds leaves much of the sand visible.

The ordinary wave train and a large set used to add their heights and rates of rise. At X −1.7, Z −1.95 one press at 38 seconds produced two peaks at 41.23 and 42.18 seconds. [The set](../src/sets.js) now takes over the local train during its passage. A smooth transition on each shoulder uses the set's travel time and includes the change in rise as the ordinary waves resume. Wind ripples and water already moving across the beach retain their own motion. On exposed sand the remaining water depth limits the crest signal.

The wave control admits one large pulse for its 12-second lifetime. Repeated input cannot add height, move the source, or launch another pulse on expiry. The pulse rises through a 0.85-second handoff. Small waves continue outside its footprint.

The offshore chart estimates how far the tall crest has broken from the local depth. The 56 cm pulse starts spreading over the outer shelf in roughly half a metre of water. Previously it held almost its full height over the boundary while the shallow solver already carried water towards the beach. The [inlet](../src/beach-flow.js) limits the admitted rise to about 0.78 times the resting depth. For a positive bore, mass and momentum balance across a moving jump into still water determine the incident velocity. Drawdown uses the shallow-water expansion relation. These are boundary approximations. Inside the grid the existing current, rocks, sand and water depth determine how the front advances, collides and retreats.

To check the handoff, [sample the western shelf](../tests/big-wave.test.mjs) across the transition from Z −4.5 to −3.7 after the water reaches Z −3.45. A second steep face at the boundary should disappear. Water can still pile up at the boulder or rise where opposing currents meet.

Compare at player height at X 0.40, Z 0.83, yaw 0.53 and pitch −0.72 from 2.92 to 5.82 seconds at noon. Check the advancing edge, the clear gaps behind it, and the reversal before the next arrival. On the outer shelf a lip can leave a grid cell before it finishes curling. Once a detached tip has enough kinetic energy for a full splash, follow its fall until it touches the moving surface.

### A breaking crest over backwash

In the [real beach footage](https://www.pexels.com/video/crystal-clear-beach-waves-gently-washing-ashore-31719916/) at 3–4 seconds the edge crumbles and moves ahead of the draining film. [Zicore’s Swash study](https://github.com/Zicore/swash/blob/a49e83740b885503ba84bf5257f8000ecdcfe8ed/docs/notes/look-targets.md#L303-L315) describes how a roller can carry newly formed foam against the mean current.

The sand and roaming basins estimate the direction from the free surface on both sides of a rising, wet compression. The shallow-water jump speed relative to the higher side is `sqrt(g h₂ (h₁ + h₂) / (2 h₁))`, where the depth ahead, h₂, is estimated at the upstream bed elevation. Add the incoming normal current and retain the local sideways current. Opposing crests pool their coverage and average their velocities. The surface layer spreads across wet faces and decays over 170 ms. That time and the 1.65 m/s speed cap are visual tuning values.

The [roller](../src/swash-roller.js) moves the two foam patterns, new rafts and the upper rows of a collision sheet. Older rafts lose this extra motion by 360 ms. The water mesh lifts at the crest using the same packed surface signal that shades the foam. Buoyancy and underwater air transport still follow the shallow-water solve.

After the solve, the roller reconstructs the visible face across converging wet neighbours. Each rising, breaking cell gives up at most 16% of the surface drop per forward face, capped by the available water and 6.3 mm. The receiving cell gains the same amount. A thin return flow contributes at most twice its depth in velocity head. Solid, dry and partly blended cells are excluded. Lighting follows the signed shift and exposed caps sample it at their centres. The two bands below the spring's packed drift fields only upload rows that need drawing or clearing. This preserves the water volume and the number of impact events.

[Swash's breaking front](https://github.com/Zicore/swash/blob/339d120f44c268ef43c3d9b30b94b7cc63fcadc8/src/sim/surf.wgsl#L675-L751) and [spray](https://github.com/Zicore/swash/blob/339d120f44c268ef43c3d9b30b94b7cc63fcadc8/src/render/spray/sim.wgsl#L684-L705) share the motion of the roller and the drop across the face. Anua's [breaking front](../src/breaking-front.js) samples every fresh compression before the spacing filter for impact events. A wet cell can eject four surface particles. Their launch speed relative to the roller scales with `sqrt(2 (g Δh + incoming × return))`, where Δh is the free-surface drop in metres and return is the opposing speed. The cap of 1.42 m/s and the distribution of the smaller eddies are visual approximations.

When backwash meets the lip, the depths and normal speeds of both sheets set the speed of the contact line by balancing momentum flux. In that moving frame the low leading particles slow more than the higher ones. Up to 72% of the forward kinetic energy they lose turns into lift, still capped at 1.42 m/s. This lets the upper water overtake the foot of a small breaker. The fraction approximates unresolved mixing.

Adjacent sources from the same 30 Hz step share links. These track stretching and breakup. Rendering the triangles directly showed straight folds in the low beach view. In the [reference](https://www.pexels.com/video/crystal-clear-beach-waves-gently-washing-ashore-31719916/) at 3–4 s the bright edge separates into small rounded patches. Anua now draws [clusters of bubbles](../src/foam-clusters.js) at the moving particles. Each cluster turns with the speed difference across the layer. Opposing flow increases turnover and spreads particles sideways. The fine air cells move with their parent cluster.

Gravity brings the particles back into the moving water. Stretched links tear and their detached parcels retire immediately. A falling cluster that overtakes the water below can trap air. The local current carries it, including back toward the sea. The rise and lifetime of that air approximate bubbles smaller than the grid. It adds no further impulse or spray. The two beach grids, western rock pool and eastern channel share one instanced draw. Each grid keeps up to ten steps of 512 particles. The draw still accepts up to 5,120 airborne clusters and 384 returning pockets in total.

On the two beach grids, [trapped air](../src/breaking-front.js) remembers how fast the two sheets opposed each other at launch. At touchdown the downward speed and the slip along the crest set a short dip and sideways drift. The pocket turns as it resurfaces. These motions decay relative to the solved current. A landing without opposing flow skips the dip and extra drift.

In the [western pool and eastern channel](../src/cove-impact.js), the local water must be rising and the incoming flow must slow across a wet cell. The strongest compression can feed a cluster when two currents meet, a bore spills down a surface drop or a wave runs into an exposed rock. On impact the wall turns some speed outwards. Opposing sheets carry the bubbles at their momentum balance. The spring's freshwater fraction suppresses the launch in the clear upper channel. The height, speed and salinity thresholds approximate air entrainment. The extra particles leave the volume and freshwater solve alone.

Compare at standing height at noon from 2.22 to 3.14 s after the normal beach warmup. Look through the western gap from X −8.28, Z −0.27, yaw −0.32, pitch −0.78. Then try the stream mouth from X 4.86, Z 1.82, yaw −0.53, pitch −0.68. Look for separate bursts at the rocks and later along the approaching front. Check the eastern shelf at 5.62 s and the quiet pebble upstream during the same wave.

Check the low beach at noon at (−3.53, 0.48, −0.52), yaw −1.27 and pitch −0.27. Run from 1.3 s at 30 Hz, then from 2.05 s at 24 Hz. Watch 5.22–6.18 s for clear water ahead of the impact, turnover and separated bubbles on the return. For a wider view use (−2.48, 1.80, 0.74), yaw −0.58 and pitch −0.68.

For a low view at noon, step at 30 Hz from 1.3 s at (−1.95, −0.53), eye height 0.29 m, yaw −0.72 and pitch −0.39. Watch 2.8–2.93 s. Check that the front moves while gaps open behind it, then compare the larger run-up at (−2.48, 0.74) from 6.07–6.30 s. Watch for foam on dry ground and streaks that cross rocks.

A thin, fast backwash can feed the froth on an incoming lip. As in [Daedala's surf solver](https://github.com/metavert-io/daedala/blob/v0.1.6/src/solvers/surf.js#L127-L132), only the speed back into the face contributes velocity head. The [roller](../src/swash-roller.js) caps that head at twice the returning depth for both relief and foam. Foam takes a growing share between 4 and 12 mm of returning water so the last wet cells cannot flash white. Those distances are tuning for Cove. The contact speed and water transfer still use the actual depths.

After launch, drag relaxes the roller velocity toward the local current. The thinner the water and the stronger the opposing current, the faster the roller loses its lead. Some air spreads along the crest. The parcel positions vary in opposite pairs around the cell centre. Each triangle's share of film thins as the area it covers expands. The particle positions and their links affect the visible foam without adding water or momentum to the depth solver.

### Foam between waves

On sand only a fresh collision or a collapsing bore supplies new air. A spreading sheet loses bubbles as its area grows. The width of the surviving strands depends on the local concentration and thickness of the aerated water. The drag, drainage and breakup coefficients are approximations for this grid scale.

At 4–5 seconds in the [real beach footage](https://www.pexels.com/video/crystal-clear-beach-waves-gently-washing-ashore-31719916/), the dense white sheet opens into clear windows bounded by bright strands. Fragments are still moving as the next small wave rolls in. Watch the same phase at the western beach with `node tools/water-clip.mjs backwash`. The first 1.5 seconds overlap the end of the `shore` shot.

In the [reference](https://www.pexels.com/video/crystal-clear-beach-waves-gently-washing-ashore-31719916/) at 4–6 s, clear windows already open between strands as the sheet climbs the sand. In the simulation, adjacent [foam patches](../src/foam-trails.js) born in one collision stay linked while the moving water stretches them. Stretching narrows each patch at constant area. A dry or solid corner, depleted foam, a lost endpoint or excessive separation breaks the link permanently.

The [shallow solver](../src/tide-pool.js) supplies air concentration and an impact signal. In both beach grids the [surface shader](../src/water.js) estimates how much of that air can reach the surface. A fresh roller packs the film tightly. As it drains the same field opens progressively larger windows between the surviving knots. This applies during the climb as well as during backwash. Player wakes, rock impacts and freshwater still have their own sources.

The [one-metre patch](../tools/foam-lace.mjs) stores the order in which the film breaks in the alpha channel of `foam.png`. Regenerate it with `node tools/foam-lace.mjs`. Following the multiscale thickness idea in [Daedala's foam sheet](https://github.com/metavert-io/daedala/blob/v0.1.6/src/nodes/foam.js#L236-L252), the bake combines two networks of curved walls before ranking. The coarser network groups nearby openings. The finer one leaves bridges that thin and separate as air drains. Water and projected shadows follow the same moving pattern without a second texture.

The [bubble shader](../src/foam-relief.js) lets light scatter from bubbles behind a transparent cap in packed foam. Isolated films retain individual glints and clear centres. The same draining water exposes fine walls without cutting specks through the entire bank. Ranking the result into a near-normal distribution lets the shader blend two moving samples with a predictable spread, following the [Swash foam bake](https://github.com/Zicore/swash/blob/339d120f44c268ef43c3d9b30b94b7cc63fcadc8/src/render/foam/foamBake.wgsl#L202-L247). The same value drives coverage and the height used for lighting. Individual caps disappear by 9 mm per pixel. The larger pattern blends to average coverage between 12 and 62 mm per pixel.

At the wet edge, [FoamDrift](../src/foam-drift.js) extends only the two sampling paths into the first dry texel. This prevents bilinear filtering against zero displacement from drawing long streaks across the moving lip. The weights favour water approaching that texel and exclude rock. The solver leaves the cell dry. See [Swash's shoreline filtering](https://github.com/Zicore/swash/blob/339d120f44c268ef43c3d9b30b94b7cc63fcadc8/src/shaders/foam.wgsl#L1089-L1135).

Follow a strand into the next rising face. The shader estimates how quickly the water rises along the strand's path from the local rise plus the current dotted with the surface gradient. Where the face overtakes the film, the old pattern disappears from the surface while the air below still scatters light. New whitewater comes from the current break. The drifting texture needs actual coverage to produce a patch.

At a compression, the [foam patches](../src/foam-trails.js) lose the part of their drift that opposes the roller. As the lip passes over a patch, its pattern breaks up over the distance of its radius. This is an approximation of entrainment. The water keeps its bubble tracer. [Mist](../src/sea-haze.js) also tests against the water depth so a nearer swell can hide a puff behind it.

### The foot of a breaking wave

At 44.5–47.2 s in [the Tulum clip](https://mixkit.co/free-stock-video/gentle-waves-on-tulum-beach-25292/), a transparent shoulder starts to spill in short sections. The oblique [tropical beach view](https://mixkit.co/free-stock-video/tropical-beach-with-calm-waves-16498/) at 30.4–32.4 s shows a small break moving along a curved edge while the next roller stays clear. In the [close view of the sand](https://www.pexels.com/video/tranquil-ocean-waves-on-sandy-beach-35102235/) at 2–8 s, holes open through the moving foam. These clips establish the order of events. They do not measure depth or current speed.

On sand, estimate the water supporting the rising front from local depth and rise over 75 ms. Opposing wet currents can break at nearly zero centre speed. With little return flow, a bore needs a strong uphill compression to entrain air. The tracer travels with the water flux while the surface patches stretch and thin in the existing flow field.

At 11–13 s in the Tulum clip a foamy edge rolls over water that is already on the beach. Follow the leading edge of the transported foam as it moves ahead of the draining strands. Check at eye height at (−3.56, 1.10), yaw −0.60, pitch −0.73, from 2.9 to 3.33 seconds. Look for a second bright stripe sliding across an otherwise clear crest.

### Water piling up at a wall

The [boulder experiments](https://iro.uiowa.edu/esploro/outputs/doctoral/Turbulent-flow-patterns-around-variably-submerged/9984036791802771) describe upstream stagnation and recirculation downstream. The [dynamic pressure](https://www1.grc.nasa.gov/beginners-guide-to-aeronautics/bernoullis-equation/) of the incoming normal velocity gives a reference height of v²/(2g). Use a damped fraction of it at the scanned waterline, capped by the water column and 48 mm. These are visual tuning choices. This local displacement shares the existing wavelet grid and leaves the large-scale water budget and buoyancy model alone. Moving props use their velocity relative to the water to scale a balanced bow and trough. Fast, short-lived bubbles highlight the loaded face while older foam follows the current.

Run `node tools/wake-basin.mjs` for the controlled wall test. It samples the surface in millimetres on both sides, along the incoming flow, and one second after release. The shader probe also checks that the rim travels with a wave over 16 cm of standing water.

## Reproduce and evaluate

Run from the repository root after installing dependencies. Both runs produced identical JSON here.

```sh
mkdir -p captures
node tools/swash-interactions.mjs > captures/wasm.json
REFERENCE=1 node tools/swash-interactions.mjs > captures/reference.json
diff -u captures/wasm.json captures/reference.json
```

The tool loads island geometry and swell, advances at 30 presentations per simulated second for 40 seconds and omits the first four seconds. The local water steps at 120 Hz. At this cadence the broader current map updates every other presentation. There is no player impulse, spray feedback or rendering. These are simulation measurements, independent of device FPS.

Compare one change at a time from 17–24 s at eye level, from the water looking back, and beside a stationary and a moving obstacle. Match clock, pose and internal resolution. Check crest timing, glints in clear water, gaps between white patches, quiet lulls, continuity around feet and absence of sparkling pixels. Preserve the same water depths, forces and wet line across devices. Check both [texture layouts](WEBGPU.md#texture-capacity), avoid extra full-screen passes and measure added CPU work from atlas writes. Run both graphics checks and repeat the [device walk](performance/MOBILE.md) cold and warm on Android and PC. Compare sea time in Shallows, stalls at Boulder, full shore CPU time and frame P95 before accepting a change.
