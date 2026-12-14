# Crossing Anua

From the western rocks, turn inland and follow the sand toward the break in the trees. The worn path runs between the spring and the palms. Past the first fruiting banana on the left, the trail bends around the low ridge, then through two openings to the other beach. **Return to trail** puts you partway along this route facing the original cove. Turn around there to reach the new beach. Press **V** to see the traveler's hands and feet as you walk through the verge.

You can leave the trail, go around either side of the island, wade out, swim and come back ashore. Rigid objects still occupy space. The distant land beyond the original cove is scenery. The strongest return currents are offshore.

## Ground and planting

- The central crossing spans roughly 65 m from waterline to waterline. The island is about 88 m across. `src/coast.js` blends two low inland ridges and a small shoulder into four irregular shores. A 12.5 cm survey puts the highest ground near (−11, 32) at 2.55 m and the high point on the crossing at 1.81 m. These elevations exclude rocks and depend on the sampling interval.
- `land(x,z)` is the common elevation for walking, planting, the seabed, the camera and the lighting exporter. The original beach survey and seeded rock records still define the cove. The shallow-water grids remain local to the cove and spring. The outer beaches use the shared ocean and moving wake patch.
- `src/island.js` gives the 29 forest patches a center, two radii, orientation and densities. They overlap along the flanks of the ridges. Trees give way to lower plants and grasses at openings. Seeds vary the local spacing, scale, color and azimuth within these hand-placed beds. The central path, 28 new palms, 19 banana clumps, side clearings, root flares and windfalls have individual locations. `src/garden.js` and `src/understory.js` lay the litter and roots against the ground.
- Each banana clump has a mother plant, a daughter and a young shoot. The three artistic forms are a short broad-leaved plant, a tall green cooking type and a red-sheathed form. A rolled central leaf opens into an arching fan. Older leaves split at the lateral veins and the lowest blades brown and hang down. Nine clumps carry green fruit and a pendant flower. Growth stages are visible together and stay fixed over time.
- `tools/musa-maps.mjs` writes the 2048 × 2048 color and normal atlases used by `src/musa.js`. The maps share the midrib, veins, pleats, small blemishes, tears and sheath fibers. Original ground and foliage scans retain their source textures. See [asset credits](../public/credits.txt).

### Field references

[National Geographic on rainforest layers](https://education.nationalgeographic.org/resource/rain-forest/) and [Mongabay on the canopy](https://rainforests.mongabay.com/0401.htm) informed the transition from closed shade to bright gaps and the patchy understory. The [Royal Horticultural Society banana guide](https://www.rhs.org.uk/plants/banana/growing-guide) and [UF/IFAS banana guide](https://edis.ifas.ufl.edu/publication/MG040/pdf) informed the sheltered sites, water drainage, suckers, wind damage and fruiting habit. The planting is an authored tropical landscape. The three forms illustrate different growth habits.

## Rainforest paths

The trail photographs from [Cahuita](https://www.twoweeksincostarica.com/cahuita-national-park/), [Manuel Antonio](https://www.twoweeksincostarica.com/manuel-antonio-national-park/) and [Rainmaker](https://www.twoweeksincostarica.com/rainmaker-conservation-project/) informed the planting. On the path around Punta Cahuita the low plants stop at an uneven line against worn ground. On the Cavitos trail, open light picks out taller palm fans above the shrubs. The waterfall trail shows hanging vines between trees and plants growing up the trunks. The photographs are references only. The game uses its existing bark, frond and blade maps and original geometry.

- `src/thicket.js` groups young plants around taller stems, varying the height, angle and density at each bend. The 29 stands and 18 additional beds produce 2,769 seedlings, 2,254 saplings and 557 small palms in the planted scene. The tread stays open. Terrain and rock placements are unchanged.
- `src/lianas.js` follows the scanned tree fork in local space. 152 climbers wind around trunks and 79 woody spans pass between branches. Short dangling roots stay overhead. Eighteen longer shoots beside the path pivot at their attachments when touched. The larger woody stems stay fixed. Only flexible parts receive contact.
- `src/leaf-wind.js` gives each flexible shoot or blade its own timing. The short pulses start and end at rest. Near the heart of the island, a full-strength tip can flutter up to 14 mm. The wind term is zero for about 91% of each cycle. Palms keep a separate gust response and ground litter stays still. Shaders use the same blade identity after culling, and morning dew follows the same motion in JavaScript.
- The new plants share five mesh batches. The renderer culls seedlings beyond 13 m, most new growth beyond 23 m and young palms beyond 27 m. The near-path specimens keep their original detail. The folded geometry of small background leaves and litter uses fewer triangles. The two sky fields must be regenerated after changes to planting, using the commands below.

## Motion and cost

The rig in `src/traveler.js` describes the traveler with 13 capsules attached to the animated skeleton. Both camera modes evaluate the same pose. `src/brush.js` interpolates the endpoints across substeps no longer than 1/90 s and probes only nearby one-metre cells. A touched blade rotates about its base. The lever arm, overlap and limb movement set its target angle. A damped spring holds the bend while the body is present and settles after release. The camera fades a narrow sightline through nearby leaves without moving them.

`src/fronds.js` finds the connected fronds of each imported mesh once, matches calathea blades to stalks, and samples each frond at up to seven points. The generated leaves use the actual curved ribs and stalks as contact sites. The darkest litter and creeping stems stay close to the floor. Grass moves by tuft. At each active pivot one quaternion drives the blade, its normal, shadow, reflection and any attached dew. The vertex shader reads one texel. After initialization only changed texels need uploading. Independent ground and camera queries use two-metre cells for rigid objects and oriented footprints for leaning trunks.

This design draws on the separation of large and small motions in NVIDIA's [GPU Gems 3 chapter 6](https://developer.nvidia.com/gpugems/gpugems3/part-i-geometry/chapter-6-gpu-generated-procedural-wind-animations-trees) and [chapter 16](https://developer.nvidia.com/gpugems/gpugems3/part-iii-rendering/chapter-16-vegetation-procedural-animation-and-shading-crysis). Wind stays in the shaders. Only contacted or recovering plants need spring integration. Samples approximate the resting leaf surface. Very thin edges can still intersect a limb and leaves can cross one another. Small plants and debris use distance and view culling, with full tree silhouettes retained across the island.

## Reproduction

Run these commands from the repository root with the project's Node version and dependencies installed. Rebuilding the light fields requires the [Embree 4 toolchain](LIGHTING.md#reproduce-the-bake). The cove keeps its half-metre sky samples. The one-metre field covers the island and blends with the cove at its edge. Both contain sky visibility and occlusion. The direct shadows still move with the sun and canopy.

```sh
node tools/musa-maps.mjs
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
