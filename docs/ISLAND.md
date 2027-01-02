# Crossing Anua

Anua Cove is a fictional Caribbean island. Use the Caribbean coast of
Central America as the starting point for its shores, humid lowland
forest and streams. The [wildlife guide](WILDLIFE.md) records which
species draw on other Caribbean islands.

From the western rocks, turn inland and follow the sand toward the break in the trees. The worn path runs between the spring and the palms. Past the first fruiting banana on the left, the trail bends around the low ridge, then through two openings to the other beach. **Return to trail** puts you partway along this route facing the original cove. Turn around there to reach the new beach. Press **V** to see the traveler's hands and feet as you walk through the verge.

You can leave the trail, go around either side of the island, wade out, swim and come back ashore. Rigid objects still occupy space. The eastern mountain is accessible on foot. The strongest return currents are offshore.

## Following the creek after rain

Try these starting views on the same island. They set the initial simulation
time and pose, not a locked weather preset.

- `?start=crabs`: look down the western beach flank. Stop before approaching
  an Atlantic ghost crab; compare the first pause with the run back to shelter.
  The [Puerto Vargas study](https://revistas.uned.ac.cr/index.php/biocenosis/en/article/view/6662)
  places the species on this coast. [Field video observations](https://doi.org/10.1093/jcbiol/rux114)
  support activity both day and night. Local wash is a danger cue, not an astronomical tide.
- `?start=creek`: follow the lower bends to the wet hollow and the
  buttressed sangrillo. [Cahuita flora](https://www.museocostarica.go.cr/nuestro-trabajo/investigaciones/historia-natural/cahuita/plantas/)
  and a [coastal vegetation survey](https://revistas.unal.edu.co/index.php/actabiol/article/view/110919)
  inform the species and the distinction between exposed strand and wet forest.
  The moisture field blends both surveys and fades toward salt exposure. It is
  not a groundwater simulation. New ground details use the existing light bake;
  the canopy field and dynamic shadows update separately.
- `?start=chute` looks upstream from the pool under the first steep rock
  steps. Walk up the channel to see how the jet splits around the stones.
  At `?start=glide` the water spreads out to ten feet across under an opening
  in the canopy. The typical reach is a little over four feet wide after rain.
  The old inlet under the lower bends is now a wooded slope down to the sea.
- `?start=rapids` puts you ankle-deep between two boulder groups. Follow
  the current down to the falls or walk upstream past the wider pools.
  At `?start=deadfall` a trunk lodged against a rock splits the current.
  At `?start=headwaters` the creek emerges under a limestone ledge.
  Low cascade palms and hoja santa arch over the first ten feet of water.
  The channel winds 268 m up the lower slope. It gains about 20 m in
  elevation and ends halfway to the summit in horizontal distance.
- `?start=ribbons`: look between the two low-water ribbons at the wet rocks.
  Leaves turn in the lee of stones. [Stream retention experiments](https://hess.copernicus.org/articles/8/560/2004/)
  inform this behavior, not a calibrated leaf lifetime.
- Use `?start=approach&hour=8.5` to face the incoming shower from the
  western cove. Watch the sea under the cloud for about 30 seconds before
  the first drops reach the beach. Turn inland to follow the clearing edge.
- `?start=shower`: enter in the rain. The water rises over the next 49
  simulation seconds and releases trapped leaves. `?start=falls` opens at
  the high-flow reference after the rain.
- `?start=leafdrip` looks at a taro leaf above smaller ginger blades.
  Follow a bead past the tapered end and watch the blade below it.
  Changing the viewing direction leaves the drop on its original path.
- `?start=rainforest` and `?start=rainpool` look into a jungle hollow and
  a sandy depression. Stay for 15 seconds to watch water reach the low edge.
  Use `?start=palms&rain=downpour` for the canopy or `?start=creek&rain=after`
  for the last drips. Any island start accepts `rain=approach`, `drizzle`, `medium`,
  `heavy`, `downpour` or `after`. The storm keeps moving after entry.

[Ordinary weather](../src/rain-cycle.js) favors sunshine. Short showers can
develop in moist air around dawn and evening. Some windows stay clear.
The [2025 Costa Rica OTREC study](https://journals.ametsoc.org/abstract/journals/clim/38/22/JCLI-D-25-0067.1.xml)
found that the timing of Caribbean rainfall varies with easterly waves.
The island's 20–45 second showers and dry midday are gameplay choices.
Changing the sun during a burst lets the storm finish and the leaves dry.

Each [shower](../src/shower-field.js) moves inland from the western sea.
The cloud grows above a tilted [curtain of rain](../src/rain-curtain.js).
Its faint margins can evaporate before reaching the sea, inspired by
[Barbados observations of rain below cloud base](https://doi.org/10.1029/2025GL114885).
The shear and taper are visual approximations. A seeded heading, speed
and width determine when rain arrives at each site. Droplets, sea ripples,
leaf film and ground storage follow that local timing. Direct light still
passes through dry gaps while the creek responds to its reference gauge.

Rain links enter one longer reference shower. Rain at the gauge starts at
simulation second 270 and ends at 336. Flow rises between 300 and 345, then recedes
after 405. Only repeatable verification and benchmarks loop this six-minute
example of [delayed streamflow](https://www.usgs.gov/water-science-school/science/streamflow-and-water-cycle).
A fresh visit begins with a draining creek even under clear skies.

[Trade cumulus](../src/clouds.js) grows from a 725 m base. Rising lobes
lean downwind and lose their fine edges where drier air mixes in. Broader,
moister clusters can rise higher. The scale and tendency to cluster draw on
[Barbados flight observations](https://acp.copernicus.org/articles/25/17331/2025/).
Shallow clouds favor the evening. Deeper growth and broken sheets near
1.81 km favor the hours before sunrise, following the [observed daily cycle](https://doi.org/10.1029/2019MS001746).
Try `?hour=5.9` or `?hour=17.8` and look up from the beach.

Sheets spread from an earlier sample of the lifted air downwind. Recent
showers can leave water aloft while gaps reopen below. Thin [ice filaments](https://cloudatlas.wmo.int/en/species-cirrus-ci.html)
near 10.2 km drift across the lower wind, staying lit a little longer at
dusk. Heights, growth rates and simulated cloud water are approximations.
The sky and [moving shadows](../src/cloud-shadow.js) share one field.
A fixed 224 × 192 map stores direct transmission at 8 m intervals over
the island and nearby sea. Each sample follows the sun or moon through
the same layers as the visible disc, skipping cloud colour and scattering.
The survey updates when simulation time or the day clock changes. A
camera turn, mirror pass or paused flight reuses it.

Elevated receivers project back to sea level along the light direction,
with the same grazing-angle limit as the sky. Cutout leaves sample the
map after coverage. Ground, rock and ocean vertices interpolate the
filtered beam to preserve the 16-texture fragment layout. This softens
detail over coarse offshore triangles. The outer band fades to clear
direct light at sea. Diffuse fill follows the broad weather front so
walking into shade leaves distant sunlit surfaces lit.

[Sun shafts](../src/sun-shafts.js) use the existing reduced-resolution
[lighting pass](../src/light-field.js). In the first 23 m, moving foliage
and fixed terrain shadow the suspended mist. Three samples of the broader
cloud pattern span that path. Beyond it, seven handheld or ten desktop
samples follow the projected gaps for up to 480 m, stopping sooner at
opaque geometry, mean sea level or high optical depth. This longer path
resolves cloud shade only. A depth-aware filter keeps distant shafts
behind nearby leaves. The scattering term has no separate frame history.

Try `?start=rainforest&hour=7.3` and
compare noon and late afternoon. Light is strongest looking toward the
sun through an opening. Humidity and retained water increase scattering,
while a dense shower shortens the path. The effective 45 m rain depth and
haze coefficients are tuning choices. [Puerto Rico field observations](https://www.usgs.gov/publications/drought-stress-and-hurricane-defoliation-influence-mountain-clouds-and-moisture)
support the link between recent rain and persistent cloud moisture.

The sky and mirror integrate 14 intervals, concentrated near cloud base,
plus two thin upper crossings. Smaller reflections use three coarse
intervals and the same upper layers. The [packed volume](../src/cloud-noise.js)
fits in a single 64³ RGBA8 texture. A conservative density bound skips
edge samples in clear air and dense cores. The tuning target remains about
90% of daylight with at least half of the clear direct beam.

A two-metre crown map estimates [throughfall under cover](https://doi.org/10.1017/S0266467402002274).
Fine streaks fall more slowly than the larger drops in the core. On ginger,
taro and open banana blades, [individual drops](../src/leaf-flow.js) trace a
short wind-driven path to the first moving triangle they cross. Resolved
rain thins between three and six metres from the player. Drops already in
flight finish their paths. Other foliage and distant rain retain the
procedural response. Graphics settings do not change those distances.

The [blade shape](../src/leaf-surface.js) determines the slope under a bead.
Small beads pin, nearby water joins them, and heavier beads run toward
low tips, edges or torn banana folds. [Apex experiments](https://pmc.ncbi.nlm.nih.gov/articles/PMC6995007/)
inform the lower release threshold at tips. A falling drop can strike
several lower leaves in turn. Impact position, speed, mass and blade size
drive [bending and twisting](../src/leaf-bend.js). These responses are
tuned approximations inspired by [drop impact experiments](https://journals.aps.org/prfluids/abstract/10.1103/PhysRevFluids.10.053601).
The solver tracks up to five beads per leaf at 30 Hz. Finer water remains
a reflective surface film.

Compare `?start=rainforest&hour=6.4`, `hour=12` and `hour=17.8` at the
same point in the cycle. [Costa Rican tower observations](https://www.sciencedirect.com/science/article/abs/pii/S016819232400368X)
inform the morning and late-afternoon mist peaks. Cool hollows retain
moisture, while the overhead cloud bank dims the sun and its reflection
before the heaviest rain. [Rainfall measurements over the ocean](https://doi.org/10.1029/2020GL087287)
inform the short ring waves on clear water.

The [terrain survey](../src/rain-bed.js) follows downhill triangle edges
to local minima and finds each hollow’s lowest exit. Water darkens the
soil, gathers in depressions and seeps over full notches. Sand loses
water faster. [Fill and spill](https://esurf.copernicus.org/articles/9/105/2021/)
informs this shallow film approximation. Each terrain patch drains
independently. Scanned rock hollows and grooves use the rock drainage
maps. Films change the lighting and apparent waterline on the fixed bed.
They leave walking heights and the surf solver unchanged.

The source apportions water between the existing grooves, keeping the
volume of parcels already airborne. Local impacts still drive foam and
waves. The upper creek scales the current on a fixed surveyed bed and
rest level; the lower channel solves depth with a variable inlet and
tailwater correction. This is not a watershed or floodplain solver.
No additional full-screen pass is required. Use actual phone timings to
judge frame pacing; triangle counts alone cannot establish frame rate.

## Low limestone coast and summit

The atlas looks inland with +Z up and +X left. On the left, four sandy bays interrupt the low limestone points. Start on the sand with `?start=pocket`, swim facing the rocks with `?start=cliff` or look out from `?start=summit`. The western cove remains the default.

The [Quintana Roo coastal guide](https://www.crc.uri.edu/download/Normas_Eng_FullDocument.pdf#page=20) describes small bays between rocky points. In this [Tulum beach photograph](https://commons.wikimedia.org/wiki/File:Beach_and_Ruins_at_Tulum.jpg), pale broken limestone steps down to darker wet blocks beside the sand. The original five-metre trace in `src/headland.js` locates the points. A smoother version of that trace guides the descent from the ridge. The terrain rolls onto a low terrace before it meets the stepped shore. The maximum permitted shore lip and boulder elevation is 4.572 m above sea level. The beaches recede into the terrace, with about 10–15 m of dry sand at their centres at still water.

The same tilted limestone meshes feed collision, the moving surf grid and near-water contacts. Four-metre survey tiles store the submerged and exposed portions of each rock at 16 samples per metre on both profiles. Only tiles touched by coastal rock near water are allocated. The local solver reads the displaced bed as the player walks along the shore. The western runoff texture keeps its original bounds.

The ascent follows the first 627 original stations, then turns at the fig grove and climbs the shoulder in switchbacks. It runs about 1.32 km to the 118 m summit. The original survey still determines random draws for forest placement. Final heights, obstacles, ground cover and the visible trail use the current island.

## Eastern forest

The v0.116 Worker identified its source as `3df85fa`. The commit was missing from the shared repository when the land changes were integrated. The mountain survey, trail stations, eastern plant generators, stone walking surfaces and texture pairs here were recovered from the published game. The original authoring tools for the survey and maps were unavailable. Preserve the recovered inputs and [credits](../public/credits.txt). The runtime has no dependency on the older Worker.

- `src/mountain-survey.js` holds 591 × 326 signed centimetre samples on a 2 m grid, starting at (−80, −240), and 1,059 ordered trail stations. The terrain joins the western island through `land`. `walkingSurface` also checks the stone treads.
- `src/eastern-forest.js` plants the ridge, glades and trail. `src/trail-floor.js` uses the rendered triangles to anchor nearby plants and litter. Preserve the random streams when changing draw distance. Large trees fade into distant crowns between roughly 48 and 66 metres. Trunks and buttresses share the same colour and relief coordinates.
- Use `?start=ascent`, `?start=fig-roots`, `?start=selva`, `?start=dunes` and `?start=summit` to check the route. Keep the normal western beach start.
- To verify recovery, the original v0.116 generators and the reconstructed generators ran with the same meshes and brush setup. All 227 eastern scene objects matched by geometry attributes, indices and instance data. The 22,145 colliders, 143 steps, terrain and walking heights at five offsets per station, and sampled floor cells also matched. This checks placement independently of shading and draw selection.

## Descending the ridge

Start at `?start=summit` and follow the path downhill. [Planted trees](FLORA.md#from-the-summit-to-the-beach) frame the crest, light gaps and shore. The treads near station 851 show the change from smooth centres to chipped stone shoulders. The 157 steps share their surface triangles with the walking solver in `src/trail-stones.js`. A spatial index limits the foot check to nearby triangles. Strangler fig roots follow the eroded profiles of the boulders. The limestone material projects mineral grain across the top and sides of each stone.

The worn path exposes rotated soil patches through the broken fringe of leaf litter. Fully inland areas skip the sand and dune samples. Scanned wood keeps the original texture coordinates and adds fine bark relief in world space. On repeating bark materials, the renderer blends offset samples of the original scan using the same coordinates for colour and relief.

## Ground and planting

- The original western survey spans about 88 m. Its northern crossing meets the rising ground of the eastern forest. The summit trail ends at (458, 160), 118 m above sea level.
- `land(x,z)` is the common elevation for walking, planting, the seabed, the camera and the lighting exporter. The western beach rises from sea level to about 0.47 m at Z = 4 m and 1.11 m at Z = 10 m along X = 0. The spring cuts through the graded ground. `coveSurvey` and `islandSurvey` preserve the original planting decisions while roots follow `land`. The cove and spring keep their fixed grids. The outer beaches use the shared ocean and a moving 7.5 m shallow-water grid.
- `src/island.js` gives the 29 forest patches a center, two radii, orientation and densities. They overlap along the flanks of the ridges. Trees give way to lower plants and grasses at openings. Seeds vary the local spacing, scale, color and azimuth within these hand-placed beds. The central path, 28 new palms, 31 banana clumps, side clearings, root flares and windfalls have individual locations. `src/garden.js` and `src/understory.js` lay the litter and roots against the ground.
- Each banana clump has a mother, a daughter and up to three suckers. Twelve newer colonies occupy bright gaps sampled from the earlier island sky field two metres above ground. They do not change the original tree exclusion zones. The three artistic forms are a short broad-leaved plant, a tall green cooking type and a red-sheathed form. A rolled central leaf opens into an arching fan. Older leaves split at the lateral veins. Some mature plants have one or two dry, pleated blades hanging against the sheaths. Twelve clumps carry green fruit and a pendant flower. Growth stages are visible together and stay fixed over time.
- `tools/musa-maps.mjs` writes the 2048 × 2048 color and normal atlases used by `src/musa.js`. The maps share the midrib, veins, pleats, small blemishes, tears and sheath fibers. Original ground and foliage scans retain their source textures. See [asset credits](../public/credits.txt).

The existing broadleaf scan is Poly Haven’s [Pachira aquatica](https://polyhaven.com/a/pachira_aquatica_01). The 2K bark diffuse and OpenGL normal inputs in `tools/originals.json` are packed at 1536 pixels by `tools/pack.mjs` and `tools/relief.mjs`. World-space variation breaks up the fine grain without moving the scanned root folds. Palm and liana bark use the same warped coordinates for colour and relief.

### Field references

[National Geographic on rainforest layers](https://education.nationalgeographic.org/resource/rain-forest/) and [Mongabay on the canopy](https://rainforests.mongabay.com/0401.htm) informed the transition from closed shade to bright gaps and the patchy understory. The [Royal Horticultural Society banana guide](https://www.rhs.org.uk/plants/banana/growing-guide) and [UF/IFAS banana guide](https://edis.ifas.ufl.edu/publication/MG040/pdf) informed the sheltered sites, water drainage, suckers, wind damage and fruiting habit. The planting is an authored tropical landscape. The three forms illustrate different growth habits.

## Rainforest paths

The trail photographs from [Cahuita](https://www.twoweeksincostarica.com/cahuita-national-park/), [Manuel Antonio](https://www.twoweeksincostarica.com/manuel-antonio-national-park/) and [Rainmaker](https://www.twoweeksincostarica.com/rainmaker-conservation-project/) informed the planting. On the path around Punta Cahuita the low plants stop at an uneven line against worn ground. On the Cavitos trail, open light picks out taller palm fans above the shrubs. The waterfall trail shows hanging vines between trees and plants growing up the trunks. The photographs are references only. The game uses its existing bark, frond and blade maps and original geometry.

- `src/thicket.js` groups young plants around taller stems, varying the height, angle and density at each bend. The 29 stands and 18 additional beds produce 2,769 seedlings, 2,254 saplings and 557 small palms in the planted scene. The tread stays open. Terrain and rock placements are unchanged.
- `src/lianas.js` follows the scanned tree fork in local space. 152 climbers wind around trunks and 79 woody spans pass between branches. Short dangling roots stay overhead. Eighteen longer shoots beside the path pivot at their attachments when touched. The larger woody stems stay fixed. Only flexible parts receive contact.
- `src/leaf-wind.js` gives each flexible shoot or blade its own timing. The short pulses start and end at rest. Near the heart of the island, a full-strength tip can flutter up to 14 mm. The wind term is zero for about 91% of each cycle. Palms keep a separate gust response and ground litter stays still. Shaders use the same blade identity after culling, and morning dew follows the same motion in JavaScript.
- The new plants share five mesh batches. The renderer culls seedlings beyond 13 m, most new growth beyond 23 m and young palms beyond 27 m. The near-path specimens keep their original detail. The folded geometry of small background leaves and litter uses fewer triangles. The two sky fields must be regenerated after changes to planting, using the commands below.

## Epiphytes and woodland herbs

Use **Return to trail**, then turn inland. On the first pair of palms a flowering bromeliad is on your left and a silver-green air plant is on your right. Walk past the first banana mat to the next bend. Look at the trunk on your left for a run of resurrection ferns. Look down along either verge for much smaller maidenhair and spikemoss patches.

The field references below are Costa Rican occurrence records from the Osa area. They informed form and placement. The artwork is original. The planting combines hand-placed colonies along the trail with seeded groups on the other inland trunks.

- [Resurrection fern, *Pleopeltis polypodioides*](https://www.gbif.org/occurrence/3031957124) grows in 161 patches with 1,853 fronds. Young fans, mature deeply lobed fronds and some curled upper fronds share the same bark. These are fixed growth and moisture states. There is no rain-driven uncurling cycle.
- [Bulbous air plant, *Tillandsia bulbosa*](https://www.gbif.org/occurrence/5932649886) inspired the 101 twisting rosettes. Red inner leaves and violet tubes appear on flowering plants. The 84 broader [*Guzmania lingulata*](https://www.gbif.org/occurrence/6579561382) rosettes include 20 with scarlet bracts and small pale florets. Moss cushions and 58 trailing [*Peperomia rotundifolia*](https://www.gbif.org/occurrence/1257547879) shoots break up the edges.
- [*Adiantum latifolium*](https://www.gbif.org/occurrence/4949996480) and [*Selaginella arthritica*](https://www.gbif.org/occurrence/1253659195) informed the 477 maidenhair and 392 spikemoss tufts. The 1,891 curled fallen leaves follow the terrain. Their clusters leave stretches of open ground between trees.

`src/epiphytes.js` samples the generated palm triangles and casts short rays from the measured branch of each scanned tree during planting. It skips missed attachments. `src/botany.js` integrates the curved ribs and folded leaf surfaces. `src/forest-floor.js` places the ground plants. The two batches share one 2048 × 2048 color atlas and one matching normal map, with 1,213,646 bytes of new WebP files. Trunk plants cast moving shadows and are culled by tile at 14 m. Ground details are culled at 11 m and skip the separate shadow draw. Both contribute to baked sky occlusion.

Each flexible frond pivots independently. Flowers and trailing shoots share a pivot with their stalk. Moss and fallen leaves stay still. Soft tips use at most 19% of the local wind pulse. The planting adds no rigid obstacles or changes to the water, terrain, landing rocks or controls.

## Motion and cost

The rig in `src/traveler.js` describes the traveler with 13 capsules attached to the animated skeleton. Both camera modes evaluate the same pose. `src/brush.js` interpolates the endpoints across substeps no longer than 1/90 s and probes only nearby one-metre cells. A touched blade rotates about its base. The lever arm, overlap and limb movement set its target angle. A damped spring holds the bend while the body is present and settles after release. Third person keeps leaves intact even when they obscure the traveler.

`src/fronds.js` finds the connected fronds of each imported mesh once, matches calathea blades to stalks, and samples each frond at up to seven points. The generated leaves use the actual curved ribs and stalks as contact sites. The darkest litter and creeping stems stay close to the floor. Grass moves by tuft. At each active pivot one quaternion drives the blade, its normal, shadow, reflection and any attached dew. The vertex shader reads one texel. After initialization only changed texels need uploading. Independent ground and camera queries use two-metre cells for rigid objects and oriented footprints for leaning trunks.

Flexible plants fade over the last quarter of their draw range, using the main eye for colour, reflection and moving shadows. The CPU tests whole tiles only after accounting for wind and active hinges. The camera reaches 1,100 m. [Distant trees](../src/distant-forest.js) retain their stems and closed crowns from above and below, including immediately after a viewpoint change. The two detail levels of a scanned tree share the planted origin and complementary pixel tests. Western broadleaves and coconuts keep full models farther out and finish transitioning by 200 m. Shorter clusters fade by 84 m. For fine leaves, very small [mip levels](https://www.ludicon.com/castano/blog/articles/computing-alpha-mipmaps/) use average alpha as fractional coverage. The moving light projection follows the player in whole texels. Direct shadow and shaft weights reach zero at 18 m in light space, leaving room for the fixed map to stay cached across small movements. See [Epic’s foliage culling notes](https://dev.epicgames.com/documentation/en-us/unreal-engine/foliage-mode-in-unreal-engine#culling) and [Microsoft’s shadow mapping guide](https://learn.microsoft.com/en-us/windows/win32/dxtecharts/common-techniques-to-improve-shadow-depth-maps#moving-the-light-in-texel-sized-increments).

This design draws on the separation of large and small motions in NVIDIA's [GPU Gems 3 chapter 6](https://developer.nvidia.com/gpugems/gpugems3/part-i-geometry/chapter-6-gpu-generated-procedural-wind-animations-trees) and [chapter 16](https://developer.nvidia.com/gpugems/gpugems3/part-iii-rendering/chapter-16-vegetation-procedural-animation-and-shading-crysis). Wind stays in the shaders. Only contacted or recovering plants need spring integration. Samples approximate the resting leaf surface. Very thin edges can still intersect a limb and leaves can cross one another. Small plants and debris use distance and view culling, with full tree silhouettes retained across the island.

## Reproduction

Run these commands from the repository root with the project's Node version and dependencies installed. Rebuilding the light fields requires the [Embree 4 toolchain](LIGHTING.md#reproduce-the-bake). The cove keeps its half-metre sky samples. The one-metre field covers the island and blends with the cove at its edge. Both contain sky visibility and occlusion. The direct shadows still move with the sun and canopy.

```sh
node tools/musa-maps.mjs
node tools/epiphyte-maps.mjs
work=$(mktemp -d)
g++ -std=c++17 -O3 -fopenmp tools/trace.cpp -lembree4 -o "$work/trace"
for field in --sky-only --island
do
  node tools/bake-scene.mjs "$work" "$field"
  OMP_NUM_THREADS=4 "$work/trace" < "$work/scene.bin" > "$work/probes.bin"
  node tools/pack-probes.mjs "$work" "$field"
done
```

The generated assets are included. Normal local play does not need the tracer.

```sh
npm run check
npm run check:webgl
node tools/island-check.mjs captures/island
node --test tests/island.test.mjs
```

The island test walks in both directions with the real colliders, then checks the side beaches. Its timings cover the CPU contact step alone, excluding pose evaluation, GPU transfers and rendering. The browser script writes views and draw counts. Set `VIEWS=cove,path,into` and `ARCHIVE=/path/to/old/dist` to compare an earlier build. Keep renderer, view, hour and internal resolution identical. Use the [device procedure](../README.md) to assess sustained frame rates.

## Original island verification

The tests walked the planted scene from the cove to the far beach and back at a simulated 30 Hz, then crossed each former side boundary. In one Node 24.22.3 run, 12 of 28,197 hinges were active at the busiest point of the 1,783-step round trip. The contact update averaged 0.05 ms and its 95th percentile was 0.15 ms. Walking directly into thicker beds can engage more fronds. A fresh wave-field solve against the original source and another against the island gave identical swell PNGs. The shipped swell map was left in place.

Matching Chromium SwiftShader snapshots at 640 × 384, 09:42 and simulation time 1.375 s gave the following rendering work across all passes. The comparison starts at commit `c667aaa`.

| View | Original draws | Island draws | Original triangles | Island triangles |
| --- | ---: | ---: | ---: | ---: |
| Western rocks | 144 | 131 | 1,903,348 | 2,020,852 |
| Trail toward cove | 296 | 253 | 5,358,173 | 5,287,454 |
| Third person facing inland | 227 | 256 | 2,930,289 | 4,320,940 |

The inland view now includes the forest beyond the old boundary. It submitted about 47% more triangles at this angle. Both the limited-sampler and first-turn checks passed. Sustained FPS and heat on the Galaxy S26 Ultra and ASUS G16 remain unmeasured.


## Rainforest verification

These matching captures compare `f48bc11` with the rainforest update. Chromium used SwiftShader at 720 × 432. The cameras use 09:42 at 1.375 s, except the walking frame at 22/30 s. The counts cover all render passes. They measure geometry submitted to the renderer. The clearing and west beach submit more geometry. The inland crossing and trail toward the cove submit less. Phone and laptop frame rates remain unmeasured.

| View | Original draws | New draws | Original triangles | New triangles | Triangle change |
|---|---:|---:|---:|---:|---:|
| `into` | 256 | 266 | 4,320,940 | 4,204,106 | -2.7% |
| `walk` | 205 | 214 | 3,080,455 | 3,012,981 | -2.2% |
| `bend` | 192 | 200 | 2,064,479 | 2,121,568 | +2.8% |
| `ridge` | 158 | 166 | 1,549,648 | 1,668,769 | +7.7% |
| `clearing` | 132 | 140 | 851,619 | 939,724 | +10.3% |
| `return` | 278 | 288 | 5,216,193 | 5,265,953 | +1.0% |
| `west` | 60 | 68 | 230,783 | 256,733 | +11.2% |
| `path` | 253 | 261 | 5,287,454 | 5,056,688 | -4.4% |
| `cove` | 131 | 135 | 2,020,852 | 2,050,524 | +1.5% |

Run `W=720 H=432 VIEWS=into,walk,bend,ridge,clearing,return,west,path,cove node tools/island-check.mjs captures/forest` to repeat the comparison. The additional `arch`, `climber`, `lianas` and `grove` cameras show the planting above eye level. The round-trip test took 1,783 steps, with 12 of 41,385 hinges active at its busiest point. Thick beds off the path can engage more. The contact test also moves a hanging shoot and checks that its anchor stays in place.

## Epiphyte verification

The round trip covered 1,783 movement steps. At most 12 of 51,719 hinges were active at once on that route. Going off the path into the nearest rosettes engages more. The test touches a fern with a fingertip, checks the pivot against an actual palm triangle and waits for the frond to settle. Both side crossings remain open. The 749 rigid colliders are unchanged.

The following views compare the rainforest release `2345ced` with this planting across all passes at 720 × 432 in Chromium SwiftShader. Island time is 09:42 at 1.375 s, except the moving frame at 22/30 s. These counts describe submitted work. Sustained frame rates on the Galaxy S26 Ultra and ASUS G16 remain unmeasured.

| View | Previous draws | New draws | Previous triangles | New triangles | Triangle change |
|---|---:|---:|---:|---:|---:|
| `walk` | 214 | 217 | 3,012,981 | 3,167,896 | +5.1% |
| `arch` | 230 | 233 | 3,602,223 | 3,740,644 | +3.8% |
| `into` | 266 | 269 | 4,204,106 | 4,336,691 | +3.2% |
| `bend` | 200 | 203 | 2,121,568 | 2,223,756 | +4.8% |
| `ridge` | 166 | 169 | 1,668,769 | 1,748,706 | +4.8% |
| `clearing` | 140 | 143 | 939,724 | 988,081 | +5.1% |
| `return` | 288 | 291 | 5,265,953 | 5,293,919 | +0.5% |
| `west` | 68 | 70 | 256,733 | 262,541 | +2.3% |
| `path` | 261 | 264 | 5,056,688 | 5,082,941 | +0.5% |
| `cove` | 135 | 135 | 2,050,524 | 2,050,524 | 0.0% |

Run `W=720 H=432 VIEWS=fern,air,tank,litter,walk,arch,into,bend,ridge,clearing,return,west,path,cove node tools/island-check.mjs captures/epiphytes` for the same comparison and four close-ups. The lighting, texture-unit, first-turn, offline launch and movement checks also passed. Regenerating both WebP files reproduced the same bytes.
