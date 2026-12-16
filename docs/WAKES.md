# Wading, swimming and stone entry

Press **V** and wade through the spring in third person. Turn sideways while moving and then stop. Look for the leading compression in the reflected canopy, patches of entrained air continuing past the legs, and the surface gradually settling. Repeat on the sea side of the western rocks. **F** throws a stone. On touch screens use the view icon and the stone icon.

## How the water fits together

The large waves and the existing shallow-water and rock-contact models still set the free surface, current, wet banks, spray sources and drying. The original 768 × 336 wave grid still handles scattered waves on the shore. An additional 8 × 8 metre patch stays near the player, including the entire walk up the creek into the pool. Its origin snaps in 5 cm steps. Integer history offsets keep old waves in world coordinates. A damped border absorbs waves leaving it. Outside this patch the coast retains the existing model.

- **Source motion** comes from position changes after collision resolution. Two alternating contacts compress water ahead of the shins or shoulders. Each passes horizontal momentum and entrained air to the flow. Separated vortices move outwards and lose strength. The source drops away when the walker stops, jumps clear or dives below the surface. It resets on teleports.
- **Pressure waves** use a damped finite-difference height equation at 60 Hz. The local Courant number peaks at 0.44. The two most recent heights are fixed-point pairs in RGBA8. The neighbour stencil reflects at a rock intersecting the waterline and stops at a dry bank. Water can pass over submerged ledges. The time-varying level comes from the same shore or spring signal as the static survey.
- **Swirls** come from opposing signed momentum at each flank and short-lived vortices shed along the path. Backtracing transports residual velocity, agitation and air with the local current. The solver limits traces to less than a cell, turns incident current along exposed faces and dissipates tiny byte values. The visible bubbles use these evolving fields to displace and filter surface detail. A clear spring suppresses background sea foam while keeping local splashes.
- **Stone entry** uses the pebble's incident velocity and depth. A depression with a raised rim is followed by an upward return impulse. A dynamic, perforated water sheet forms the crown and a delayed jet. The rim and jet seed a bounded ballistic droplet pool. Large drops excite secondary disturbances when they land. Other destinations include stone contact and wet sand. Horizontal drag during entry feeds a moving pressure source until the cavity closes. The scene depth hides drops behind the body or a rock. The composed water depth hides submerged fragments.
- **Wave impacts** use the rising water and oncoming flow at a rock face. A hard hit fans droplets out from the face and along its tangent. Each shallow basin checks pairs of wet cells on four axes. A rising fold sends spray along the relative velocity of the two flows and seeds paired eddies and a short pressure response. Each 30 Hz step retains up to four separate strikes. Spray can catch up on the last 125 ms when a display frame spans several steps. Adjacent hits within about 62 cm share a 190 ms cooldown. Only the strongest rock and object hits leave a small puff of spray mist for less than half a second. Old foam cannot generate mist.
- **Entrained air** resurfaces in four diminishing pulses over roughly half a second after an impact. Up to 24 sources write only the existing wake input's air channel. This preserves the pressure impulse from the original hit. The surface shader resolves growing and bursting cell rims nearby and filters them down to foam coverage in the distance. Airborne drops stretch in the projected direction of travel. WebGPU draws each point as a camera-facing quad with face culling off and depth tests on.
- **Spilling waves** use [a second surface](../src/spilling.js) along the advancing crest within seven metres. Up to 160 segments share one draw. The eight points in each cross section turn under the lip. Phase and depth vary the collapse along the crest. Only a strong collapse starts a new air pocket and droplets.
- **Retreating swash** infiltrates loose sand faster than the adjacent compacted tracks. The wet film and the last centimetres of water use the same pattern. The solver records the loss in the basin water budget. Run-up and drain history control stranded flecks.
- **Submerged particles** drift in the measured current. Bubbles rise to the moving surface. Shallow impacts also lift grains from exposed sand, which fall back to the bed. Seven optical plumes share the impact clock. The 164-particle pool reserves space for the swimmer.
- **Optics** share resolved height and slope across the visible surface, caustics and wet contact. Underwater refraction, reflected light and nearby foam respond to the same slope. A short analytic capillary term fades within 0.34 seconds. Short waves bend with longer ones, turbulence scatters the projected light and the seabed footprint grows with depth. Direct light through the wave depends on the refracted direction, extinction and shadow. The projector can reuse a completed map less than 19 ms old in a steady view. Changes to coverage, light, immersion, resolution and fresh impacts force an update.

The near field uses two 160 × 160 tiles next to the old grid in each 928 × 336 target. It reuses the two existing passes and the existing ocean sampler. The difference for three RGBA8 targets plus the input texture is 747,520 bytes. The active source upload is at most 102,400 bytes per simulation tick. There is no in-game readback. The crown adds one draw while visible. The 770-drop spray pool is shared with the shore.

