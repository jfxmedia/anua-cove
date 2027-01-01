# Anua Cove system map

Use this page for the shipped path. The [README source map](../README.md#source-map) lists smaller modules. Some galleries and benchmark files describe previous experiments.

## Runtime

The [WebGPU island](WEBGPU.md) uses one program and shader library for four entries. All four launchers (`/`, `/pc/`, `/gpu/` and `/water/`) default to 08:30 on the western beach looking along the shore toward the palms (`cove`). The closer view of the breakers remains available at `?start=rollers`. Use `?start=spring&hour=9.7` for the morning spring study. Enhanced water is on by default.

The game is a Vite-built JavaScript application with Three.js r187 and custom shaders compiled from GLSL to WGSL at build time. Chrome renders it locally. Cloudflare serves the static application. The Windows launcher under tools/windows starts Chrome with its own profile and GPU preference against the same site. Confirm the actual adapter with **M**. **I** toggles the top-left performance text. The OS and browser choose the GPU.

- src/main.js owns loading, the animation loop, clock control, HUD, measurements and optional sharing. src/input.js and src/display.js map mouse, keyboard, touch and screen orientation. src/physics.js, swimming.js and camera.js own motion, flotation and the eye. The [third-person rig](TRAVELER.md) uses traveler.js, gait.js, stride.js and jump-pose.js on land. On stone, rock-shape.js indexes the exact GLB surfaces, rock-floor.js tracks the current support, climb-route.js selects the landing, climb.js drives timed contact targets and climb-pose.js solves limbs. On trees, trunk-path.js holds the bark rings and trunk-climb.js drives the hop and alternating grips through the same limb solver. Use `standingHeight(player)` for the character reference when elevated. In water, swim-pose.js solves the skeleton and breaststroke.js shares the stroke timing with propulsion and wake-input.js.
- Coordinates use metres with Y up. Negative Z points out to sea at the original cove. Elsewhere use the local shore normal. src/coast.js supplies terrain and placement. src/spring-layout.js cuts the lower channel. src/jungle-creek.js continues its bed and water level up to the spring above the falls. Use `land(x,z)` for ground and `swash.level(x,z,t)` for the moving water surface. Simulation time is in seconds. The solar clock in day.js maps six real hours to 24 island hours.
- src/renderer.js owns render targets and orders work. Prepare the visible camera and refresh the reflected camera when needed. Update shadows, projected caustics and the cached coast mirror, then opaque scenery, local lighting, water composition and exposure. visibility.js keeps pass-specific culling and tile selection separate. startup.js prepares cold shaders, buffers and textures before control passes to the player.
- The [Carib grackle](GRACKLE.md) uses the island clock, live water, player and planted geometry. [Habitat discovery](../src/grackle-range.js) finds ground, rock and tree supports. [Behavior](../src/grackle-choice.js) selects a destination and [flight](../src/grackle-flight.js) checks the route. See the [wildlife research shelf](WILDLIFE.md) for other species.
- A [Green Kingfisher and two Great Kiskadees](FRESHWATER-BIRDS.md) hunt over the creek. The [shared clock](../src/river-birds.js) advances their prey and tests bill contact before drawing the rigs.
- Six [Sanderlings](SANDERLING.md) feed along the western sand. The [shore sensor](../src/sanderling-shore.js) follows the live swash grid and the [flock](../src/sanderling-flock.js) steers each bird independently.
- Two [Blue-gray Tanagers and two Gartered Trogons](CANOPY-BIRDS.md) use the eastern stands, with additional pairs in the lowland woods. Branch supports come from the planted geometry in [canopy-sites.js](../src/canopy-sites.js).
- A [Brown Pelican and Magnificent Frigatebird](SEABIRDS.md) visit the western cove. The pelican lands on the same timber caps that [jetty.js](../src/jetty.js) positions above the seabed.
- [Bird encounters and update cost](WILDLIFE.md#eye-level-encounters) describes how to sample all five groups on the built island.
- src/resolution.js reads a local percentage and reflection policy per browser profile. Handhelds default to Adaptive and desktops to Standard. See the [mobile audit](performance/MOBILE.md) for refresh bounds and upload rules. src/main.js sizes the scene and output separately. The main camera uses the display aspect ratio. Depth reconstruction, the water surface and refraction follow the scene resolution. The [effect resolution](performance/MOBILE.md#effect-resolution) preset chooses reflection and lighting scale factors plus the world-space sunlight grid resolution. The final pass in src/exposure.js reconstructs the image at the output size. See [canopy lighting and resolution](CANOPY.md).
- The shadow maps separate fixed scenery and animated foliage and skin. atmosphere.js filters their comparison textures. reflection.js reuses mirror alpha for distance, and water.js reads opaque colour and depth at the same pixel for above-water transmission. See [water and light](WATER-LIGHT.md). The shipped high path uses contact shading and baked sky visibility. The temporary lightbulb and **G** switch add a separate two-bounce field on demand. See [the GI comparison](#temporary-gi-comparison).
- Both platforms currently use the same high-quality settings in src/quality.js. Keep this visual baseline when adding [PC and Android graphics profiles](../AGENTS.md#pc-and-android). The existing `compact` flag also affects world generation and water physics.
- The ocean selects [separate foam and ripple textures](WEBGPU.md#texture-capacity) when the device supports the expanded shader. The portable material uses one two-layer array at the same resolution. Test the actual render paths, including night, underwater and a fast camera turn.

## Temporary GI comparison

The optional `gi-island.png` in `src/irradiance.js` stores two diffuse bounces from the static island. Filtering the nine 90-minute samples follows the day arc. At night the moon uses the same arc approximation, scaled by the live moon colour and intensity. Geometry receives the result through the shaded normal, including the reflected camera. Moving plants and the traveler can receive this light. They do not regenerate the field. The historical GI study files are separate.

The main page starts with GI off. The first explicit press loads one atlas, retained for the session (11,671,560 bytes of RGBA8 texture data). The sampler is vertex-only. Sky visibility, contact shading, exposure, water and direct shadows stay active either way. The embedded file already contains the PNG. Pressing **B** locks the selected mode for the walk.

After planting, terrain, albedo or sun-path changes, regenerate the optional atlas using the same Embree 4 tools as the sky bake.

```sh
work=$(mktemp -d)
node tools/bake-scene.mjs "$work" --bounce
g++ -std=c++17 -O3 -fopenmp tools/gi/bake.cpp -lembree4 -o "$work/bounce"
OMP_NUM_THREADS=4 "$work/bounce" < "$work/scene.bin" > "$work/transport.bin"
node tools/gi/pack-island.mjs "$work"
npm run build
node tools/gi-toggle-check.mjs captures/gi-desktop
TOUCH=1 node tools/gi-toggle-check.mjs captures/gi-touch
```

## Water and shore

Use `?start=falls` to wade into the shallow pool. The creek's reference flow is 0.12 m³/s after a storm. At low water the source supplies 0.0192 m³/s. See [the rainfall cycle](ISLAND.md#following-the-creek-after-rain). The rock formation is stable across visits. `falls-rock.js` defines twelve overlapping blocks with individual tilts, broken edges and undercuts. `falls-geology.js` builds the visible stone and collision triangles from those sections. The rock shader uses a survey of the undisturbed flow to place darker wet tracks, moss and mineral stains. `creek-banks.js` places scanned boulders, debris and vegetation around the spring. Rebuild the island lighting when those shapes or placements change.

At the 82 cm lip, `cascade.js` divides that flow across up to 16 parcels per tick using surveyed depth and forward speed. On entry or a time jump, the surveyed paths seed an already flowing column. During play the solver advances each parcel from its current position and velocity. A paused camera visiting an inactive spring uses an isolated survey sample.

Moving toward the pool between 18.5 m and 16 m prepares at most 12 rows of paths and runoff per draw. The survey never injects historical impacts into the pool. Pressure and the full eight landing ticks start at 16 m. A brief step back across that boundary keeps the live solve for at most 11 ticks within half a metre. The mesh, foam and spray follow that same clock so a quick return preserves bubble ages and never replays a splash. A longer retreat parks the solver. Direct arrivals, time jumps and obstacles in the chute still have a complete startup path.

The game caps a live frame at 180 ms. That spans up to 11 water ticks at 60 Hz, all covered by the strike history. Treating an ordinary slow frame as a time jump used to rebuild 153 rows each draw. After a backlog longer than the eight startup ticks, keep the final GPU prediction and suspend the optional mid-frame wait for one simulation second. This avoids [repeating catch-up work](https://gafferongames.com/post/fix_your_timestep/) while preserving every fixed step. Run `node tools/check-creek-continuity.mjs` on a built game for the touch approach and repeat with `PC=1` for the desktop entry.

`cascade-fluid.js` predicts the next 60 Hz step. `particle-pressure.js` bins predicted positions in three dimensions and builds symmetric pairs with at most 40 neighbours per parcel. The main flow and detached runoff within 10.8 cm share pressure, viscosity and weak cohesion. `gpu/spring-fluid.js` runs two iterations based on [Position Based Fluids](https://matthias-research.github.io/pages/publications/pbf_sig_preprint.pdf). Only compression produces density pressure. Opposing impulses are weighted by volume so a small drop can join a much heavier stream.

The GPU predicts the next tick in the same submission as the pool. For parcels already sliding on a rock, `gpu/spring-rock.js` projects the corrected velocity onto the local slope using the same cross sections as `falls-rock.js`. The CPU sweeps the current stone and body positions, resolves new contacts and delivers each arrival once. It can evaluate the full step locally during a seek or when the GPU is busy.

`native/pressure.cpp` builds the ordered pairs in the upload buffer. The local solver can use that same graph for late steps. Within a single solve it computes each pair's initial separation once. Both projections reuse it in the original pair order and apply their own offsets. It uses double precision for accumulation and rounds the correction arrays to Float32 like the JavaScript fallback. Regenerate `src/pressure-binary.js` with `node tools/compile-pressure.mjs` using the same Zig toolchain as the shore kernel. Run `node --test tests/particle-pressure.test.mjs` to check the graph and both pressure passes against JavaScript.

Around the plunge pool, the island parks the distant fixed beach survey,
sand and tide pool as on the ridge. The creek, lower spring, moving window
and nearby exterior sectors keep their clocks. At the falls, the curtain is
built only when visible, without a speculative mesh worker wait. A 75 cm
margin prevents repeated restarts near the bend. On exit the beach resumes
with bounded catch-up, not a replay of the entire visit. The beach can
therefore have a different distant foam history after a waterfall trip.

At 30 Hz, the first tick can dispatch a second prediction while the coastal grids run. An independent readback slot keeps late results out of the following frame. The fallback timer targets half the cost of recent local pressure solves, rounded up to 1–2 ms. Three consecutive misses suspend the extra dispatch for two seconds while the usual prediction and both physics ticks continue. The mesh worker receives the final tick. Pausing flushes the outstanding step and resetting cancels it.

`gpu/spring-pool.js` advances wave speed, viscosity, foam and fresh air for the 4,552 wet cells. The CPU corrects each affected cell and its direct neighbours for impacts since the prediction. Only height participates in the diagonal terms, and an impact changes velocity before height. The mean correction and surface lift run in the original order so every collision and the atlas use the same water level.

Each collision with the moving pool transfers a pressure impulse. Air entrainment depends on roughness and the incoming velocity relative to the local wave's slope and rise. Thicker, rougher streams have a greater chance of producing splash fans, spray and mist. At a rock edge, `cascade-film.js` transfers part of the parcel into a wet groove according to its speed, load, cross slope and the shape of the undercut. The film carries that same water down the face at 60 Hz. Local folds steer it sideways, a sharp turn releases it and another surface can catch it. Count both outgoing jets and runoff in the pool budget, including the water gathering at each lip and slow parcels that outlast the main sheet's history.

Free runoff crosses the pool between ticks. `cascade-film.js` intersects its ballistic path with the slope between two samples of the most recent water surface. It samples the surface again at the crossing and uses the same location and arrival speed for the pressure impulse and splash. A stone can intercept the drop first. After a deflection, the pool check uses the corrected endpoint. Only the mesh follows the short list of airborne beads. The full spray history still delivers re-entry impulses.

`cascade-sheet.js` reconstructs one open surface across the lip. In this chute the sum of horizontal travel and vertical drop increases around each bend, so it and the lateral position form a grid in metres. Each parcel distributes volume and motion along its local tangent. Wet cells share vertices and the outer contour follows the thickness threshold between samples. The grid represents one main layer per cell. Separate rock films and drops can pass underneath. The mesh does not feed back into discharge or collision timing.

`cascade-coating.js` accumulates attached runoff on the surveyed crowns and walls of each tier. Filaments sharing a wet patch add thickness before lighting. The filter, normals and triangles follow the same links between wet samples on a single block, stopping at dry stone, obstacles and sharp depth changes. `cascade-sheet.js` estimates how much of each patch is submerged in the main flow using only curtain cells that actually draw.

`cascade-flight.js` groups airborne runoff by proximity, independent of the grooves it came from. The flight time since contact, local discharge, speed and relative motion control the width and strength of the connecting neck. As it drains, a bead grows on the parcel's trajectory. `cascade-sheet.js` adds coincident flow to the main curtain, keeps a sparse second layer for recessed falls and shares indices where the layers meet. The worker receives the same time in flight and partial drop sizes as the local path. These are surface estimates. Pool impacts still use the original parcels.

`cascade-skin.js` draws the film and falling sheets in one indexed mesh. Path values −5 through −3 encode the rock film's wireframe corners, −2 through −1 encode the sparse sheet's corners, zero to one identifies the curtain, two through three identify fans and four identifies beads. `waterfall.js` decodes the corner labels before interpolation. Both falling layers share shading, lateral position and launch time across a join. Only an exposed tear curls the reflected light. A visit uses the island wave seed. Verification uses a repeatable seed.

`cascade-froth.js` tracks visible bubbles in the sheet and runoff. Impact speed and roughness replenish froth at contact. It drains faster in free flight than on stone. The mesh carries this value in `flux.z`. The pool still receives the original trapped air and momentum. `cascade-packet.js` selects roughly half the airborne drops for display from their launch data. Both the worker and the local mesh follow the same selection. Returning spray still delivers all rock wetting, bubbles and ripple impulses.

Full jets overlap a little farther across the sheet than draining margins. At a tip, the contour turns between the two thickness crossings. The depth around each vertex tapers optical coverage before a thin cell disappears. At fixed distance down the sheet, X and Y move in opposite directions. The reconstructed normal follows that tangent even halfway around a lip.

The shader shades broad folds separately from the smaller moving bubble pattern. At impacts, entrained air gives the caps a white backing. As that air vents, clear water shows through. The same instanced mesh seats larger caps on the pool and the draining rock film. The sign of the instance height distinguishes a pool cap from a ledge cap. The smaller bubbles follow the local coordinates of each patch.

On the approach to the falls, the walker and chase camera use the scanned stone surface. Each tread can lead to another on the same mesh. Forward movement checks the next landing and handholds before starting a mantle or high step. The top landing can straddle rock and the feeder bed.

Near the chute, the creek requests the current pose from `traveler.js` before advancing the water. Both camera modes use the same 15 body capsules, including separate hands and feet. The 60 Hz solve interpolates both endpoints between poses, finds the nearest point on each moving segment and uses its velocity for deflection. The mesh, spray and draining foam use the same boundary. The later camera update reuses the pose. Surface foam is a shallow patch aligned with local flow. Its cover erodes as it drains. Bubbles under water retain separate geometry.

Throw a rock with **F** or the rock button while aiming at the waterfall. The starting aim reaches a lower boulder. Aim higher for the upper rocks. `cascade-stone.js` samples the stone's lower hemisphere and forward rim against the rock triangles so it can lodge across a crack or glance off a steep face. The rock stays until the next throw or reset. The stone and nearby rocks use ellipsoids for fluid contact. `cascade-contact.js` sweeps each particle relative to these moving boundaries. Between impacts, parcels follow gravity. A strike sends a thin film along the local slope. A jet that clears a block keeps its momentum across the gap and sends no impulse to that rock. After contact they carry their own velocities through the remaining drops. The displaced particles drive the mesh, new splash sites and the pool's pressure field. `cascade-foam.js` attaches foam to wet stone, follows the slope of each groove and transfers draining foam into the moving pool. Small secondary strikes produce short-lived caps. The water does not move the rocks or push the player.

The steady current already accounts for the mean discharge. `creek-water.js` solves disturbances around it at 60 Hz using a nine-point stencil, finite-depth wave speed at a representative wavelength of 1.26 m, and velocity diffusion. Each jet or stone entry distributes its impulse over nearby connected wet cells. Horizontal momentum steers the displaced water and carries both fresh air and longer-lived surface foam. Downward pressure holds the centre of the jet low while trapped air lifts the shoulders. This lift affects contact, bubble geometry and the rendered surface without adding water to the wave solve.

The survey shares the coast atlas. The full-resolution pool rectangle carries height, bed depth and surface foam. In the half-resolution current rectangle, RG retain the steady velocity, B carries fresh air and A measures actual lift after jet pressure. A tent filter centres both signals on the current samples. This separates the submerged cloud from the longer-lived surface film without another texture lookup. The two island ripple grids resolve smaller impacts and reflections. Their slopes also steer projected sunlight. Submerged bubbles follow local impulses, drag and buoyancy. The model approximates three-dimensional flow near the jets.

Use the smallest scale that represents the change. src/surf.js, sets.js and wave-layout.js define the large waves and shoaling. swash.js owns the shared coastal state. shallow-water.js, tide-pool.js and spring.js solve the local water and transport. rock-flow.js, rock-contact.js and foam-trails.js handle boundaries, wetting and foam. wavelets.js handles both the shore grid and a moving interaction patch. wake-input.js injects limb and object motion, wake-field.js propagates waves and transports bubbles and momentum, and stone-entry.js builds the transient crown and jet. See [wake integration and tests](WAKES.md). spray.js detects breaking water and drains wet ledges. rock-sheets.js follows climbing films at impacts. breaking-front.js and foam-clusters.js carry the visible bubbles with the moving front. sea-haze.js, air-bubbles.js and bioluminescence.js handle mist, entrained air and emission. Keep impact position, time, energy and wetness consistent across systems.

The [island surf guide](ISLAND-SURF.md) covers the travel-time field, the two overlapping shoreline grids, the moving interaction region and the offline crossing test. The game constructs `new Swash(false, true)`. The single-page constructor is for isolated fixtures. Keep the survey coordinates consistent in src/shore-pages.js, src/swash.js and native/shore.cpp.

At the spring mouth, each boundary cell retains a fraction of its original water and replaces the rest with the corresponding fraction of the incident ocean column. Mix momentum and freshwater by the depth each contributes. The stream's tracer is freshwater. Surface foam has a separate lifetime that shortens in fresh water. While the coast sleeps, the next splash or wake applies the missed decay at the last local concentration. Replayed waves supply new air.

The optional native/shore.cpp kernels run as embedded WebAssembly through src/shore-kernel.js with typed views and a JavaScript fallback. Inlet samplers cache shape and bed terms. Moving the shoreline window refreshes those terms and groups its links by survey sector. Wave heights, rise rates and swell still follow the live clock. The normal build needs no native compiler. For kernel edits use Zig 0.13.0 with `node tools/compile-shore.mjs` and include src/shore-binary.js. Test both implementations and compare at equal simulation times. See [measurements and regeneration](performance/README.md).

## Sound

The [Web Audio system](SOUND.md) consumes the existing Walker callbacks, wake pose, ledge loads, swash arrays and spring solver after each scene update. src/sound.js owns gesture activation, the stored local volume and visibility. src/sound-field.js aggregates shore measurements and tests acoustic screening. src/sound-scene.js maps those and discrete events to src/sound-mixer.js. There is no audio dependency in physics or rendering. Rebuild src/sound-clips.js and the six Ogg files together with tools/sound-bank.py when replacing recordings. Preserve offline export and local serving for new media types.

## Asset dependencies

| Edited source | Revisit |
| --- | --- |
| Terrain, wave bands or coastline | Run `node tools/wave-field.mjs` for swell.png. Check the creek, wet line, collisions and the camera path. |
| Registered rock or wet prop | Update src/wet-assets.js, model and maps. Regenerate drainage with `node tools/rock-drainage.mjs`. Check both contact and reflected geometry. |
| Rocks, terrain, palms or canopy | Recheck the [lighting bake](LIGHTING.md#reproduce-the-bake), [nearby leaf shelter](CANOPY.md#rebuilding-the-assets), placement and shadow bounds. |
| Leaf silhouettes, attachments and material maps | See [plant references and generation steps](FLORA.md). Regenerate the three light and shelter fields after changing geometry or opacity. |
| Atmosphere table | Run `node tools/bake-sky.mjs` and include src/twilight-data.js. |
| Swim actions | [Blender and Rigify authoring](ANIMATION.md) and the [Codex MCP tools](../tools/animation/bridge/README.md). The shipped rotations follow the physics stroke in src/stroke-clips.js. |
| Traveler mesh | See [rig and asset preparation](TRAVELER.md). Retest wading and swimming in both cameras. |

Game-ready GLB, PNG and WebP inputs are tracked under public/assets/. The [credits](../public/credits.txt) ship with the game. High-resolution originals and one-off generator toolchains are optional. Consult [the preparation commands](../README.md#art-sources) before rebuilding. Avoid rerunning all bakes during a normal setup. Some older scripts default to tracked docs/ paths.

## Evidence and release

Run the same route cold and after ten minutes. **B** runs the timed walk. Record GPU, actual drawing buffer, mean and P95 frame time, long frames, draw calls and pass timings where available. Use matching view, orientation and time of day. Include the inland turn, a low water angle and a look back toward the beach. [Opening measurements](performance/opening/README.md) distinguish startup stalls from warm throughput. Desktop touch emulation and Linux SwiftShader cannot establish phone or laptop frame rates.

Only dist/ is served publicly. The optional worker/walks.js accepts one invited POST through /api/coast-walk with an existing WALKS binding. Raw captures, tickets and reports stay out of Git. No deployment hook runs on pushes or pull requests. See [hosting and the one-hour report](HOSTING.md).
