# Sanderlings at the western cove

Open [the feeding beach](/?start=sanderlings) and stand still. Watch the
birds on either side of a breaking wave. One can still peck while the next
one turns uphill. Approach at walking speed, then stop to let them settle.
The opening beach can be empty. The same six birds also rest on the
higher sand behind the western reef or beyond the tor. Wait back from
the wet strip. A flock can come in low over the rocks and start searching
again once the strip is clear.

## Quiet spells on high sand

[Grond et al.](https://pmc.ncbi.nlm.nih.gov/articles/PMC4540009/) found
large differences in daytime feeding between two nonbreeding sites. Their
Ghana birds spent 38% of the day feeding, compared with 79% in the
Netherlands. Neither figure measures how often a walker in the cove would
see a bird. Here, success shortens the feeding visit. Before returning from
a roost, the flock checks five positions on the feeding strip and waits if
an incoming surge leaves fewer than two openings. Night starts favor longer
rests on high sand, with feeding visits still possible.

[BirdWeb](https://insects.birdweb.org/birdweb/bird/sanderling) describes
the one-legged roost. The birds shift their weight over a planted foot,
fold the other leg up and sometimes turn their heads over a shoulder. The
bill tuck borrows from the [Smithsonian’s description of sleep during
incubation](https://nationalzoo.si.edu/animals/sanderling). The game keeps
at least one head up in a settled group. An approach interrupts those
individual rest cycles. Timing and the lookout rule are gameplay choices.

## What drives the flock

- [MassWildlife](https://www.mass.gov/info-details/sanderling) describes
  the small feeding flocks, quick retreats and pursuit of receding water.
  [Audubon](https://www.audubon.org/field-guide/bird/sanderling) describes the
  prey exposed in wet sand. Each bird searches sideways as well as downhill.
  A recent find attracts nearby birds and temporarily reduces the chance of
  another capture in that 30 cm strip. The prey is simulated statistically.
- [Vanermen et al.](https://www.vliz.be/imisdocs/publications/147691.pdf)
  distinguish shallow strikes from probes. The [Banc d'Arguin video study,
  table 6](https://pure.rug.nl/ws/portalfiles/portal/78582994/Comparative_feeding_ecology_of_shorebirds_wintering_at_Banc_d_Arguin_Mauritania.pdf#page=9)
  recorded 262 ± 78 steps per minute on sand. A 112 mm two-step stride
  gives the mean at a feeding speed of 0.245 m/s. The stride stretches in
  a sprint. Feed rates vary between sites, so the birds wait for opportunities
  instead of following a fixed peck rate.
- [California observations](https://www.sciencedirect.com/science/article/abs/pii/S0006320702001374)
  recorded both running and flying responses to people. Here a bird can
  pause, run or lift off. The first bird reacts to proximity and closing
  speed. A direct walk at 1.5 m/s can start a flush at about four metres.
  More distant flockmates take longer to launch. A wave can also cause a
  short local flight.
- [California's species account](https://nrm.dfg.ca.gov/FileHandler.ashx?DocumentID=1765#page=1)
  describes movements between intertidal feeding areas and elevated roosts.
  Here the birds leave for resting bouts even on a deserted beach. A human
  disturbance keeps them away for at least 34 seconds before they consider
  returning. Occupying the centre can keep them moving between roosts.
  Flight paths check the height of the rocks. Landings use local water
  depth, open ground, separation from people and other birds. The approach
  distances and timing are compressed for the island. The trajectories,
  social delays, prey recovery,
  sprint speeds and 9 mm probe depth are animation and gameplay choices.
  The starting wingbeat cadence comes from the [10.2 Hz estimate for
  climbing migrants](https://pure.rug.nl/ws/portalfiles/portal/6809448/1997IbisPiersma.pdf#page=4).
  Short escape flights can differ.

## Following the water

[Field observations of alongshore run-up](https://www.sciencedirect.com/science/article/pii/S0169555X25000509)
and [the project shore reference](SHORE-WATER-REFERENCE.md) inform two
choices. Sample across the beach and let the foam outlast the water.
The [shore sensor](../src/sanderling-shore.js) follows the connected sheet
on the existing sand grid around fixed stones. It remembers when each wet
cell cleared and ignores stranded pools when locating the leading edge.
Actual depth at the toes and bill still matters in a pool.

The sensor estimates the next 0.4 seconds of run-up using the measured
edge speed and the shoreward [shallow-water wave speed](https://www.clawpack.org/riemann_book/html/Shallow_water.html)
`v + sqrt(g h)` in moving water. A rising bore can turn a bird while the
old tip is still receding. The prediction is approximate. Local depth can
override it. The [controller](../src/sanderling-flock.js) advances at 60 Hz
using the latest completed sand sample. Display frames can see different
water samples. A paused clock leaves every joint fixed, and a sleeping
cove hides the flock until the basin resumes.

## Shape and motion

The pale nonbreeding plumage, black shoulder, white wing bar, bill outline
and three forward toes follow [Cornell](https://www.allaboutbirds.org/guide/Sanderling),
[John Avise's field photographs](https://avise-birds.bio.uci.edu/charadriiformes/scolopacidae/calidris_alba/index.html)
and [banding measurements](https://absa.asn.au/wp-content/uploads/2022/02/Sanderling-BIH2-NZ.pdf).
AI-assisted comparison of multiple views guided the original
[procedural mesh](../src/sanderling-model.js). The design borrows the
idea of building distinct parts from [PartCrafter](https://arxiv.org/abs/2506.05573)
and keeping part motion consistent between poses from
[ArtMesh](https://arxiv.org/abs/2605.16582). No external checkpoint,
photograph, texture or imported animal model is needed. The same indexed
wing vertices describe both the folded flank and the 40 cm open span.

To regenerate the motion tracks, use the [animation workspace](ANIMATION.md)
with Blender 4.3 and a fresh private studio directory. Follow the create
and bake commands in [sanderling.py](../tools/animation/sanderling.py).
The [exporter](../tools/animation/sanderling-reference.mjs) supplies the
current mesh and joint hierarchy. Only the small [baked arrays](../src/sanderling-action.js)
ship. The [pose solver](../src/sanderling-pose.js) advances the feet by
distance, solves the hock against the local slope and holds the bill tip
at the tested feeding point. Wing and leg phase respond to the live bird.

Each open-eyed bird uses 4,568 triangles. All six share 12 indexed
geometries (about 214 KiB). [Instancing](../src/sanderlings.js) costs 11
draws per visible pass, plus a single eyelid draw during blinks. The wing
uses eight vertex buffers including both instance streams. Shadow and
colour use the same fold, with moving geometry marked reactive for history
rejection. No additional water pass, sampler or GPU readback is needed.
These counts describe geometry and submissions, not physical-device timing.
