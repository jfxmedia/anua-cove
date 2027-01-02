# Carib grackles in the western cove

Five residents share the cove. The opening beach can look empty. Listen
at the forest edge and look across the points from a distance. A direct
walk usually triggers a flight sooner than passing alongside. Follow the bird's
turn toward a lookout, then watch for a short flight under power followed by
a rise and dip with folded wings. Fruit, recent feeding, estimated canopy
cover, wind and the observer change the next choice. A world reset clears
the feeding sites and visit history. The [wildlife shelf](WILDLIFE.md) links
the game and ecological research behind this approach.

## Shape and movement

- [Measurements of Colombian Carib grackles, table 1](https://doi.org/10.1007/s43388-021-00070-1)
  give mean lengths of 25.4 cm for the body including the tail, 9.9 cm for
  the tail and 2.5 cm for the bill in 17 breeding males. Their mean span was
  34.3 cm. The model measures about 26 cm from bill to tail and opens to
  about 35 cm across.
- [Island males](https://birdfinding.info/carib-grackle/) vary in tail length.
  The longest pair of feathers measures 11 cm on this bird, within the
  108–112 mm range for male Orquilla specimens in
  [Hellmayr, 1937, p. 83, note 2](https://archive.org/details/catalogueofbirds1310hell/page/83/mode/1up).
  Five shorter pairs overlap on either side to form a wedge.
- The [University of the West Indies species account](https://sta.uwi.edu/fst/lifesciences/sites/default/files/lifesciences/documents/ogatt/Quiscalus_lugubris%20-%20Carib%20Grackle.pdf)
  describes the male's violet-black sheen, yellow-white iris, wedge-shaped
  tail and V-shaped tail carriage in flight. The three females have shorter
  tails, smaller bodies and warmer brown plumage. Each bird varies a little
  in size and sheen. The five residents reflect Caribbean island populations
  of the Carib Grackle, including those in Barbados and Trinidad.
- [Lefebvre and colleagues](https://faculty.knox.edu/jtemplet/caribgrackle_imitation97.pdf)
  observed pecking and open-bill food handling. In the game the bird plants
  its feet, crouches, opens its lower bill and closes it at the sand.
- [Field work in Barbados](https://www.cambridge.org/core/books/abs/field-and-laboratory-methods-in-animal-cognition/carib-grackles-field-and-lab-work-on-a-tame-opportunistic-island-icterid/809BB648F682742AA5911F5C95D3128D)
  describes tame, exploratory birds. A nearby stationary observer can watch.
  A closing approach prompts flight sooner.
- The [Carib grackle field account](https://www.oiseaux.net/en/oiseaux/carib.grackle.html)
  describes high communal roosts and a display with the tail raised and wings
  quivering. The cove bird borrows the gesture, with an inflated
  throat and a brief tail fan. Its short folded-wing intervals follow the
  [species flight description](https://www.oiseaux-birds.com/card-carib-grackle.html).
- [Slaughter and colleagues, table 1](https://blumsteinlab.eeb.ucla.edu/wp-content/uploads/sites/104/2017/05/Slaughter_etal_2013_Ethology.pdf)
  distinguish scanning, hopping and walking in the related great-tailed grackle.
  The controller varies stride speed and pauses, mixes in short two-footed
  hops and holds the head still between quick changes of gaze.

## Feeding and tree choice

The [Carib grackle diet account](https://www.oiseaux.net/en/oiseaux/carib.grackle.html)
includes insects, seeds, fruit and berries. The cove's palms bear whole coconuts.
The bird uses those trees for cover and lookout points. The smaller fruit is on
the sea grape. [UF/IFAS](https://ask.ifas.ufl.edu/publication/st175) describes
clusters of roughly 19 mm green fruit that ripen to dark purple and attract
birds. Feeding on this particular plant is a plausible pairing for the game.

[The tree generator](../src/ridge-trees.js) pairs two shoots with nearby
leaf sockets. Each supports a bunch with one available ripe fruit. The
grackle turns across the branch, inspects the cluster and reaches for it.
The bill takes a mouthful and tilts up to swallow. Scaring it away before
contact leaves the fruit available. Picked fruit returns after 54–86
simulation seconds.

## From geometry to movement

- [Habitat discovery](../src/grackle-range.js) samples one candidate per
  square metre inside a bounded western home range. Ground slope, freshwater,
  rocks, trunks and room to take a step determine which openings survive.
  It retains up to 32 spaced feeding patches. Each landing samples a new
  point in a patch and checks current water and player motion. On entry,
  each bird looks for a dry ledge or patch farther away if a large animal
  already occupies the feeding area. Shade and intervening leaves favor
  a sheltered opening over a nearby exposed ledge. The introduction gets
  no return bonus.
- The same scan inspects real frond ribs, grape branches and stone ledges.
  It compares radius, slope, cover and free approach. Bark rings supply the
  curve of leaning palms above head height. Rebuild the catalogue when
  regenerating the island. Estimated shade comes from crown geometry.
- The familiar landing sites give each bird a starting point. A daylight
  scan can reveal two more real frond edges at a time. The bird must see
  the opening through the moving leaves. Each resident remembers up to 12
  such grips for 90 simulation seconds. A fresh sighting favors that grip.
  A wind shift or a neighbor arriving can still veto it. A local warning
  can make a different rib of the same tree worth a short flight.
- [Choice](../src/grackle-choice.js) scores feasible destinations for
  foraging, lookout, rest, escape and roosting. Each tree gets one entry
  in a weighted draw. A blocked route promotes another candidate. A moving
  rib is sampled at estimated arrival for grip slope and sway. The bird
  tracks the actual frond throughout its approach and after landing.
  Hearing another bird flush beside the intended landing can prompt a
  search for a quieter route. Physical obstructions take priority, and a
  response to a warning does not broadcast a fresh alarm.
- Each completed ground probe can find a small unrendered food item. Success
  reduces hunger and local stock, and dry searches encourage departure.
  A productive patch stays familiar longer than its stock takes to recover.
  Visit history, recent scares and appetite are separate. This takes cues from
  [memory-based foraging models](https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0136057)
  and [step selection](https://besjournals.onlinelibrary.wiley.com/doi/full/10.1111/2041-210X.14263).

## What the bird sees

[Vision](../src/grackle-sight.js) follows the simulated head, including turns,
a rear blind area, blinks and sleep. It traces sightlines from the eyes to
a walker's head and chest, another grackle and the ripe berry on each cluster.
A hidden walker leaves a brief prediction based on the last visible motion.
A person within 1.25 m can still prompt an escape. The bird remembers a fruit
sighting for up to 65 seconds and can investigate a tree when hungry. Picking
fruit behind cover changes the food supply immediately. A neighbor has to see
the empty cluster or visit to discover that change.

The [canopy index](../src/grackle-canopy.js) stores stems, frond ribs and
simplified leaf surfaces. Palm vertices follow the wind at the time of each
query. Pachira and sea grape leaves have fixed margins for movement.
[Flight planning](../src/grackle-gaps.js) has access to this geometry even
beyond the current view. It probes across a blocked route for an opening,
checks both sides of the opening and tests the revised path to touchdown.
A brief narrow passage prompts a wing fold ahead of entry. The bird flares
above a palm rib and rechecks the way ahead in flight, including the grip
point on the moving perch during the final approach. If a route closes,
it can change course, divert to another landing or turn back.

These are geometric queries, independent of the player's camera and render
quality. Gaps in a painted leaf, fine twigs and individual feathers can
differ from the clearance model. Eye positions, visual range, memory,
reaction times and clearance margins are estimates for this simulation.

## What makes the bird take off?

[Barbados fieldwork, Figure 1](https://biology.mcgill.ca/faculty/lefebvre/articles/Ducatez_etal_2016_AnimCogn.pdf#page=5)
plots two Carib grackle means around 6.7 and 9.2 m for direct approaches.
These are readings from the QL markers. The panel letters in the caption
and habitat labels disagree, and the authors found no significant difference
between habitats for this species. Use the scale of the observations.

The [risk model](../src/grackle-day.js) starts near the wary end of that
range at 9.1 m for a direct walk on exposed sand. Individual boldness shifts
that distance. A faster approach and a recent escape increase it. A bird may watch a passerby for a while before
leaving. High perches allow a closer horizontal pass, consistent with
[measurements in forest birds](https://pmc.ncbi.nlm.nih.gov/articles/PMC6015756/).
An unseen approach from behind a rock can still surprise it at close range.

A startled bird favors high, shaded perches. It checks whether leaves or
stems will break the sightline to a visible visitor when it lands. In
shelter it can wait an extra 8–12 seconds before resuming its usual trips.
From a high palm it can keep glancing down at a visitor still in view
near the abandoned patch. A cautious, well-fed bird waits longer.
It remains wary for roughly 40 seconds. The timings are game choices.

The bird can steer toward a high palm over an occupied beach. It checks
the low portion of the route, the projected landing and its next ground
steps. It stops following a hidden walker after 1.15 seconds but avoids
landing near the last predicted location for up to 32 seconds after seeing
them. Each visitor has a separate memory. Register future large land animals
in `view.grackle.largeAnimals` with stable objects containing world `x`, `z`,
head elevation `y` and horizontal velocities `vx`, `vz` in metres per second.
Remove the same object on despawn. The most immediate threat can trigger
escape while every remembered visitor affects the choice of refuge.

## Five neighbors

Two males and three females start around the beach, both points and the
lower trail. For a smaller comparison use `?birds=1` through `?birds=4`.
A reset restores the same residents and their starting preferences.

[Each bird](../src/grackle-social.js) has its own appetite, boldness, tendency
to seek company, observations and random streams. They deplete the same food.
A visible find attracts interest, but even a hungry observer has to probe
for itself. In [Barbados experiments](https://faculty.knox.edu/jtemplet/caribgrackle_imitation97.pdf)
birds learned different ways to open a food box by watching a demonstrator.
The cove adapts that observation to searching for buried food. A miss
can lead to a slower sideways push with an open bill. A nearby witness
may copy a successful push on the same patch for up to 14 seconds.
The game uses shade as a rough indicator of ground litter. The sweep,
timing and effect on success are approximations. Family ties and dominance
are outside this model.

Walk toward a bird while its neighbors watch. A close witness may follow
a startled departure. Hearing an alarm through foliage can prompt a glance
and a pause. Hearing alone never points to a concealed walker. A quiet
neighbor may answer a contact call once. A perched male that has recently
seen a nearby female may fan his tail while calling. The [calls](../src/grackle-voice.js)
are synthesized approximations. Muting sound leaves the birds' hearing
intact. Each proposed flight checks its path against the other four birds
at the same times and reserves space to land. At dusk the group favors
a stand of nearby palms and looks for separate grips.

## Drinking and bathing

Open `?start=grackles` to face the lower bends from the trail. Keep still
and allow at least ten metres of space. The birds choose when to visit.
The [bank search](../src/grackle-stream.js) checks both sides
between Z 7.5 and 15.9 m. A candidate needs a dry landing, clear steps
and a wet cell at the bill. The [spring solver](../src/spring.js) supplies
the current, waterline and fresh fraction. Reject a solid or nearly dry
cell, speeds above 0.38 m/s and fresh fractions below 90%. The bird
rechecks conditions while it visits. An approaching walker, an alarm
or a surge can interrupt a visit. A wave washing over a feeding patch
elsewhere still makes the bird retreat.

- A thirsty bird walks about 21 cm into the shallows. With roughly 13 mm
  over its feet it dips the bill and tips its head up two or three times.
- A bath needs about 33 mm over the feet. Watch for two bouts of rocking
  and quick wing flicks with a pause to look up. The eyelids cover the
  eyes during a dunk. Each strong downstroke gives the water a small
  impulse at the bird. Wet feathers darken, the bird shakes and it favors
  a sheltered perch for preening. Wetness fades faster in flight and
  during preening.
- Visits compete with feeding, travel and avoiding danger. Thirst increases
  faster in flight and around midday. The urge to bathe builds more slowly,
  tapers near dusk and stops on the roost. The durations, distances, depth
  and current limits are tuning choices for this island.

[Morand-Ferron et al., pp. 343–344](https://biology.mcgill.ca/faculty/lefebvre/articles/Ferronetal_2006.pdf#page=4)
mention drinking and bathing at puddles in Barbados. Their experiments
studied theft of food dipped in water. [Stream edges](https://www.ornithology.org/birds-in-the-backyard/bird-baths)
are a plausible extension for the game. [Stanford's account](https://web.stanford.edu/group/stanfordbirds/text/essays/Bathing_and_Dusting.html)
describes the wading bath and drying sequence in songbirds. None of
these sources establishes an hourly bathing schedule for Carib grackles.

[Observations of Great-tailed Grackles in Panama](https://portal.amelica.org/ameli/journal/224/2243301004/html/)
describe shared bathing puddles and frequent grooming after a bath. In the
game a bird that sees a dip or wing flutter briefly favors that bend on
its next water trip. It must still need water and find a separate safe
approach. The memory and its duration are an extrapolation to this flock.

## Island day

The species uses open habitats and forest edges by day and high communal
roosts at night. See [UWI's species account](https://sta.uwi.edu/fst/lifesciences/sites/default/files/lifesciences/documents/ogatt/Quiscalus_lugubris%20-%20Carib%20Grackle.pdf)
and the [field account](https://www.oiseaux.net/en/oiseaux/carib.grackle.html).
These are approximate design bands around
the game's sunrise and sunset. They adjust preferences and available actions.
No field data establish these precise times, feeding rates or distances.

| Island hour | Likely activity |
| --- | --- |
| 18 to pre-dawn | Rest high in a palm, tuck the bill into shoulder feathers, wake briefly to scan. |
| Just before 06 | Raise the head and look around while remaining on the roost. |
| 06 to midmorning | Search open dry ground and the forest margin. Seek fruit or a lookout as conditions change. |
| Late morning through early afternoon | Give cover more weight, pause longer in trees and preen either shoulder. |
| Late afternoon | Resume shorter feeding and lookout bouts as the shade preference fades. |
| Approaching 18 | Increasingly favor high perches, then settle in a palm. |

The sleep and grooming poses draw on [passerine sleep](https://pubs.usgs.gov/publication/70173538)
and [Cornell's example of preening](https://www.youtube.com/watch?v=qktOZrPobxs).
To exercise the daily transitions, try `?hour=5.95`,
`?hour=12` and `?hour=17.95` on the island.

## Implementation

[grackle.js](../src/grackle.js) builds overlapping contour feathers on the
breast, skull and articulated neck. A fitted throat follows the skull as it
extends. Individual vanes carry a shaft and fine barbs that fade with distance.
The angle-dependent colour is a visual approximation informed by
[iridescence in grackle relatives](https://pmc.ncbi.nlm.nih.gov/articles/PMC1885357/).
The model includes nostrils, a tongue, jointed toes and hooked claws.
The [eyelid study](https://pmc.ncbi.nlm.nih.gov/articles/PMC10705787/) informed
the quick sweep of the nictitating membrane and the slow rise of the lower lid
at rest. The opaque, mirror and moving shadow passes share a single pose.

As the joints fold, the [wing feathers](../src/grackle-fold.js) overlap
around the curved flank. The tips of the primaries draw in over the tail.
The bill follows the folded shoulder feather when the bird preens.
Each mesh stores two shapes in joint coordinates and updates its positions
and normals during transitions. A full stroke uses the original Blender
action and the open shape.

During walking, the head holds position as the chest advances and then
moves forward quickly once per step. Hops bypass this action. The rig solves
the head orientation relative to the horizon, with quick glances into bends
and a small amount of neck movement to absorb wind gusts. These motions draw
on [bird walking studies](https://pubmed.ncbi.nlm.nih.gov/17987297/),
[zebra finch flight](https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0003956)
and [moving-perch experiments with pigeons](https://www.frontiersin.org/journals/neuroscience/articles/10.3389/fnins.2017.00551/full).
Their timing and extent are estimates for a Carib grackle.

[shore-bird.js](../src/shore-bird.js) steps at 60 Hz on the island clock.
The original 24 m strand survey now sits inside a wider lowland range.
New sites require ground at or below 4 m. The flight bounds use a 74 m
radius from (−4.25, 2.25), clipped to ±45.5 m in X and −26…66 m in Z. [Flight planning](../src/grackle-flight.js)
keeps control points inside that boundary, samples ground and rock clearance
and tries different bends around trunks. For fairly level flights between
branches or palms it first tries a shallow descent and a powered pull-up.
[Wang et al.](https://doi.org/10.1007/s42235-018-0041-9) measured this pattern
in zebra finches. The depth in the game is an estimate, up to 44 cm below
the line between supports before wingbeats and obstacle avoidance. Rising
ground reduces it. If the bird cannot clear the canopy, another bird or
a visitor, it can still take a higher route. Short hops and steep climbs
retain their push upwards.

Longer crossings alternate powered
recovery with short coasts. Vertical speed carries through each fold in
the wings, with an additional small oscillation tied to the stroke. See
[intermittent flight in starlings](https://pubmed.ncbi.nlm.nih.gov/9319121/). Legs push off before the
first full stroke. The head leads the turn and the feet reach forward during
braking. These cues draw on [finch and dove takeoffs](https://doi.org/10.1242/jeb.074484)
and [lovebird turns](https://pubmed.ncbi.nlm.nih.gov/26107413/).

[Palm perches](../src/palm-perch.js) sample both endpoints of a short edge on
the rib of a live frond. Keep the displacement in sync with the FROND path in
[surfaces.js](../src/surfaces.js). Sample the support at frame time to follow
wind between fixed ticks. The ankles solve for slope, toes curl around the rib
and the body counters changes in tilt. The same bird can use lower sea-grape
stems and rock ledges. The paused camera can move while the bird stays still.

[Landing corrections](../src/grackle-landing.js) depend on the rib's motion,
inclination and thickness. The bird can speed up its last beats, grip with
folded wings and lift the wings for short balancing strokes while the tail
counters the body's pitch. It checks overhead clearance through the recovery.
On rock and sand it brakes, folds and settles without that second burst.
[Diamond dove measurements](https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0199662)
showed similar approach speeds across supports. The birds used wings and
tail for balance after contact. [Pigeon kinematics](https://doi.org/10.1242/jeb.038109)
informed the final strokes. The game's 0.19–0.35 second correction is a
tuning range for the existing Blender action.

Wingbeat frequency, stride, escape distances and display timing are animation
estimates. The bird can still intersect individual leaves, does not weigh down
the frond and has no field-recorded calls.

## Editing the wingbeat and bathing stroke

The [Blender 4.3 tool](../tools/animation/grackle.py) builds a private take
from the [current game mesh](../tools/animation/grackle-reference.mjs) and
authored keys. Each wing has a connected shoulder, elbow and wrist with rigid
weights. [Pigeon wing kinematics](https://www.mdpi.com/2313-7673/9/9/555)
informed the delayed wrist reversal. The wrist folds during the shorter recovery.
From the project root, use the project Node version and a new private directory.

```sh
studio="$(mktemp -d)"
blender -b --factory-startup --disable-autoexec --offline-mode --python-exit-code 1 \
  -P tools/animation/grackle.py -- create "$studio/Grackle.blend"
blender -b --disable-autoexec --offline-mode "$studio/Grackle.blend" --python-exit-code 1 \
  -P tools/animation/grackle.py -- bake src/grackle-beat.js
```

Edit the Wingbeat and Bath actions between these commands. Use mirrored
rotations on frames 1–24 and repeat frame 1 on frame 25. The bake validates
both loops and stores one side in milliradians. Keep the editable take private. The
[runtime sampler](../src/grackle-wings.js) interpolates the cycle and adds
bank, braking, fold and display poses. Ordinary game builds use the checked-in
track and need no Blender installation.

Run `node --test --test-concurrency=1 tests/grackle*.test.mjs tests/shore-bird.test.mjs tests/palm-perch.test.mjs tests/fruit-perch.test.mjs`
for pose, movement, contact, visibility, flight, retreat and replay checks.
