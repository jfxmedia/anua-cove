# The old pilings

Open `/?start=pilings` for the view from the beach. Stay back for about
12 seconds to see the first landing. Approach slowly, pause before reaching
the timbers and watch the pelican turn to face you. Move closer to flush it.
The ordinary beach start catches the bird farther out at sea.

## Coastal visitors

Both species occur at [Tortuguero on Costa Rica’s Caribbean coast](https://avibase.bsc-eoc.org/checklist.jsp?region=CRli03).
The game uses one adult of each species. Distances, timings and counts are
choices for this cove.

- The [National Park Service](https://www.nps.gov/places/000/brown-pelican.htm)
  describes Brown Pelicans using dock pilings. The [pelican](../src/pelican-model.js)
  has a yellow crown, chestnut hindneck and a dusky brown pouch that
  shades into slate toward the bill tip. [Cornell’s identification guide](https://www.allaboutbirds.org/guide/Brown_Pelican/id)
  shows this brown throat skin on Atlantic adults. [Pouch colour varies](https://sibleyguides.com/red-pouches-and-subspecies-of-brown-pelicans/)
  among individuals.
  It flares, plants both webs, folds its wings and preens. Sometimes it
  [tosses its bill back to stretch its pouch](https://www.aquariumofpacific.org/onlinelearningcenter/species/california_brown_pelican/).
  It stays for 13–33 seconds in daylight and rests longer at night.
  [Observations at East Sand Island](https://journal.westernfieldornithologists.org/index.php/westernbirds/article/download/1672/1585#page=12)
  inform the longer midday rests and shifts from resting to vigilance when
  disturbed. The pelican alternates between two caps. A swimmer can cause
  a missed landing. A flush or repeated misses lead to a longer trip offshore.
- A [female Magnificent Frigatebird](https://www.allaboutbirds.org/guide/Magnificent_Frigatebird/id)
  has a dark head and a white breast. The [frigatebird](../src/frigatebird-model.js)
  steers with its forked tail and circles high above the water with
  [infrequent deep beats](https://www.allaboutbirds.org/guide/Magnificent_Frigatebird/overview).
  It glides between drifting updrafts, banks and gains height while circling,
  then levels out and loses height on the crossing. The target radius varies
  from 10 to 15 m around the [12 m mean measured in Panama](https://doi.org/10.1242/jeb.102.1.307).
  Afternoon winds favor a pass closer to the cove. At night it seeks lift
  farther out to sea. From the beach it can look like a small silhouette
  for much of a visit, even while directly offshore.

[Flight](../src/seabird-flight.js) advances in fixed steps. The pelican follows
curved routes out past the headlands, sampling the moving surface under and
ahead of it on the low legs. Approach speed and nearby splashes can trigger
an early departure. Both birds share the existing feather, shadow and
reflection passes.

## Timber

[Five shafts](../src/jetty.js) in two rows reach below the sampled seabed.
[Split grain, exposed fasteners and broken ends](../src/old-piling.js) draw
on the [coastal timber manual](https://assets.publishing.service.gov.uk/media/602bf1788fa8f5038238ea21/_Manual_on_the_use_of_timber_in_coastal_and_river_engineering_technical_report.pdf#page=163).
[Small barnacle colonies](https://oceanservice.noaa.gov/facts/barnacles.html)
sit around the waterline. The shafts supply the player obstacles and the
waterline sections for both shore charts. Hardware and shells are decorative.
The existing contact system emits bubbles in moving water.

## Rebuilding the animation

The indexed meshes and motion are original. The timber uses the existing
ficus material. No reference images or Blender projects ship. Set `studio`
to a private directory outside the checkout. Create a fresh take in Blender
4.3, edit it if needed, then sample the shoulder and wrist cycles.

```sh
blender -b --factory-startup --offline-mode --disable-autoexec --python-exit-code 1 \
  -P tools/animation/river-bird.py -- create "$studio/Seabirds.blend" seabirds
blender -b --offline-mode --disable-autoexec "$studio/Seabirds.blend" --python-exit-code 1 \
  -P tools/animation/river-bird.py -- bake src/seabird-action.js seabirds
```
