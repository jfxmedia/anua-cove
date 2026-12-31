# Freshwater birds

Open [the lower fork](/?start=kingfisher). Stay still and watch the low
branch just above the water. Follow the Green Kingfisher's gaze down to
the fish. The Great Kiskadees call from higher branches on opposite
banks. Walk toward the first fork and watch where the birds move.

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
  The [three-part call](https://www.allaboutbirds.org/guide/Great_Kiskadee/sounds)
  and [kingfisher ticks](https://www.allaboutbirds.org/guide/Green_Kingfisher/sounds)
  inspired the synthesized phrases. The jaw follows the same timing with
  audio muted.
- The three feeding patches contain up to five wild-type Mexican mollies
  each. See [Pacific Mexican populations](https://www.ni.bio.br/1982-0224-2022-0101/)
  and the [USFWS species summary](https://www.fws.gov/sites/default/files/documents/Ecological-Risk-Screening-Summary-Mexican-Molly.pdf#page=6).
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
stream. The WebGPU check visits the lower fork during a hunt.
