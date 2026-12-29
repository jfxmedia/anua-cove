# Carib grackle in the western cove

Look at the sand just right of centre in the opening view. Stand still for a
feeding bout, or walk toward the bird to prompt an escape. Follow the first
climb by turning inland and looking up at the palm fronds. Watch for a quick
crossing to another crown, then a descent toward the fruiting sea grape on
the west side. Routes change with the observer, recent visits and appetite.
The bird returns to the beach during the day and roosts in a palm at night.
A world reset also resets the feeding sites and visit history.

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

Seven exposed ribs across two coconut crowns and eight sea-grape branches
fit in the opening patch. [The tree generator](../src/ridge-trees.js) pairs
two shoots with nearby leaf sockets. Each supports a bunch with one accessible
ripe fruit. The grackle turns across the branch, inspects the cluster and
reaches for it. The bill takes a mouthful and tilts up to swallow. Scaring
it away before contact leaves the fruit available.

The controller scores distance, flight clearance, food, recent use of the
whole tree and the last tree approached from the ground. An occupied feeding
patch encourages another high stop. The bird can switch trees, wait for a
better opening or return to sand. A picked site becomes available again
after 54–86 simulation seconds. Appetite and replenishment are gameplay
timings. The controller runs entirely in the local simulation.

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
The feeding patch, rock ledges and branch sites stay within a 6.8 m radius
around (−4.25, 2.25) in the western cove. [Flight planning](../src/grackle-flight.js)
keeps control points inside that boundary, samples ground and rock clearance
and considers the observer before choosing a curve. Legs push off before the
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
