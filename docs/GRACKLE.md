# Carib grackle in the western cove

Look at the sand just right of centre in the opening view. Stand still for a
feeding bout, or approach from the beach or the lower trail. A direct walk
usually triggers a flight sooner than passing alongside. Follow the bird's
turn toward a lookout, then watch for a short flight under power followed by
a rise and dip with folded wings. Fruit, recent feeding, estimated canopy
cover, wind and the observer change the next choice. A world reset clears
the feeding sites and visit history. The [wildlife shelf](WILDLIFE.md) links
the game and ecological research behind this approach.

## Shape and movement

- [Measurements of Colombian Carib grackles, table 1](https://doi.org/10.1007/s43388-021-00070-1)
  give mean lengths of 25.4 cm for the body including the tail, 9.9 cm for
  the tail and 2.5 cm for the bill in 17 breeding males. Their mean span was
  34.3 cm. The model measures about 25 cm from bill to tail and opens to
  about 35 cm across.
- The [University of the West Indies species account](https://sta.uwi.edu/fst/lifesciences/sites/default/files/lifesciences/documents/ogatt/Quiscalus_lugubris%20-%20Carib%20Grackle.pdf)
  describes the male's violet-black sheen, yellow-white iris, wedge-shaped
  tail and V-shaped tail carriage in flight.
- [Lefebvre and colleagues](https://faculty.knox.edu/jtemplet/caribgrackle_imitation97.pdf)
  observed pecking and open-bill food handling. In the game the bird plants
  its feet, crouches, opens its lower bill and closes it at the sand.
- [Field work in Barbados](https://www.cambridge.org/core/books/abs/field-and-laboratory-methods-in-animal-cognition/carib-grackles-field-and-lab-work-on-a-tame-opportunistic-island-icterid/809BB648F682742AA5911F5C95D3128D)
  describes tame, exploratory birds. A nearby stationary observer can watch.
  A closing approach prompts flight sooner.
- The [Carib grackle field account](https://www.oiseaux.net/en/oiseaux/carib.grackle.html)
  describes high communal roosts and a display with the tail raised and wings
  quivering. The solitary cove bird borrows the gesture, with an inflated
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
  point in a patch and checks current water and player motion. The opening
  position is an introduction in the portrait view. It gets no return bonus.
- The same scan inspects real frond ribs, grape branches and stone ledges.
  It compares radius, slope, cover and free approach. Bark rings supply the
  curve of leaning palms above head height. Rebuild the catalogue when
  regenerating the island. Estimated shade comes from crown geometry.
- [Choice](../src/grackle-choice.js) scores feasible destinations for
  foraging, lookout, rest, escape and roosting. Each tree gets one entry
  in a weighted draw. A blocked route promotes another candidate. A moving
  rib is sampled at estimated arrival for grip slope and sway. The bird
  tracks the actual frond throughout its approach and after landing.
- Each completed ground probe can find a small unrendered food item. Success
  reduces hunger and local stock, and dry searches encourage departure.
  A productive patch stays familiar longer than its stock takes to recover.
  Visit history, recent scares and appetite are separate. This takes cues from
  [memory-based foraging models](https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0136057)
  and [step selection](https://besjournals.onlinelibrary.wiley.com/doi/full/10.1111/2041-210X.14263).
- [Perception](../src/grackle-day.js) samples sightlines to a nearby walker
  against rock, terrain and trunks. Direction, predicted passing distance,
  speed, height and a recent scare affect alarm. A low approach can turn
  into a climb if the clearing floods or becomes occupied. A last-moment
  arrival can still produce a touch-and-go.

## Island day

The species uses open habitats and forest edges by day and high communal
roosts at night. See [UWI's species account](https://sta.uwi.edu/fst/lifesciences/sites/default/files/lifesciences/documents/ogatt/Quiscalus_lugubris%20-%20Carib%20Grackle.pdf)
and the [field account](https://www.oiseaux.net/en/oiseaux/carib.grackle.html).
The island represents one male. These are approximate design bands around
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

During walking, the head holds position as the chest advances and then
moves forward quickly once per step. Hops bypass this action. The rig solves
the head orientation relative to the horizon, with quick glances into bends
and a small amount of neck movement to absorb wind gusts. These motions draw
on [bird walking studies](https://pubmed.ncbi.nlm.nih.gov/17987297/),
[zebra finch flight](https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0003956)
and [moving-perch experiments with pigeons](https://www.frontiersin.org/journals/neuroscience/articles/10.3389/fnins.2017.00551/full).
Their timing and extent are estimates for a Carib grackle.

[shore-bird.js](../src/shore-bird.js) steps at 60 Hz on the island clock.
The home range is clipped to the first cove, both points and the lower
trail, within 24 m of (−4.25, 2.25). [Flight planning](../src/grackle-flight.js)
keeps control points inside that boundary, samples ground and rock clearance
and tries different bends around trunks. Longer crossings alternate powered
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

Wingbeat frequency, stride, escape distances and display timing are animation
estimates. The bird can still intersect individual leaves, does not weigh down
the frond and has no recorded calls.

## Editing the wingbeat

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

Edit the Wingbeat action between these commands. Use mirrored rotations on
frames 1–24 and repeat frame 1 on frame 25. The bake validates the loop and
stores one side in milliradians. Keep the editable take private. The
[runtime sampler](../src/grackle-wings.js) interpolates the cycle and adds
bank, braking, fold and display poses. Ordinary game builds use the checked-in
track and need no Blender installation.

Run `node --test tests/grackle*.test.mjs tests/shore-bird.test.mjs tests/palm-perch.test.mjs tests/fruit-perch.test.mjs`
for pose, movement, contact, visibility, flight, retreat and replay checks.
