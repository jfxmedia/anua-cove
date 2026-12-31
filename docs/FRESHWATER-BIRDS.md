# Freshwater birds

[The lower fork](/?start=kingfisher) can be empty. Back downstream and
wait for a quick flight between bends. A direct approach can end a hunt
before the bird dives. Look up for the Great Kiskadees and listen for the
second bird answering from another crown.

## Leaving and returning

[Audubon](https://www.audubon.org/field-guide/bird/green-kingfisher)
describes a bird often overlooked in low cover that flies fast along
the water. The kingfisher uses six low grips at three fishing sites and
resting ledges surveyed on the actual rock meshes beyond the first bend.
It can abandon a dive, change bends after a miss or take its catch into
cover. Active fish, recent visits and a remembered disturbance influence
the next stop. A nearby heavy landing or stone splash can also send it away.
Once settled on a safe ledge, it can wait out the disturbance there.
Through a gap, look for [a quick upward jerk of both head and tail](https://www.allaboutbirds.org/guide/Green_Kingfisher/id)
between longer periods of stillness.

The kiskadees use higher palm and broadleaf supports. They avoid occupied
grackle perches, relay alarms, and can turn away from an unsafe landing
in flight. A walker below a tall palm presents less danger than someone
closing on a low fishing branch. [Tropical flight-distance research](https://www.nature.com/articles/s41467-023-37936-5)
informed the distinction. The distances and lengths of quiet intervals
are tuned for the island, with no guaranteed sighting from any start.
The camera direction never drives the birds' movements.

## Field references and interpretation

- The [Cornell Lab's Green Kingfisher account](https://www.allaboutbirds.org/guide/Green_Kingfisher/lifehistory)
  describes hunting from low perches, breaking off an attack, beating
  larger prey on wood and swallowing fish head first. The long bill and
  chestnut breast band follow the [adult male](https://www.allaboutbirds.org/guide/Green_Kingfisher/photo-gallery/303719931).
  [Research on water entry](https://pmc.ncbi.nlm.nih.gov/articles/PMC6544885/)
  informed the narrow, folded approach. A live surface crossing triggers
  the existing splash system. Only the bill and head need to enter.
- [Great Kiskadees](https://www.allaboutbirds.org/guide/Great_Kiskadee/lifehistory)
  often fly out for insects and sometimes take small fish. Watch for
  a short hover and dip. The [Costa Rica photograph](https://commons.wikimedia.org/wiki/File:Great_kiskadee_(Pitangus_sulphuratus),_Costa_Rica.jpg)
  informed the mask, white brow, yellow breast and rufous wings.
  Cornell also describes wings-up and fluttering displays. In the game
  one partner can answer the other with raised wings, an extended neck
  and a lowered bill. The timing of the display during a reply is an
  animation choice. When one goes low to hunt, the other tends to stay
  higher and can follow the chase with its gaze.
  The [three-part call](https://www.allaboutbirds.org/guide/Great_Kiskadee/sounds)
  and [kingfisher ticks](https://www.allaboutbirds.org/guide/Green_Kingfisher/sounds)
  inspired the synthesized phrases. The jaw follows the same timing with
  audio muted.
- The three feeding patches contain up to five wild-type Mexican mollies
  each. The [USFWS species summary](https://www.fws.gov/sites/default/files/documents/Ecological-Risk-Screening-Summary-Mexican-Molly.pdf#page=6)
  covers their Atlantic range. The [Mexican population study](https://www.ni.bio.br/1982-0224-2022-0101/)
  provides a comparison from a different coast.
  The delayed response of a neighbor draws on observations of a
  [related molly species](https://www.igb-berlin.de/en/news/watch-out-birds-how-fish-evade-their-predators).
  Population sizes, reaction distances and compressed feeding intervals
  are game choices. A new fish can enter from the edge after a catch.

## Runtime and asset sources

[The simulation](../src/river-birds.js) runs at 60 steps per second while
the player is near the creek. The shoals use the spring bed, local current,
water level and the quieter side of the falls pool. A moving fish can
escape during the final approach. A caught fish leaves its shoal and
follows the animated upper bill until the swallow. The renderer uploads
the final pose once per frame and skips repeated world times.

The meshes, plumage, calls and actions are original. No reference photos,
field recordings or Blender projects ship. Follow the two commands at
the top of [the Blender tool](../tools/animation/river-bird.py) to create
a private project from the current geometry and sample each wing action
into 24 shoulder and wrist poses. The [pose code](../src/river-bird-pose.js)
blends these with the folded wing, balances the tail and sets each foot
on the tapered twig. The birds share the Sanderlings' instancing and
feather helpers. Moving meshes use matching color and depth deformation
and reject stale reconstruction history.

[Connected tests](../tests/river-birds.test.mjs) exercise catches, misses,
a cancelled dive, a walking alarm, replay across display rates and a dark
stream. The WebGPU check starts at the lower fork, waits for a change of perch and follows the first strike.
