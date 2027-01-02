# Island wildlife reference shelf

Use the Caribbean side of Central America for habitat and range checks.
The [Tortuguero conservation area](https://www.sinac.go.cr/ES/ac/acto/Paginas/default.aspx)
on Costa Rica’s Caribbean shore is a useful reference for the wet lowlands.
Its [park checklist](https://avibase.bsc-eoc.org/checklist.jsp?region=CRli03)
includes the Sanderling, Brown Pelican, Magnificent Frigatebird, Green
Kingfisher, Great Kiskadee, Blue-gray Tanager and Gartered Trogon.
The [Carib Grackles](GRACKLE.md) draw on the Lesser Antilles and Trinidad
and Tobago. Anua combines these Caribbean habitats on one island.

## Common Tody-Flycatchers along the lower creek

Look for a pair of black-capped, yellow birds in the leafy margins below
the falls. [Aves de Costa Rica](https://www.avesdecostarica.com/Todirostrum-cinereum.html)
gives a body length of 9.5 cm and describes year-round pairs along
shrubby edges. [Stiles and Skutch, quoted by Ecos del Bosque](https://ecosdelbosque.com/fauna/todirostrum-cinereum),
describe sideways hops, lateral tail wags and quick sallies for insects among
leaves. [AVONET](https://doi.org/10.1111/ele.13898)
[measurements](https://watchbirds.org/en/species/common-tody-flycatcher)
informed the original [model](../src/tody-model.js). It borrows the island
tanager's shoulder and wrist cycle. The [leg impulse study](https://pmc.ncbi.nlm.nih.gov/articles/PMC5435416/)
concerns parrotlets. It motivates a leg-driven hop for the smallest gaps.
Hop limits, stroke timing and startle distances are simulation choices.

The [pair](../src/tody-pair.js) forages on planted midribs and leaf stalks.
A successful strike briefly lowers the chance of finding prey on that plant.
Insects are represented by this probability. Cover, an approaching walker,
a mate's alarm, crowding and weather change which grip looks attractive.
For a startled bird, a high liana can offer a good view and separation.
The [grip survey](../src/tody-sites.js) tracks the same wet, brushed leaves
as the droplet solver. Registered ginger, taro and banana blades can
block sight and the bird's body path. Other vegetation uses the shared
trunk and canopy tests. Fine twigs and individual wingtips can still overlap.
The [flight solver](../src/tody-flight.js) checks the curved route and
moving destination, including a walker's predicted motion. This keeps
the existing support and alarm logic in one simulation. General
[steering examples](https://github.com/Mugen87/yuka/blob/master/examples/steering/obstacleAvoidance/index.html)
would still need the grip and landing checks. The pair and the three larger creek birds each use a
[single articulated draw](../src/perching-draw.js) per pass. As in
[WebGPU's skinned mesh sample](https://webgpu.github.io/webgpu-samples/samples/skinnedMesh/),
vertices refer to joint transforms. Each rigid feather panel uses a single
joint and keeps its folded shape. The full rig supplies the
[updated bounds](https://threejs.org/docs/pages/InstancedMesh.html).

[Livezey's Panama field key](https://www.researchgate.net/publication/312143260_An_Approach_to_Identifying_Bird_Songs_A_Key_to_more_than_300_Songs_in_the_Pipeline_Road_Area_Soberania_National_Park_Panama)
and a [La Fortuna field record](https://animaldiversity.org/collections/contributors/naturesongs/ctfl12/)
informed the [synthesized ticks and trills](../src/tody-calls.js).
Pitch, frequency of bouts and the effect of pair separation are estimates.
No recordings or new dependencies are distributed.

## How the birds notice each other

The [species audit](WILDLIFE-AUDIT.md) describes the previous behavior.
The shared [senses](../src/bird-senses.js) sample local activity ten times
per simulation second. A nearby bird can hear a startle through cover.
It cannot learn where a flockmate ate without a sight line. A meal gives
an observer a fading lead, not a guaranteed catch. Each species still
decides whether to interrupt a meal, move or go back to sleep. Thresholds
are simulation choices, not measured flight distances.

A second pair of tanagers and a second pair of trogons can now live
in the lowland woods. Grackles search beyond the original cove; river birds
still need suitable banks and the shore flock needs surveyed sand.
A real landing surface can be fixed even when the choice changes.
A pelican looking for bait does not imply an offshore fish simulation.
Brief airborne rest is an analogy from [Great Frigatebird tracking](https://www.nature.com/articles/ncomms12468),
not a measured schedule for Magnificent Frigatebirds.

## How danger changes a landing

A bird can remember three recently disturbed places. Its own fright lasts
longer than an overheard one. Sound draws attention toward a rough location
and leaves a weaker preference for landing elsewhere. High branches above a
disturbed feeding patch can still be safe. Watching a member of the same
species feed there reduces caution locally. Wind limits hearing, foliage
limits that reassurance and both effects fade. No alarm supplies the
player's coordinates.

[Magpie responses to other species' calls](https://doi.org/10.1016/j.anbehav.2018.04.010)
informed the turn of the head. [Mynahs observing a predation event](https://www.sciencedirect.com/science/article/pii/S0003347209001626)
changed their behavior at the site afterward. Those studies provide analogies.
The strength, duration and effect of seeing another bird feed are game
hypotheses. Compare an alarm beside an intended landing, an equally loud
one on the far side of the bird and a quiet approach.

- [Snow and Snow in Trinidad, p. 303](https://sora.unm.edu/sites/default/files/journals/auk/v088n02/p0291-p0322.pdf#page=13)
  describe Blue-gray Tanagers inspecting foliage in short hopping searches.
  [Canopy sites](../src/canopy-sites.js) finds nearby footholds on an actual
  wood triangle and a separate fork where another face has room.
- A [Green Kingfisher perched over a Costa Rican stream](https://www.acguanacaste.ac.cr/paginas-de-especies/insectos-2/5550-chloroceryle-americana-alcedinidae)
  and [Great Kiskadee foraging in Trinidad](https://www.jco.birdscaribbean.org/index.php/jco/article/view/212)
  inform the creek setting. [Fishing views](../src/river-overlook.js) reward
  a visible grip overlooking a fish the bird has seen. It must find the
  fish again after landing.
- [Environment queries in Unity](https://github.com/adammyhre/Unity-Environment-Query-System)
  illustrate separating candidate generation, filtering and scoring.
  Cove does this in the existing simulation. Recheck the winner against
  current reservations, player clearance, moving leaves and a usable approach.

## Design approach

Start with a question about the animal. Use field evidence to decide what it
needs and game research to decide how to simulate it. Follow the
[Carib grackle](GRACKLE.md) for the first working example. These are bookmarks,
not bundled code, training data or permission to ship media.

## How does an animal find a place to go?

1. **Discover usable terrain.** [Epic's environment queries](https://dev.epicgames.com/documentation/en-us/unreal-engine/environment-query-system-overview-in-unreal-engine)
   separate generators, tests and context. [Tactical position selection](https://www.gameaipro.com/GameAIPro/GameAIPro_Chapter26_Tactical_Position_Selection.pdf)
   describes combining different candidate sources. Generate supports from the
   same geometry used in play. A perch needs a graspable edge, space for the
   body and a way in. A rock pool needs sufficient depth along the approach.
2. **Filter before ranking.** [Nightingale's procedural worlds](https://gdcvault.com/play/1028930/AI-Summit-Living-in-Procedural)
   make creature size and terrain preferences part of navigation. Test two
   body widths through one opening. Repeat after flooding the exit.
   [Recast Navigation for JS](https://github.com/isaac-mason/recast-navigation-js)
   is a candidate for extensive walkable surfaces. Evaluate rebuild cost
   before using a navigation mesh on shifting substrates.
3. **Choose based on current needs.** [Utility theory for games](https://www.gameaipro.com/GameAIPro/GameAIPro_Chapter09_An_Introduction_to_Utility_Theory.pdf)
   shows how response curves turn unlike needs into comparable values.
   [Step selection for simulation](https://besjournals.onlinelibrary.wiley.com/doi/full/10.1111/2041-210X.14263)
   links movement cost and habitat selection. Vary hunger or shade while
   holding the world and random stream fixed. See
   [the grackle's scoring and weighted draw](../src/grackle-choice.js).
4. **Commit to a choice.** [Taming spatial queries](https://www.gameaipro.com/GameAIProOnlineEdition2021/GameAIProOnlineEdition2021_Chapter05_Taming_Spatial_Queries_Tips_for_Natural_Position_Selection.pdf)
   discusses avoiding repetitive or unstable selection. Keep a safe target
   through small changes. Reconsider when the landing floods or becomes
   occupied. [Animalia's owl](https://github.com/ElCeejo/animalia/blob/main/mobs/owl.lua#L9-L31)
   is a compact example of discovering and validating a home in a voxel world.
5. **Share space.** [PERCH](https://decnet-games.github.io/PERCH-DOC/)
   documents a Unity reservation system. The [grackle group](../src/grackle-social.js)
   reserves the proposed landing during approach and releases it on diversion. Treat vendor performance claims as unverified here.

## What can it perceive, remember and learn?

- [Rain World developer interview](https://unity.com/blog/exploring-procedural-design-rain-world)
  covers species relationships and separate threat, prey and discomfort
  trackers. Reuse the same observations with different priorities. A lizard
  may seek a sunlit rock while a grackle uses it to watch an approaching walker.
- [Splinter Cell Blacklist perception](https://www.gameaipro.com/GameAIPro2/GameAIPro2_Chapter28_Modeling_Perception_and_Awareness_in_Tom_Clancy%27s_Splinter_Cell_Blacklist.pdf)
  and [Crytek's target tracks](https://www.gameaipro.com/GameAIPro/GameAIPro_Chapter31_Crytek%27s_Target_Tracks_Perception_System.pdf)
  offer partial visibility and accumulating evidence. Compare an approaching
  player in the open, behind a boulder and briefly visible through trees.
  A future auditory cue should come from the movement event, independent of
  listener volume, camera placement and whether audio is enabled.
- [Stillman and colleagues' shorebird model](https://besjournals.onlinelibrary.wiley.com/doi/10.1111/j.1365-2664.2003.00853.x)
  connects food availability, tidal exposure and body condition.
  [Bracis and colleagues](https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0136057)
  model memories at different time scales. Keep actual food, remembered
  quality, recent harvest and perceived danger separate. Log whether a
  successful probe extends a visit and whether an empty patch loses appeal.
- [Chickadee patch use](https://www.sciencedirect.com/science/article/abs/pii/0003347274900189)
  motivates leaving an unproductive patch sooner when alternatives are good.
  [Carib grackle cognition](https://pubmed.ncbi.nlm.nih.gov/25381576/)
  supports individual differences in speed and accuracy. Test for consistent
  individual tendencies before introducing random changes of temperament.
- [Yuka](https://github.com/Mugen87/yuka) supplies JS steering, memory and
  goal management. Compare it when multiple species need common machinery.
  The current animal uses the island's existing clock, collision index and
  procedural supports without an additional runtime.

## How close can a larger animal get?

- [Barbados flight initiation distances](https://biology.mcgill.ca/faculty/lefebvre/articles/Ducatez_etal_2016_AnimCogn.pdf#page=5)
  include Carib grackles (QL). Compare a direct approach, a pause and a
  pass across the bird's line of sight. Measure when it leaves separately
  from where it will land again.
- [Perch height and recreation](https://pmc.ncbi.nlm.nih.gov/articles/PMC6015756/)
  and [distance to refuge](https://pubmed.ncbi.nlm.nih.gov/35753455/) suggest
  testing the same approach on open sand, beside cover and under a high perch.
- In a small [dog approach study](https://www.mdpi.com/2673-6004/4/3/23)
  magpie-larks flew more often around an unleashed dog. Escape distance
  did not differ significantly. Check the kind of escape as well as the
  distance before assigning new species a fixed effect on other wildlife.

## When can one bird affect another?

- [Great-tailed grackle attention](https://pubmed.ncbi.nlm.nih.gov/33956161/)
  compares targets presented to the two eyes. Vary head orientation and
  cover when testing which bird detects a movement. Visual fields and
  detection distances still need species-specific evidence.
- [Carib grackles learning from tutors](https://faculty.knox.edu/jtemplet/caribgrackle_imitation97.pdf)
  and [food theft in Carib grackles](https://pubmed.ncbi.nlm.nih.gov/16989960/)
  give reasons to watch a neighbor's bill. The cove models attention to a
  feeding area. Copying a handling technique and stealing are separate behaviors.
- [Pigeon flock vigilance](https://pmc.ncbi.nlm.nih.gov/articles/PMC11392528/)
  links the first detection to later escapes. Test a normal departure, a
  sudden escape in full view and one hidden by an intervening leaf. Avoid
  passing the same alarm back to the first bird.
- [Head-on encounters in budgerigars](https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0162435)
  suggest checking both horizontal and vertical separation. Compare the
  birds at the same instant, including between samples. A crossing at
  different times can be perfectly safe.

## What makes a flight and landing convincing?

- [Budgerigars encountering an obstacle](https://doi.org/10.1038/s41598-020-59013-3)
  often made a short detour above it and resumed their route. Use that as a
  movement reference across species. In Cove the [clearance check](../src/bird-clearance.js)
  follows relative motion through the flare, even after a diversion. Birds
  can climb or abandon the landing. The player can keep walking, so the
  bird takes the full avoidance turn. [ORCA](https://gamma-web.iacs.umd.edu/ORCA/)
  splits that effort between agents. The 0.55 s velocity lead and extra room
  for wings are simulation settings, separate from the distance that triggers alarm.
- [Diamond doves on flexible perches](https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0199662)
  used wings and tail to regain their balance. The difference in stabilization
  time between materials fell short of significance. Vary the response and
  test the last approach stroke, grip and recovery independently.
- [Pigeons flying between poles](https://pubmed.ncbi.nlm.nih.gov/24812052/)
  favored wider gaps. With [horizontal obstacles](https://pubmed.ncbi.nlm.nih.gov/28163883/)
  they favored alignment with their heading. Test width and steering demand
  separately, then block the far side of an otherwise inviting opening.
- [Body awareness in budgerigars](https://link.springer.com/article/10.1186/s12983-014-0064-y)
  and [anticipatory wing closure](https://pubmed.ncbi.nlm.nih.gov/27270506/)
  motivate testing the spread span and folded body separately. Compare
  the start of the fold with the moment the wings would reach the obstacle.
  Check the last stroke near a moving landing as well as mid-flight.
- [Guerrilla's Horizon flight planning](https://www.guerrilla-games.com/read/putting-the-ai-back-into-air)
  describes a runtime height map and hierarchical route refinement.
  [Valve's crow](https://github.com/ValveSoftware/source-sdk-2013/blob/master/src/game/server/hl2/npc_crow.cpp#L488-L659)
  checks the next segment with a swept hull. For longer island trips, use a
  coarse corridor first, then check actual trunk sections and the final flare.
  Height alone misses an opening underneath a branch.
- [Flight through a pole course](https://biewenerlab.oeb.harvard.edu/publications/through-eyes-bird-modelling-visually-guided-obstacle-flight)
  and [a two-gap experiment](https://pubmed.ncbi.nlm.nih.gov/36576032/)
  suggest comparing apparent gap width with turn cost and directional bias.
  Test equal openings, then narrow one while preserving a safe exit.
- [Parrotlet landing mechanics](https://elifesciences.org/articles/46415)
  distinguish the flight approach from the feet's response to the surface.
  [Hawk trajectories](https://www.nature.com/articles/s41586-022-04861-4)
  and [associated data](https://doi.org/10.6084/m9.figshare.16529328)
  are useful for studying braking. Measure speed relative to the rib and toe
  drift at touchdown. Raptor dive profiles are specific to that experiment.
- [Fast-Perching](https://github.com/ZJU-FAST-Lab/Fast-Perching/blob/master/src/traj_opt/src/traj_opt_perching.cc#L111-L146)
  is a robotics example of targeting a moving support's future position
  and velocity. [Where to Perch in a Tree](https://arxiv.org/html/2605.15430v1)
  is a drone preprint on branch geometry. Borrow the questions about usable
  length, diameter, angle and motion. Establish grip limits for each animal.
- [Morphing Birds](https://github.com/LydiaFrance/morphing_birds)
  offers offline wing analysis. [3D-POP](https://github.com/alexhang212/Dataset-3DPOP)
  and [pigeon tracks](https://doi.org/10.17617/3.HPBBC7) separate head and
  torso motion. Measure how long the eyes stay fixed during steps and turns.
  The [grackle wing tools](GRACKLE.md#editing-the-wingbeat) use authored keys.

## How do other island animals move together?

| Problem | Project and useful experiment |
| --- | --- |
| Flocks, schools and pursuit | [Reynolds' steering behaviors](https://www.red3d.com/cwr/papers/1999/gdc99steer.html), [Three.js boids](https://github.com/Str4y-Cat/three-boids) and [StarEscape](https://github.com/marinapapa/StarEscape-model/blob/main/model/actions/escape_actions.hpp#L65-L120) give local spacing and escape turns. Test a group splitting around a rock, turning away from a threat and regrouping. |
| Predator and prey in water | [ABZÛ developer interview](https://www.unrealengine.com/developer-interviews/get-to-know-the-ocean-in-journey-like-diving-adventure-abzu) connects shoals, predators and vegetation. Test separation around a swimmer and local plant response. |
| Shallows and channels | [SiMRiv](https://github.com/miguel-porto/SiMRiv/blob/devel/src/simulate.c#L52-L70) models state-dependent movement over resistance maps. [moveHMM](https://github.com/TheoMichelot/moveHMM/blob/master/R/simData.R#L43-L79) provides tools for step and turn distributions. Compare tracks at a common sample interval. Keep impassable rock and insufficient depth as hard limits. |
| Feet on rough terrain | [Far Cry 4 wildlife](https://www.gdcvault.com/play/1022027/Grounding-Wildlife-in-the-Mountains) combines sensing, additive poses and IK. [FlyGym](https://github.com/NeLy-EPFL/flygym/blob/main/src/flygym_demo/complex_terrain/hybrid_controller.py#L103) adds insect stumble responses to rhythmic motion. Test a loaded foot on an incline and recovery after a missed step. A crab needs its own gait and leg count. |
| Changes over a lifetime | [WolfQuest's pup development](https://www.youtube.com/watch?v=ygQKmV2TN1U) illustrates experience-dependent behavior. Compare a fledgling's reach and landing success with an adult's only after checking that species' development. |

## Eye-level encounters

An observer may hear a call well before finding its owner. [Counts in
wet forest in Costa Rica](https://academic.oup.com/condor/article-abstract/94/1/265/5189423)
found different morning patterns for birds in the understory and canopy.
[Rainforest surveys](https://journals.plos.org/plosone/article?id=10.1371%2Fjournal.pone.0128464)
also distinguish distance, habitat and the type of cue. A check from one
spot on this island cannot predict a birder’s chances in a real forest.

On a built checkout with the same browser settings as `check:webgpu`, run
`node tools/bird-profile.mjs`. The offline probe holds the first-person
camera at six stations for one simulated minute each at 08:30. The posts
station uses the ordinary arrival schedule. The `?start=pilings` shortcut
retains the early encounter. All stations use the verification seed.

- Every half second, `nearby` counts samples when at least one bird of
  that species subtends roughly 0.34° in body length. This is a screening
  threshold. `inView` also requires its body centre to project inside
  the lens and clear terrain, solid obstacles and mapped cove foliage.
  Forest `throughCrowns` adds the inland crown density test. `above` and
  `below` count individual sightings relative to eye height.
- Treat these as opportunities. Leaf texture gaps, lighting, orientation,
  attention and camouflage can all change what a person actually sees.
  The probe samples geometry without recording images.
- Mean and P95 are milliseconds of JavaScript per 30 Hz update, excluding
  five seconds of warmup. Group order is grackles, sanderlings, creek
  birds with fish, canopy birds, seabirds. The probe runs the sand basin
  at the beach stations. Its cost and the sight probes are outside the
  timer. The other sectors retain the initial scene setup. The probe
  excludes scene traversal, drawing, audio and device frame time.
- `writes` and `tints` count changed transform and colour attributes
  per update across instanced birds. WebGPU can skip actual transfers for
  culled draws. The five grackles use individual skeletons and suspend
  when all are distant, resuming as a resident comes back into range. A return
  preserves the flock’s perches, feeding memory and pauses between calls.

## Before adding a species

- Start with a local field account, diet, hours of activity and observed
  movement. Distinguish observations, experiments on relatives and tuning.
  Game interviews and GDC session descriptions document design approaches.
- Keep placement and behavior randomness independent. Replay a fixed seed at
  both render cadences with the same water and world time. Compare visits,
  successful feeding, alarm recovery, path clearance and contact error.
- Test a counterfactual. Block one opening, duplicate a branch, deplete food
  or move the walker. Explain which choice changed and why. Check the same
  route while paused and after reset. Keep sensing independent of rendering.
- Check code, data, media and model licenses separately before importing.
  Record provenance and generation steps. Keep private takes out of builds.
