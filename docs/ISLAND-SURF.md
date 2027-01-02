# Island surf

Use the [shore foam standard](SHORE-WATER-REFERENCE.md) for bubble height, texture and motion from the leading lip through the retreat. The notes below describe the current implementation.

## Wave motion

The inlet retains its measured wave atlas. Outside it, `src/island-waves.js` samples `land(x,z)` once on a 384 × 384 grid and traces the shoreline where the terrain crosses sea level. A smoothed signed distance steers and slows incoming crests. A small delay along the shore keeps the entire island from breaking simultaneously. Far offshore the field blends back to the open sea.

Along the upper beach the cove chart gives way to the island chart between Z = 4.3 and 5.7 m. Sample the island bed throughout this overlap, even over dry sand. Substituting deep water here lets a large wave reappear inland and exposes the straight mesh boundary at Z = 5 m. The local sand solver widens its lateral blend uphill so the run-up rounds off on each side. Its submerged inlets stay fixed.

Every coast samples the [same incident sea](../src/incident-sea.js). Each visit draws a seed once, before the water texture, Wasm and worker buffers are built. Reset, pause, movement and graphics settings preserve that seed. Use `?verify` for a reproducible run with the offline sampler's seed. The travel-time field, shoaling and bed height use the same wave texture across the CPU, native kernels and shaders. This approximates refraction. It does not simulate the full offshore water volume.

The incoming roller period varies smoothly around 3.5 s. The input is bounded to roughly 2.6–5.3 s. Local wind waves, meandering crests, shadowing and backwash change the spacing seen at a particular stone. A sheltered hollow can miss a crest altogether. The [player wave](../src/sets.js) is a separate input. Normal play has no timer for large sets.

[Offshore wind](../src/sea-wind.js) changes the amplitude and directional balance of the eight short-wave bands over time. The same envelope and its derivative supply surface height and rate of rise to JavaScript, WebAssembly and the sea shader. The finer projected ripples respond to the strength of the breeze. The long swells and manual set controls keep their existing clocks. Replaying from a fixed time gives the same wind.

## Local interactions

In the [reference sequence](SHORE-WATER-REFERENCE.md) the incoming lip divides around a stone and the retreating foam stretches while individual bubbles linger. In the solved shallows, a compressed lip suppresses the release of entrained air. As the lip passes, some of the transported tracer rises into the mobile film. The model uses a nominal rise speed of 7.5 cm/s and an effective 8 mm bubble layer. Strain breaks up weak films faster. Rigid rotation alone leaves them intact. These are model parameters, not measurements from the footage.

All active shore grids use the local current, depth, compression and turn around ledges to entrain air. A collapsing lip can supply additional air on sand. Take the stronger contribution to avoid counting it twice. The [surface shader](../src/water.js) uses the exposed tracer to open the same moving web, including near the spring mouth. A current pressing against a wet obstruction can pack the web there. Movement alone over a flat bed cannot supply fresh air.

