# Wildlife behavior at v0.313

Baseline: [2cfd1fd](https://github.com/jfxmedia/anua-cove/tree/2cfd1fd). The
[renderer](../src/renderer.js) advances five groups: **20 birds of eight species**
by default, plus up to **15 fish**. Not all are active or visible together.
The [setting](WILDLIFE.md) combines Caribbean lowlands and island populations.
The field sources below support behaviors, not exact distances, population
sizes or timers. The last column describes tests for subsequent changes.

## Birds

| Species | What the code does | What to test against the evidence |
| --- | --- | --- |
| Carib Grackle ×5 | [Range](../src/grackle-range.js) limits surveyed supports to the intersection of a box and a 24 m disc. Individuals remember food, watch [peers](../src/grackle-social.js), drink, bathe and select palm roosts. | [Barbados experiments](https://faculty.knox.edu/jtemplet/caribgrackle_imitation97.pdf) found learning from grackles and doves. Test whether a visible successful probe changes the observer’s next search, then hide it. Keep food knowledge local. |
| Sanderling ×6 | [Shore](../src/sanderling-shore.js) tracks connected swash across a 5 m strip. [Flock](../src/sanderling-flock.js) shares recent finds, dodges grackles and alternates feeding with staggered dozing at two roosts. | [Feeding time varied sharply by beach and prey](https://pubmed.ncbi.nlm.nih.gov/26290790/). Compare depleted and freshly exposed strips. Extend along wet sand, not across dry forest. Reject flooded roosts. |
| Green Kingfisher ×1 | [Sight](../src/kingfisher.js) scores shallow fish by bearing, depth, speed and distance. Six low grips on three [placed saplings](../src/river-perches.js) supplement surveyed rock refuges. A dive can miss. | [Observed hunting](https://pmc.ncbi.nlm.nih.gov/articles/PMC11897819/) and [Cornell’s account](https://www.allaboutbirds.org/guide/Green_Kingfisher/overview) support perch fishing. Block the view to the best fish without changing its depth. Sight lines to the player are checked, but not sight lines to fish. |
| Great Kiskadee ×2 | [Partners](../src/kiskadees.js) exchange calls, avoid occupied grips, chase insects and dip for simulated fish. A clear curved approach need not give a clear view of prey from the perch. | [Pantanal observations](https://pubmed.ncbi.nlm.nih.gov/22990815/) include insects and fruit while provisioning young. Test switching to available fruit or insects when fish disappear. Do not copy nestling diet ratios to adults. |
| Blue-gray Tanager ×2 | [Pair](../src/canopy-flock.js) hops and follows visible fig picks. Fruit stays picked across absences. Only trogons hunt insects in this group. | [Panama observations](https://www.researchgate.net/publication/344377573_Notes_on_frugivory_in_Monstera_and_Philodendron_Araceae_from_Costa_Rica_and_Panama) document group fruit feeding. [Trinidad’s account](https://sta.uwi.edu/fst/lifesciences/sites/default/files/lifesciences/documents/ogatt/Thraupis_episcopus%20-%20Blue-grey%20Tanager.pdf#page=2) also describes inspecting leaves. Test gleaning when fruit is scarce. |
| Gartered Trogon ×2 | Longer waits, more spacing and short [sallies](../src/canopy-flight.js). The flight curve determines where the katydid appears, so the insect cannot escape independently. | [Guanacaste field observations](https://www.acguanacaste.ac.cr/paginas-de-especies/insectos-2/6154-i-trogon-caligatus-i-trogonidae) support still hunting among foliage. Place prey on a leaf before planning the flight. Block the strike and require a miss. |
| Brown Pelican ×1 | [Flight](../src/seabird-flight.js) alternates two intact piling caps with detours, aborted approaches, preening and interruptible night rest. No marine prey hunt. | [Roost observations](https://journal.westernfieldornithologists.org/index.php/westernbirds/article/download/1672/1585#page=12) support shifting from rest to vigilance. Block both caps and require a safe offshore alternative. |
| Magnificent Frigatebird ×1 | The same module steers between drifting lift columns. Darkness prevents selecting new inshore lift but does not model rest or feeding. | [Cayman tracking](https://livrepository.liverpool.ac.uk/3033385/) found coastal and offshore feeding. Compare a visible catch with an empty crossing before modeling pursuit. Neither an automatic chase nor compulsory nightly landing follows from that study. |

## Other life

- [Mexican mollies](../src/creek-fish.js): three shoals of five, with flow
  response, grazing, a one-hop alarm, escape dives and delayed replacement.
  [Mexican molly trials](https://www.mdpi.com/2075-1729/3/1/161) tested fish
  threats. The bird-attack study above involved **sulphur mollies**. Treat
  alarm timing as tuning. Check that a capture stays depleted across a brief
  exit: [river birds](../src/river-birds.js) reset the school when the player
  travels over 34 m from the creek group center.
- Creek dragonflies and [forest katydids](../src/canopy-food.js) are hunt
  props, not persistent insect populations. [Dragonfly fieldwork](https://www.scielo.br/j/ne/a/VDR4Cv5dM74Dr5pKxjyjpYn/?lang=en)
  distinguishes perchers and fliers. Choose a local species before assigning
  activity to sunlight or temperature. Sand prey are patch values.
- [Plankton](../src/bioluminescence.js) is a nocturnal response field with
  advection, fatigue and freshwater suppression. [Shear experiments](https://pubmed.ncbi.nlm.nih.gov/17565113/)
  support a mechanical trigger. Keep it separate from animal decisions.
  [Ambient call loops](../src/sound-scene.js) are not evidence of nearby birds.

## Integration priorities

1. **Measure reach, not map dimensions.** Connect suitable supports over
   low terrain. Check intervening ridges, not just endpoint elevations.
   [Palm sampling](../src/vegetation.js) and [canopy stands](../src/canopy-sites.js)
   filter candidates before scoring. Verify actual trips across old boundaries,
   a return path and a safe diversion if another bird takes the grip.
2. **Separate seeing, hearing and remembering.** Compare direct approach,
   passing, cover and retreat at equal speed. [Tropical escape data](https://www.nature.com/articles/s41467-023-37936-5)
   argue against one universal radius. Test local alarm delay without echo
   chains. Vary [wind, fog and overcast](../src/forest-weather.js) at fixed
   hour. Check near threats at night: creek escape checks are daylight-gated
   and perched canopy birds sleep before evaluating danger.
3. **Budget the worst frame.** At 20 FPS, three 60 Hz steps can fall in one
   frame. Index nearby candidates and stagger decisions, not contact checks.
   Returning from the falls, stale sand over 0.25 s resets the shore flock;
   lower shoals and [drinking](../src/grackle-stream.js) need live spring data.
   Compare departure and return at 30 and 60 Hz, including a paused clock.
   [Bird profiling](WILDLIFE.md#eye-level-encounters) measures JavaScript,
   not device FPS. Record waterfall frame time and P95 separately before
   attributing stutter to wildlife.