Buoyancy and wet contact still use a single height per position. The overturning lip and bubble particles are visual approximations. They do not solve three-dimensional pressure or conserve a separate volume of air. A full volumetric FLIP solve, pressure projection, reconstruction and whitewater pass would need a separate device benchmark and a different compute path. Evaluate that if close-up waterfalls, breaking barrels or submerged jets become central to play.

## Adding an object

The creek branch uses six contacts along the tapered trunk. Each uses the visible pitch and subtracts the current measured just upstream. The raised bed displaces water, while the moving contacts leave trailing vortices. The contacts expire when lifted.

Use the existing wet asset registration and regenerate the drainage data for a static scanned obstruction. For a moving object call `view.water.wavelets.wake.moving(id, x, z, vx, vz, radius, depth, time)` before rendering each frame. Give it a stable ID, world coordinates, horizontal velocity relative to the water, effective contact radius, immersed depth in metres and simulation seconds. Stop sending when the object leaves the water. There are up to 16 simultaneous moving sources within the local patch. This approximates the contact footprint. It does not voxelize an arbitrary moving mesh. For an isolated hit use `view.water.impact(x, z, t, amplitude)`. The stone path also passes `{ kind: 'stone', vx, vy, vz, depth }`.

## Research and tradeoffs

- [FluidNinja LIVE](https://www.fab.com/listings/80fcf53e-49f7-4635-a71c-ba81280c6618) describes a local surface-aligned 2D simulation with velocity-driven shading and particles, attached to the player. This informed the limited footprint.
- [FLIP Fluids whitewater](https://github.com/rlguy/Blender-FLIP-Fluids/wiki/Domain-Whitewater-Settings) and its [diffuse-particle solver](https://github.com/rlguy/Blender-FLIP-Fluids/blob/master/src/engine/diffuseparticlesimulation.cpp) distinguish wave-crest and turbulence emission and spray, bubbles and foam. Here the two airborne populations and surface tracers have separate lifetimes.
- [Epic's fluid simulation overview](https://dev.epicgames.com/documentation/en-us/unreal-engine/fluid-simulation-in-unreal-engine---overview) describes the cost and capabilities of different fluid models. [Three.js GPU water](https://github.com/mrdoob/three.js/blob/dev/examples/webgl_gpgpu_water.html) and [Evan Wallace's WebGL Water](https://github.com/evanw/webgl-water/blob/master/water.js) demonstrate the surface approach in browsers.
- [GPU Gems, chapter 38](https://developer.nvidia.com/gpugems/gpugems/part-vi-beyond-triangles/chapter-38-fast-fluid-dynamics-simulation-gpu) covers backtracing and dissipation. The local flow is a transported influence on a height field. It does not run a full incompressible pressure projection.

All new simulation and rendering code is local. No new engine, paid library, network service or external asset is required.

## Reproduce

With Node and Chrome set up as described in [CONTRIBUTING.md](../CONTRIBUTING.md), run the following commands.

```sh
npm run check
npm run check:webgl
npm run check:pc
npm run check:webgpu
node tools/wake-basin.mjs
node tools/wake-check.mjs
TOUCH=1 node tools/wake-check.mjs captures/touch-wake
```

The last command uses POSIX shell syntax. The harness serves the built files from disk in headless Chromium. It moves the real walker through both water bodies and tosses a stone, then samples the rendered fields and writes PNGs and a report under captures/. Timings in that report include many solver steps and a blocking diagnostic readback. They are unsuitable for estimating device FPS.

In the controlled Chromium WebGL 2 basin at spring coordinates, the squared height integrated beyond the obstacle at 0.9 s was 0.836 mm² m² in open water and over the submerged ledge. It was zero with the exposed wall or dry bank. The near-side reflected difference measured 1.152 mm² m². Total open-water squared height declined from 4.049 at 0.9 s to 0.054 at 3.5 s. These values track wave strength in squared displacement units.

[The shoreline tests](../tests/living-shore.test.mjs) cover wet and dry crests, simultaneous and delayed impacts, the mass budget, projection reuse, submerged transport and branch wakes. For a repeatable cove replay run `node tools/swash-interactions.mjs` and repeat with `REFERENCE=1`. In the first 22 seconds at 30 Hz, the JavaScript and WebAssembly paths both reached 99 visible segments and 193 collapse events. At least one basin recorded multiple strikes in 108 of 661 samples. The replay included the initial sample with the crest observer at x = −2 m and z = −1 m, at 09:42. These are simulation counts. Physical phone and laptop timings still need measurement.

For device timing, close other game windows, launch cold, check the GPU in **M** and record the internal resolution. Use **B** for the 40-second walk. In third person, wade, turn through the disturbed water, stop and throw a stone. Repeat with the same window size, camera and clock after ten minutes in the foreground. Compare the first and second walk means, P95 and frames over 50 ms. The top-bar readings are a rolling sample and **I** toggles them.