On the western sand and moving shoreline grid, the water mesh carries the breaking front. At a rising compression, [CrestLiquid](../src/crest-liquid.js) samples the overtaking layer at four points per cell. It follows the [hybrid shallow water approach](https://www.jstage.jst.go.jp/article/ipsjjip/25/0/25_486/_article) with the waterfall's [3D pressure solver](ARCHITECTURE.md). Each beach keeps up to 3,072 live samples. Two 60 Hz steps between 30 Hz releases let neighbouring launches push one another apart, fall under gravity and trap air where they strike the moving surface. The pressure search spans less than one cell and rejects diagonal links around dry or solid corners.

The samples represent part of the existing water column. Their horizontal travel relative to the current shifts equal amounts of visible height between wet neighbours in the signed face texture. Depth, tracer and player forces stay with the shallow solver. Drawing linked volumes above those beaches produced a jagged white ridge when looking inland. Separate collision and spill sheets left triangular spikes through the same edge. Both overlays are excluded there. Keep the foam film, isolated surface bubbles and rock splashes visible.

In the rock pool and spring, a fast upper sheet can fall onto a slower toe even when both travel shoreward. Up to four of these spills can share the active 3D pressure patches with opposing waves. Each patch picks 20–48 mm spacing from local depth, speed and available head at birth. Keeping the pitch fixed through that patch's lifetime preserves particle history. The surrounding depth solver keeps its original cell spacing and owns the water volume.

The player samples nearby horizontal velocity and encounters resistance relative to it. The [body interaction](../src/body-current.js) spreads the opposite impulse over wet cells under the body. Planted feet brace on the bed. Surface wakes follow relative motion, including water crossing stationary legs. Beyond the local basins, swimmers drift with the wave slope and this fades with dive depth. There is no offshore volume solve.

### Adding an object at the waterline

The [surface contact model](../src/surface-contact.js) samples current relative to a solid, water rising up its face and incoming wave height. Trapped air feeds the existing foam field while the face intersects water. A fully loaded point can feed it for about 2.7 seconds after release, up from 1.9. The visible lifetime also depends on flow. Stronger hits throw a taller fan into the existing spray draw. These are visual estimates. The contact model leaves the basin bed and bulk water volume unchanged.

Add solid meshes to the island scene as usual. [Geometry contacts](../src/geometry-contacts.js) collect rigid meshes and instances during scenery setup and watch for gameplay additions and removals. No collider, hand-drawn outline or per-object water callback is required. Keep large openings in the actual triangles. The [waterline sampler](../src/water-section.js) caches cross sections at roughly 16 cm intervals or closer on small props. Narrow details between stations can be missed. Winding determines the exposed side.

Static faces sample local water directly. When a transform moves, a 13 × 13 grid samples the water around that body each tick and interpolates the height at each crossing. Moving objects present during scenery setup should use the renderer’s usual `userData.moving` flag so camera culling leaves their buffers alone. Initial static draw batches retain their original transforms and indices. The interaction window extends 18 m each side of the player. Where a solved basin is present, each wet face slows the normal component of incoming water relative to the object. The next water step moves the diverted flow. This approximates drag at the waterline. It does not voxelize the whole hull or change terrain. Beyond the survey the same moving waterline can drive wakes and spray. A contact inside the moving grid also releases air into its tracer.

Surveyed runoff batches keep their own spray and drainage. Terrain, soft foliage, skinned characters and visual effects stay separate. Set `userData.waterContact = false` before adding a decorative mesh to opt out. Shader-only deformation is invisible to CPU geometry. Keep the dedicated skimming path for the [shoal](../water/shoal.js).

## Swash, impact and exposure

A bore can carry momentum across a dry gap. Its depth depends on the incoming water, slope, spreading and losses. See [swash dynamics](https://www.coastalwiki.org/wiki/Swash_zone_dynamics). The two first wave bands store bed height and a supply delay in their alpha channels. The cove estimates the delay from the previous flooded shelf along each beach transect. The outer island uses a representative slope. As the supply falls, the positive pulse thins and its rolling and breaking cues weaken. This estimates separation and can miss water arriving from the side. The local sandy basin solves its own flow. Its boundary limits injection on shallow flanks and lets deep water drain back out.

For a repeatable comparison, start the island at 0 s and step at 30 Hz to 23.33 s near (−1.7, 0.23). On each shore update, sample Z from −2 to 2.95 m at 5 cm intervals. Count a gap after three consecutive samples at least 3 mm below the bed. Among samples beyond it on ground above 6.5 cm, the greatest water depths at X = −3.1, −1.7, 0 and 1.7 m fell from 22.3, 18.9, 15.1 and 18.3 cm in v0.057 to 5.3, 12.2, 6.9 and 7.6 cm. These are model measurements along four lines. A gap on one line can still have a wet path around it.

`src/rock-sheets.js` registers small crowns and larger shoreline faces from transformed stones. A wet face samples approaching normal velocity before the flow turns. Above 0.26 m/s it can feed a sheet during the first 160 ms. The sheet follows a 9 × 29 profile projected from the rendered triangles at startup. Nine coupled rim particles per face and five per side of a crossing stretch a perforated film. Above the last connected rock sample the sheet peels outward. Gravity returns the film to the moving waterline. Small crowns still use ballistic fans above 0.46 m/s. The 12 shared fans approximate run-up and return bubbles and wetness without transferring bulk mass. On steep, rising impacts the [airborne film](SWASH-INTERACTIONS.md#collision-sheets-and-contact-foam) takes its supply directly from the approaching flow. Compare [a rocky shore strike and drainage](https://www.pexels.com/video/breaking-waves-on-a-rocky-shore-11167093/) around 2 s.

Use `ROCK_REPLAY=ledge npm run check:pc` for the western granite or `ROCK_REPLAY=1 npm run check:pc` after a build to reuse the open browser for four fixed inlet views in `captures/pc/rock-*.png`. The simulation advances at 60 Hz between views. This checks the shape and sequence of the impact. Use the coast walk on hardware for frame timing.

## Beach scans

The western landmark keeps its original silhouette. Two Quixel rocks break up the low shore and the talus around both points. The two logs use scanned driftwood. Some of the existing strand sites now hold a coiled shell or a coral fragment. [Caribbean reef rubble in the USGS survey](https://pubs.usgs.gov/of/2006/1293/of2006-1293.pdf#page=19) informed the clusters. The height cutoffs and the choice of scans from other coasts are artistic approximations.

Use the [source manifest](../tools/megascans/beach.json) and the Fab links in [credits](../public/credits.txt). Keep the seven ZIPs private under `originals/megascans/`. With Node, the locked dependencies and `unzip`, run these from the repository root.

```sh
node tools/megascans/beach.mjs
node tools/intertidal.mjs
node tools/rock-drainage.mjs
node tools/wave-field.mjs
```

The bake uses meshoptimizer with UV error weighting, quantizes the vertex streams and fits the five objects into a shared colour, relief and occlusion/roughness layout. The normal alpha uses occlusion as an estimate of pore storage. Each mesh drains separately into its own region of a shared 1024² texture. Only the small shell needs extra offline samples to connect its surface graph. The game loads the prepared data without contacting Fab. After changing geometry or placement, rebuild [sky visibility](ISLAND.md#reproduction), [leaf shelter](CANOPY.md#rebuilding-the-assets) and [optional bounce lighting](ARCHITECTURE.md#temporary-gi-comparison).

Keep the shell relief at a fixed world scale, with broken [barnacle](https://oceanservice.noaa.gov/facts/barnacles.html) clusters on fixed marine rock and green turf lower in sheltered hollows. [Intertidal zones](https://www.nps.gov/cabr/learn/nature/tidepools.htm) and [shell close-ups](https://commons.wikimedia.org/wiki/File:Chthamalus_stellatus.jpg) informed the material. Weathering is a surface treatment. It leaves the rock geometry and collision profile intact.

## Where work happens

Outside the cove, one 7.5 × 7.5 m shallow-water grid follows the nearest sea-level crossing. At the edge of the wave chart and beyond, a local search samples the mountain terrain at one-metre intervals. It uses the same sea level as the chart. It wakes within 14 m and sleeps at 16 m, where nearby foam fades away. Within two metres of leaving the fixed basins, a crossing less than six metres away can start the adjacent beach early. The search ignores crossings inside the fixed basins. Moving half a metre prompts a new search. A bounded world-aligned 33 × 33 height cache reuses exact static terrain samples between searches; a one-metre axial move needs only 33 new heights instead of 1,089 at the maximum radius. The grid leaves up to a metre of room toward the observer so a player on the berm can see both the approaching crest and the returning sheet. Walking preserves overlapping currents and bubbles. Turning the camera leaves the simulation alone.

**Continuous water at a solver edge.** The relaxing boundary weight is the local solution's contribution to the global water surface; it is not a wet/dry obstacle. Air, the surface film and lip, the roller, and the optional foam parcels travel through all wet cells with positive local weight. The material and projected shadow blend the local fields into the incident sea over the existing overlap. Extra hydraulic compression and standalone spill emission taper with local authority; zero-weight cells and genuine rock or dry-bed barriers still stop local transport. In a moving grid, preserve these fields across overlapping moves. Do not clip foam at the full-weight contour, or switch atlas rectangles when a distorted texture lookup crosses the edge.

The moving shore window supplies the same shallow-water and foam solver to the other beaches at a bounded cost. The fixed cove's rock pool and spring retain their special water and freshwater boundary conditions. A future unified tiled coastal solver would need conservative overlap exchange and persistent water, air and wet-sand state when tiles stream out and back in; do not expand the current high-resolution grids to cover the entire ocean without device measurements.

The 60 × 60 cells sample the terrain and the average displaced height of registered shoreline obstacles. Only newly exposed strips need fresh samples. A fast sheet spilling over a ledge can entrain air when it compresses into slower, deeper water. The flow sets the location and direction. Still water over the same ledge stays quiet.

`src/shore-mesh.js` replaces coarse water tiles inside that grid with smaller triangles, sharing boundary edges with the original mesh. Within the near grid, only a change of tiles rebuilds the patch. Farther along the mountain coast, [the outer mesh](../src/outer-shore.js) adds samples at most 12.5 cm apart inside the moving grid. It snaps the render centre to metres and retains the original vertices. A band of intermediate triangles connects the fine grid to the ocean. On densely sampled stretches the band narrows to fit the shared buffer. The nearby ground shader samples the local water level to keep wet sand aligned with the shore across larger terrain triangles. Both paths reuse one bounded vertex buffer. Wave height fades toward the horizon relative to the camera. Looking away can cull the draw while nearby water still advances. Distant beaches keep the wave field. Beyond the two survey pages, the moving grid supplies depth, velocity, rise and breaking strength directly to the same suspended-sand and opposing-flow calculations. A 60 × 60 tile above the moving face corrections in the shared atlas stores pore moisture, surface film, high water and stranded foam in RGBA. These follow the bed across overlapping moves and fade into the fixed survey. A world-keyed cache retains up to 7,200 recently departed bed cells, including when the roaming solve sleeps. On return, the optical wetness, film, high-water mark and stranded air decay over the elapsed time using the last observed drying rate. An explicit world reset, rewind or direct non-overlapping active-grid jump clears the cache. This does not restore old fluid volume, momentum or transported air, and it does not simulate waves while the grid sleeps. Precomputed rock scans remain limited to their original region. For background see [GeoClaw's wet and dry cells](https://www.clawpack.org/v5.12.x/geoclaw.html) and [Swash's separate measurements of rendering and active physics](https://github.com/Zicore/swash/blob/main/docs/notes/spawned-stones.md).

To check from dry sand, stand at (39.2, 20) looking east at noon. Watch the crest break near X = 42.5 m, run past X = 41.5 m and drain. The regression in `tests/island-surf.test.mjs` samples both current directions, entrained air and depth over sand. For the transition to the mountain coast, check (61, 10.66), (22, 81.77) and (600, −219.28). The shore-detail test checks triangle coverage and shared edges there. The roaming-pool test follows the retreat and next run-up outside the chart on both profiles.

- `src/shore-pages.js` maps both surveys into layers of the same texture arrays. The cove keeps 9.375 cm cells. The outer survey covers 136 × 102 m at 26.56 cm per cell. Shaders blend the surveys near the headlands. Preserve the filtering margins when moving a boundary.
- Breaking, return flow, foam, rock contact and wet sand run in the active sectors. The moving wave surface remains global. Distant sectors keep their last state until they wake. At the headlands both pages can be active. The inlet's two specialized shallow-water basins and freshwater course stay where those features exist.
- The reflected wavelet solver moves by whole cells, at 24 samples per metre, with a separate 20 samples per metre wake. Caustics and night flashes track the player. Shore audio uses the local wave direction and the existing voices. Nearby rock contacts and drainage outlets refresh when crossing a 4 m boundary.
- With Three.js r187 and `WEBGL_multi_draw`, opaque scenery tiles, water and the light projector reuse static index buffers. Check the revision-specific adapter in `src/visibility.js` before a Three.js upgrade. Other configurations use the same triangle selections through regular indexed geometry.

## Repeat the checks

Run from the project root with the pinned dependencies and Chromium installed.

```sh
npm run check
npm run check:webgl
npm run check:webgpu
node tools/shore-walk.mjs
HZ=60 IMPACTS=1 STUDY_SECONDS=8 node tools/shore-profile.mjs /tmp/cove.json
SHORE_X=0 SHORE_Z=64.8 HZ=60 IMPACTS=1 STUDY_SECONDS=8 node tools/shore-profile.mjs /tmp/lee.json
```

The unit tests trace 360 lines from offshore, check local travel direction outside the inlet and sample seven beaches for two minutes of simulation time. They compare packed native and fallback outputs across sector changes. The offline browser walk runs from the lee beach to swimming depth, throws a stone and checks for an active wake. It renders selected frames and writes images and measurements to `captures/shore-walk/`.

### CPU sample

Local Node and WebAssembly, 480 calls at a simulated 60 Hz after three seconds of warmup, with impacts. The baseline used the same command on a43ae2a. Values include shore simulation and spray. They exclude rendering, sound and game input. The interval is a fixed simulation step. It does not establish a device FPS.

| Player location in metres | Active cells | Mean ms per call | P95 ms |
| --- | ---: | ---: | ---: |
| Previous cove at 5.82, 1.75 | 54,918 | 7.84 | 16.98 |
| Cove at 5.82, 1.75 | 54,918 | 7.30 | 15.77 |
| Both grids at 18, −13 | 56,575 | 7.04 | 15.34 |
| West at −41, 20 | 4,739 | 0.31 | 1.02 |
| East at 41, 20 | 4,834 | 0.30 | 0.88 |
| Lee at 0, 64.8 | 6,050 | 0.32 | 1.00 |

For device comparisons keep the window size and render resolution fixed. Use **M** to confirm the adapter and **B** to run the regular coast walk cold and again after ten minutes. The timed route is in the original cove. Separately cross a headland, swim through the lee breakers and turn back toward the trees. Check for a visible join, missing wakes, a jump in frame time and stale foam.


### Roaming return and search cost

A 420-step cloud replay at the mountain beach near (600, −219.276) walks along the shore, reverses, leaves the active window and returns. At the first re-entry both versions selected the same window and advanced on 297 steps. Across the whole replay the depth, both signed velocities, tracer, roller air, mobile foam and lip arrays were byte-identical (SHA-256 `3b531ad3768b16bb3799dbcf1643bf03dd903039127d115b10e97e7d2a7a54be`). In the dry bed cells above −4 cm, the old history had zero remaining damp cells and zero stranded-foam cells. The recent-bed cache retained 145 damp cells and 90 with foam, with no stale fluid restored. The highest occupancy was 3,441 of 7,200 records. The new regression also tests a short scroll/reversal, elapsed decay, sleep/wake and explicit reset.

Six alternating runs of 4,000 camera/observer positions across ten coast and inland paths returned identical window coordinates and activity decisions (3,250 active). The search-only time was 314–612 ms before and 200–323 ms after; this excludes the water solve and has not been measured on the phone. GeoClaw's [adaptive refinement guidance](https://www.clawpack.org/v5.15.x/refinement.html) supports spending fine-grid work only where needed, rather than globally refining the ocean. These changes retain the existing bounded water solve; they are not a new conservative tiled solver. The local recording was unavailable on the cloud computer.
