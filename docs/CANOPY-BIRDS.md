# Birds along the eastern trail

Walk through the [lower fig clearing](/?start=fig) and listen for the two
Blue-gray Tanagers. Look into the sunlit gaps around the trumpet trees.
Farther uphill, listen for a longer series of whistles between the
[fig roots](/?start=fig-roots) and the [upper figs](/?start=fig-upper).
The Gartered Trogons may be several crowns apart. Wait for a turn of the
head or a short flight out to snatch an insect. A quiet stretch can last
the whole visit. The camera has no role in where a bird goes.

## Field basis

Both species appear in the [Selva El Ocote inventory in Chiapas](https://lum.chiapas.gob.mx/lum/publicaciones/Ap%C3%A9ndice_1_Altamirano_etal_Lista_especies_aves_Ocote.pdf)
and the [Santa Rosa National Park list in Costa Rica](https://avibase.bsc-eoc.org/checklist.jsp?region=CRgu07).
The island has humid lowland woods all the way up its 118 m summit.
One pair per stand is a choice for occasional encounters.

* The [Smithsonian](https://www.nationalzoo.si.edu/animals/tanagers)
  describes pairing, fruit and insect feeding. A [Costa Rican observation](https://projectnoah.org/spottings/blue-gray-tanager-12)
  describes Blue-gray Tanagers inspecting the underside of branches.
  Here the pair hops along shoots, reaches down to pick figs and follows
  between trees with a delay. The [University of the West Indies guide](https://sta.uwi.edu/fst/lifesciences/sites/default/files/lifesciences/documents/ogatt/Thraupis_episcopus%20-%20Blue-grey%20Tanager.pdf#page=2)
  describes pairs foraging and eating fruit on a branch. The game models
  that association by letting a nearby partner notice a pluck through a
  gap, turn toward it and check the same crown for another ripe fig.
  Watch for the slight wing lift during the reach, then two movements
  of the bill before the bird tips its head back.
* The [Guanacaste field account](https://www.acguanacaste.ac.cr/paginas-de-especies/insectos-2/6154-i-trogon-caligatus-i-trogonidae)
  describes prolonged stillness and sudden pursuits of insects including
  katydids. The male has a violet breast and green back. The female has
  gray upperparts. Both have yellow bellies, hanging barred tails and
  [two rear-facing inner toes](https://pmc.ncbi.nlm.nih.gov/articles/PMC4083792/).
  The [La Iguana field guide](https://www.golflaiguana.com/wp-content/uploads/sites/9272/2023/10/Wildlife_page.pdf#page=13)
  describes birds sitting quietly in the lower and middle forest and
  flying to a new perch to eat. In the game, look for a forward lean
  after a long pause. The bird can land under cover on the far side
  of its turn if a clear approach exists. The bank and bill angle
  determine the insect's position at the interception tick.
* Individual [fig crops can be out of phase across trees](https://doi.org/10.2307/1936796).
  The game compresses the cycle to six minutes. The same fig cannot be
  taken twice in a crop. The stem remains while the fruit follows the
  upper bill into the swallow.
* [Livezey's song key](https://doi.org/10.2174/1874453201609010070)
  informed the tanagers' rising and falling couplets and the trogons'
  regular whistles. The [original synthesizer](../src/canopy-calls.js)
  uses the same note envelope for the jaw and sound. Elevation, travel
  time and intervening ridges affect what reaches a walker. Pitches,
  response delays, escape distances and flight speeds are approximations.

## Implementation

[Perches](../src/canopy-sites.js) come from a face of a planted Pachira
mesh or the growing axes of fig and trumpet tree shoots. Collecting them
leaves the planting random streams untouched. [Sight lines](../src/canopy-sites.js)
use approximate crown volumes. [Flight paths](../src/canopy-flight.js)
sample the terrain and solid stems. A closing walker can send a bird to
cover or force it to change destinations before touchdown. A nearby mate
can react after a short delay.

[Both pairs](../src/canopy-flock.js) advance in 60 Hz steps while the
observer is within hearing range of either stand, with extra room at
the borders. Long absences restart them at time-dependent perches.
Picked fruit survives a departure. An explicit world reset clears it.
The birds rest at night and take longer breaks near midday.

The indexed models, calls, fruit, prey and motion are original. No
photos, field recordings or Blender files ship. The [shared joints](../src/perching-bird.js)
use the same instancing, shadow deformation and moving geometry tags
as the [creek birds](FRESHWATER-BIRDS.md). The pose solver sets the feet
against branch slope and puts the upper bill on the feeding target.

To edit the 24-sample wing cycles, use Blender 4.3 from the repository
root with a new private project. Set `studio` to a private directory
outside the repository and edit the new take between these commands.

```sh
blender -b --factory-startup --offline-mode --disable-autoexec --python-exit-code 1 \
  -P tools/animation/river-bird.py -- create "$studio/Canopy.blend" canopy
blender -b --offline-mode --disable-autoexec "$studio/Canopy.blend" --python-exit-code 1 \
  -P tools/animation/river-bird.py -- bake src/canopy-bird-action.js canopy
```
