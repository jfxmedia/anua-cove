# Anua Cove

[Parallel session workflow](CONTRIBUTING.md) · [Agent instructions](AGENTS.md) · [Current architecture](docs/ARCHITECTURE.md)

[Play on Cloudflare](https://anua-cove.jesf777.workers.dev/) · [Sharing and hosting](docs/HOSTING.md)

Use current Chrome with WebGPU and hardware acceleration on Android or PC. [Play on PC](https://anua-cove.jesf777.workers.dev/pc/) requests the high-performance adapter. The [spring](https://anua-cove.jesf777.workers.dev/gpu/?start=spring&hour=9.7) and [water study](https://anua-cove.jesf777.workers.dev/water/?start=spring&hour=9.7) links open the same island further inland.

All four island links (`/`, `/pc/`, `/gpu/` and `/water/`) default to **first person at 08:30** on the western beach, looking along the shoreline toward the rocks and palms. Reload to return to this view. For a closer look at the waves, choose **Breakers** under **Water tests → Jump to**. Choose **Cove** to return to the opening viewpoint. Use the framed person icon or press **V** to switch to third person. Tap the eye or press **V** again to return. The sun or moon opens the 24-hour slider, camera selector and performance tools. All rendering, movement and water run on the device.

Open the gear, then the sliders for **Cove settings**, or press **M**. Choose **Graphics** for image settings, **Island** for time, camera and sound, or **Tools** for performance tests, water controls and renderer details. **Show performance** is available on every tab.

**Graphics → Super resolution** starts at Native for a new profile. Try **Automatic** for a 30 FPS phone or 60 FPS desktop target, or **Quality** for a fixed 75% input. The percentage is per axis. The readout shows scene size → display size. **Custom** opens manual scale and the phone shortcuts with temporal reconstruction off. Your browser remembers your selection. See the [reconstruction guide](docs/performance/MOTION-INPUTS.md).

**Effects** controls reflections, contact lighting and underwater sunlight separately from the main scene. Phones start at **Balanced**, PCs at **Full**. **Economy** reduces these three effects further. Your choice persists in this browser. Look for translucent wave crests, streaks through the rock gap and foam breaking into rings as the tide drains. See [the shore comparison](docs/SWASH-INTERACTIONS.md#rendered-water).

**Reflections** starts on **Adaptive** for phones and **Standard** for desktop. Adaptive can reuse the last reflection during a heavy shore update when the camera moves slowly. The size of the reflection, plant density, moving shadows and water simulation stay the same. Choose Standard to compare refresh timing. Your browser saves this separately from resolution. See the [mobile performance audit](docs/performance/MOBILE.md).

[Phone view](docs/start/public.png) · [Desktop view](docs/start/local.png)

**Return to trail** and the timed walk both start on the inland jungle trail. They keep the selected perspective and reset zoom so runs can be compared. To [cross the island](docs/ISLAND.md), choose **Return to trail**, turn around and walk past the banana groves to the far beach. The whole island is open to exploration.

[WebGPU and ocean texture capacity](docs/WEBGPU.md#texture-capacity)

[Waterline fix, palm shadows, wet reflections and matched camera tests](docs/WATER-LIGHT.md)

## Listen to the shore

Click, tap or press a game key to start sound in Chrome. The speaker and volume slider in **Cove settings** remember your choice on this device. Turn beside the rocks to hear the surf move across the stereo field. Try the same throw in the jungle pool, then swim out and dive. **B** starts a repeatable walk with sand, shallow steps and a stone entering the sea at about 34.4 seconds.

[Sound implementation, recordings and test procedure](docs/SOUND.md)

## Read the wake

The top-left readout shows FPS, mean and peak frame time over the latest sample, effect preset, render scale and internal resolution. Press **I** or use **Show performance** in settings to toggle it. Open with `?stats=0` to start with it hidden. The Windows launcher requests a **1400 × 840** window on each fresh launch. Ordinary tabs keep their existing size.

Wade into the creek and look back downstream. The same surface model follows the traveler out to sea. Try throwing a stone near the edge of the pool or a boulder. See [wake physics, measurements and object integration](docs/WAKES.md).

## The six-hour island clock

Tap the sun or moon to set the time. One island minute takes 15 real seconds. Day and night last three real hours each. The clock keeps running while the tab is in the background. A fresh game or reload starts at 08:30 unless the link specifies an hour. Press **P** or tap **Pause** to freeze the island and fly the camera. Resume to return to the traveler at the same island time. The automated walk always starts at 09:42, then returns to your clock.

[Rendering and shoreline measurements, sky research and device checks](docs/performance/README.md)

## Night surf

Set the clock to **21:00** and look past the western rocks. Watch for small blue patches gathering in the moving crest. The bright water breaks up as the roller collapses and the foam outlasts it. Walk in on the right, drop a stone or swim, then compare the same actions upstream at the spring.

[Footage references, implementation and test captures](docs/bioluminescence/README.md)

## Walk from spring to sea

[Compare the renders](docs/spring/compare.html) · [References, tests and adding wet objects](docs/spring/README.md)

From the regular start, turn right along the beach and go past the large boulder. Follow the creek inland. The stream bends left into a gravel pool just beyond the old spring. From that bend it’s 50 feet to the underground source above the [jungle falls](https://anua-cove.jesf777.workers.dev/?start=falls&hour=12). A short spring run spills six feet over a narrow lip. Wade in across the shallow gravel shelf. Just under the falls, the bottom drops into a hollow about 3½ feet deep. Watch the bubbles dive with the jets and rise around the edges. Use **Water tests → Jump to → Jungle falls** to start in the shallows. At the outlet, watch foam turn back toward the sea as the larger waves retreat. Use **Water tests → Jump to → Cove** to return to the starting view.

To climb the waterfall, face the middle of the falling water and keep moving forward with **W** or the left stick. The traveler climbs each shelf on the way to the spring. Pull back during the first reach to stay in the falling water, or back down from the top to return to the pool. Press **V** or use the camera button to watch the flow split around the traveler.

![Two bends across the beach with the sea beyond](docs/spring/creek.png)

## Watch the western slab drain

[Compare five moments](docs/runoff/compare.html) · [Full resolution](docs/runoff/dense/21.4.png)

Keep the camera still as the foam recedes. Look where the sun catches the left shoulder of the nearer slab.

The drainage paths come from the registered upright objects, including six boulders, pebbles, shells, coral and driftwood. The bake uses mesh geometry and any available relief and occlusion maps. A priority flood finds the lowest way out of a hollow. Tributaries add their flow together, and the path to the outlet sets the timing of passing pulses. The scan maps store local water retention and flow. The shader uses filtered samples across each channel to bend the reflection, so the moving waterline never gets differentiated in screen space. A receding wave leaves mobile water, pockets of moisture and a damp stain with different lifetimes. Drops can separate at exposed channel lips after overtopping and rejoin the existing splash and wavelet systems.

This is a surface model. The paths are precomputed, and the wave history controls their strength in real time. A tilted or deformed scan would need its drainage recomputed. The [shoreline bake](docs/ISLAND-SURF.md#beach-scans) packs the new beach materials and meshes. Rebuild after changing a source scan with `node tools/rock-drainage.mjs` and `npm run build`. Maps and lip positions are included in the project.

[Reproduction and measurements](docs/runoff/README.md)

## Swim out and look back

[Compare five rendered views](docs/swim/compare.html) · [Water research and measurements](docs/SWIMMING.md)

From the western rocks, head into the water to the right of the slanted boulder. From the trail, pass the main boulder on its left. At chest depth the traveler treads water. Push forward for a head-up breaststroke. Press **V** to see the hands gather, heels draw up and legs whip together. Release movement to tread in place while the current carries you. On touch screens the up arrow changes to a down arrow. Tap it or press **Space** to submerge. Look down or up as you swim to steer vertically. Press again to surface or stop swimming for a few seconds to float up. In first person, look up to see the sky refract through the waves.

Each visit starts with a fresh sea. Small incoming crests are usually a few seconds apart. Watch them split at the western shelf. Water stays in hollows as the surrounding sand drains. Where currents turn around ledges or collide, foam gathers in a web that opens as the water slows.

![Morning glints at the edge of the cove](docs/swim/shore/sparkles.png)

## One graphics configuration

Every phone and computer uses High with the full vegetation, mesh detail and 3072 × 3072 moving shadow map. Advanced ambient occlusion, contact shadows, sky visibility, direct sunlight, exposure and reflections stay active. The renderer requests four samples for antialiasing when supported. The default uses the browser's device pixel ratio up to hardware target limits. Lower render resolutions scale the 3D view and keep the controls at display resolution. The game never changes the selected percentage automatically. Saved links to older graphics modes open with this configuration.

**Temporary lighting comparison** — Tap the lightbulb beside the clock or press **G**. A mint background means global illumination is on. It starts off on every load. First use fetches a 7.13 MB map of bounced light. Try toggling beside the shaded face of the boulder and under trees facing bright sand. Each timed walk keeps the chosen lighting mode and includes it in the local results.

The water uses the highest former settings for caustics, reflections and wavelets. Mist stays on. The foam multiplier is 150%, the top of the previous slider. See [the landscape menu](docs/high/touch/landscape-panel.png) and [the performance log](docs/walk-swim-loaded.json).

## Follow a wave

[Scrub the wave comparison](docs/rollers/compare.html) · [Shore observations and measurements](docs/ROLLERS.md)

The slow swell now runs beneath a sequence of smaller waves. Wait for the first crest to split near the boulder and see how far the next one travels. The beach and the west inlet share the same arrival times. The local pool responds to each rush independently. The earlier pool replay below was captured before the change in swell.

![Small spilling breaker at the public High start](docs/high/live.png)

[Scrub the wave and read both depths](docs/pool/replay.html) · [Water model and measurements](docs/TIDE-POOL.md)

At the west inlet, a narrow rock shelf separates the sea from a hollow in the sand. Watch foam turn as the rush reverses. Press **F** or tap the stone and ripples icon and walk forward through the gap. The water level, current, foam and wet stone here use a shallow-water simulation. Reset returns to the trailhead.

![Anua Cove on High at the western inlet](docs/pool/live.png)

[Compare wavelets and wet stone](docs/wavelets/compare.html) · [Research, solver and measurements](docs/WAVELETS.md)

At the reef, watch the reflection beside the nearest rock, then throw a stone into the water. The incoming swell, drips from wet ledges, footfalls and stone impacts meet in one local wave field. The rock face holds a film and a longer-lasting stain.

The ocean is a displaced triangle mesh. A local 768 × 336 GPU height field takes steps of 1/60 s and changes the height and slope of that surface. Diffraction around rocks, overlapping impulses and damping all occur on the grid. Short-lived analytic rings add definition around new impacts. Two shallow-water grids integrate at 1/120 s, with 80 × 72 cells at the west inlet and 48 × 44 cells over the sand hollows. The solvers cap catch-up work on a stalled frame.

Airborne drops are individual point particles with gravity. Up to 770 can be active. A drop can wet stone, dampen sand or disturb the water. Large enough returns add waves and bubbles. Foam travels with the current, with up to 2,360 extra surface patches in the west pool. Wind carries mist on small transparent planes. These techniques approximate spilling waves and splash. The mesh has one water height per point, so it cannot fold over into a hollow breaking barrel.

[Drag to compare](docs/surf/compare.html) · [Water, research and checks](docs/SURF.md)

![Sunlight under the moving surface in High](docs/surf/high/sun.png)

[How the lighting works](docs/LIGHTING.md) · [Drag to compare the two builds](docs/lighting/compare.html)

![Breaking wave on the shore in High](docs/surf/high/surf.png)

[Wet surfaces and footprints](docs/MOISTURE.md) · [Interactive waterline readings](docs/waterline.html) · [Forest walkthrough and field test](docs/UNDERSTORY.md) · [Jump](docs/jump.png) · [Leaves in first person](docs/leaves.png)

Wade in just left of the main boulder. Walk back toward the palms, stop on dry sand and turn around. Look down in first person to see the damp heel, arch and toes on the way back. Watch how a new breaker changes the lowest prints. At the rock, the gloss fades before the stone loses its darker stain.

[Wet tracks](docs/tracks.png) · [Rock wash](docs/runup.png) · [Retreating wave](docs/drawdown.png) · [Wet leaf tips](docs/rainforest.png)

## Play the included build

With Node.js 22.12+ installed, open a terminal inside this folder and run

```sh
node tools/serve.mjs
```

Open [the local cove](http://127.0.0.1:3000/) in Chrome on that computer. This serves the included `dist` directory on loopback with no package installation. Stop it with Ctrl+C. The public HTTPS site serves the contents of `dist`. The Cloudflare link is independent of the temporary Codex Cloud preview. A phone's own loopback address refers to the phone.

The separate single-file download embeds the code and models. Save it as an HTML file, then open it in Chrome where local scripts are allowed. Some managed browsers and Android file handlers restrict local HTML. Use the HTTPS preview or the local server in that case.

## Install on a Windows laptop

Open the public site in Chrome. Press **M** and select **Install Anua Cove** if Chrome offers it. You can also use Chrome’s **⋮ → Cast, save, and share → Install page as app**. Pin the app to the taskbar. On Windows the installed app and the original launcher both open [Anua Cove for PC](https://anua-cove.jesf777.workers.dev/pc/). WebGPU starts on the western beach with enhanced water.

Reload or relaunch after a release. The small number under the game name matches all live pages and appears in copied coast walk results. Each publish advances the number by 0.001. The local single-file copy stays at the version you downloaded.

### Request the dedicated GPU for Anua Cove only

On a dual-GPU Windows laptop, double-click [Anua Cove.cmd](tools/windows/Anua%20Cove.cmd) each time to play. The [included guide](tools/windows/Readme.txt) also gives a manual shortcut. This launcher opens the same online build in a dedicated instance of installed Chrome. Leave ordinary Chrome and Windows graphics settings alone. There is one Cloudflare deployment. The launch file stays on the PC and contains no game code.

Chrome uses the [data directory](https://chromium.googlesource.com/chromium/src/+/refs/heads/main/docs/user_data_dir.md) to [separate browser instances](https://chromium.googlesource.com/chromium/src/+/refs/heads/main/chrome/browser/process_singleton.h). The launcher supplies a fresh data directory under local app data and requests the [high-performance GPU](https://chromium.googlesource.com/chromium/src/+/refs/heads/main/content/browser/gpu/gpu_process_host.cc) for that instance. The preference covers any windows in that instance. Keep it dedicated to the game and close it after playing. A normal Chrome tab or installed web app opened from your work profile shares its GPU selection. The PC page requests high performance. The browser and operating system choose the GPU.

Press **M** to check the renderer and internal dimensions. GPU availability depends on [Windows adapter selection](https://chromium.googlesource.com/chromium/src/+/refs/heads/main/gpu/ipc/service/gpu_init.cc), browser support and laptop power settings. On [ASUS laptops](https://www.asus.com/us/support/faq/1043747/), Eco mode can disable the discrete GPU. Compare the same first-person walk on AC power using **B** at matching resolution.

The camera remembers a separate zoom for each view during play. First person changes the field of view without moving the player. Third person adjusts the follow distance and pulls closer around collisions. Use **Esc** to release mouse capture for the toolbar. **V** works while the mouse is captured.

### Choosing a faster PC renderer

An [Electron](https://www.electronjs.org/docs/latest/) executable bundles Chromium. [Tauri on Windows](https://v2.tauri.app/reference/webview-versions/) uses Edge WebView2. Moving this WebGL game into either wrapper still runs web shaders. Compare the 40-second walk section and GPU timings first. If shadows, water or vegetation dominate, measure the same view and resolution with one revised pass in WebGPU. If a native implementation warrants a separate download, reuse the portable terrain, models and C++ shoreline solver and benchmark a [wgpu](https://wgpu.rs/) or [Dawn](https://dawn.googlesource.com/dawn/+/refs/heads/main/README.md) Direct3D 12 prototype. A native build would also need Windows packaging, signing and delivery.

[Chrome installation guide](https://support.google.com/chrome/answer/9658361?hl=en&co=GENIE.Platform%3DDesktop) · [Windows graphics preference](https://support.microsoft.com/en-us/windows/optimizations-for-windowed-games-in-windows-11-3f006843-2c7e-4ed0-9a5e-f9389e535952)

## Playing in landscape

On a phone held upright, tap the gear, then the rotating phone icon. Hold the phone sideways. Chrome requests fullscreen and a landscape lock. If rotation is blocked, the game turns the whole view and both thumb controls together. In that case, turn the top edge of the phone to the left. Tap the inward corners in the gear panel to exit. When Chrome already has a wide viewport, the game uses it directly. Desktop Chrome keeps a single view that follows the window.

[Portrait button](docs/high/touch/portrait.png) · [Wide layout](docs/high/touch/wide.png) · [Touch and orientation checks](docs/high/touch/checks.json)

## Controls

| Action | PC | Touch |
|---|---|---|
| Walk or swim | WASD or arrow keys, Shift to move faster | Start on the bottom-left stick. Keep dragging beyond its edge to move at full speed. |
| Run and steer | Hold Shift while moving | Hold the runner above the rock to run forward. Slide left or right to turn, return to center to straighten up, and release to stop running. |
| Orbit or look | Drag, or click for mouse capture and Esc to release | Drag anywhere on the scene outside the stick, including while walking |
| Switch between third and first person | V or the framed person / eye icon | Tap the framed person / eye icon |
| Cycle through Cove → Falls → Mid-trail → Summit → Cove | N or the map pin | Tap the map pin below the resolution button |
| Pause and fly the camera, or resume play | P | Tap the gear and then Pause. Tap Play to resume. |
| Free Look without stopping the world or sound | O or the plain eye, again to return | Tap the eye above Run. Tap again to return. Pause and Play keep your flying viewpoint. |
| Fly while paused or in Free Look | WASD and mouse look, E or Space to rise, Q or C to descend, Shift for speed | Use the stick, drag to look and hold the up or down arrow |
| Zoom | Roll the mouse wheel forward to zoom in or backward to pull out | A connected wheel works here too |
| Climb a reachable ledge | Keep walking forward | Keep pushing the stick forward |
| Jump, grab a trunk or reach for a ledge from rest | Space | Tap the up arrow |
| Climb up or down a tree | W or S, or ↑ or ↓ | Push the left stick up or down |
| Shimmy around a tree | A or D, or ← or → | Push the left stick left or right |
| Hang by both hands, then let go | Space, then Space again | Tap Jump on the trunk, then the down arrow |
| Push off a tree before hanging | F | Tap the right arrow in the stone slot |
| Vault a low, narrow obstacle | Run straight at it with Shift | Turn Run on and push forward |
| Back down before the final pull-up | S | Pull back on the stick |
| Dive or return to the surface while afloat | Space | Tap the down arrow, then the up arrow |
| Toss a stone | F | Tap the stone and ripples icon |
| Send a big wave | Press L | Tap the gear, then the wave |
| Adjust volume or mute | M, then Sound | Settings, then Sound |
| Change island time | M or the sun / moon | Tap the sun / moon |
| Return to the jungle trail | R | **Return to trail** in settings |
| Toggle performance text in the top left (on by default) | I or settings | **Show performance** in settings |
| Run the measured route | B | **Coast walk → Run** in settings |
| Hide or restore the interface | H | Fullscreen icon keeps the touch controls available |

The big wave control sends one swell into the regular surf. It takes 12 seconds to complete. Pressing again during that time leaves the wave alone and queues nothing. The island benchmark also uses this control for its Big wave section.

Keep walking into a rock or log to climb it automatically when there is room to stand on top. Low steps stay part of the walking stride. You can also press **Space** or tap **Jump** to reach for a hold. [How rock climbing works](docs/TRAVELER.md#rock-climbing)

Face a coconut palm at its base and press **Space** or tap **Jump** once. The traveler hops onto the trunk and holds on with both arms. Use the left stick or **WASD** to move up, down or around the trunk. Release the stick or keys to hold your position. Press **Space** or tap **Jump** again to hang by both hands under the trunk. Press once more to drop. From the original grip, you can instead press **F** or tap the right arrow to push off, or move down at the base to step off. Press **V** or tap the eye to watch the footwork. [How tree climbing works](docs/TRAVELER.md#tree-climbing)

Walk close enough that the stone will land in the water. Sunrise is at 06:00 and sunset at 18:00. Early morning has the strongest ground mist and most frequent drips. Watch a hanging leaf when you brush past it, then turn back to see it recover. Use `?hour=7.1` for 07:06, or `?hour=17.4` for 17:24. Add `&start=palms&view=first` for a close view under the palms. The camera moves in around obstructions. In first person the standing eye height is 1.62 metres. The original beach is about 30 metres wide. The opposite shore lies about 65 metres inland. Movement slows while wading, then changes to swimming. A return current gradually strengthens offshore. Distant islands are scenery.

## Check the first turn

Reload the main game. Immediately turn inland, look both ways and turn back. Stay in the foreground for 15 seconds. **M** shows the longest frame and the number over 50 ms during that opening period. These readings stay local. The [first-turn report](docs/performance/opening/README.md) includes the GPU upload counts and comparison procedure.

## Repeat the same walk cold and warm

1. Start with a cool device. Open [Anua Cove](https://anua-cove.jesf777.workers.dev/) in Chrome. Use landscape on the phone. On Windows, check that the settings panel names the intended GPU. Keep orientation, fullscreen, brightness and power mode consistent.
2. Once loaded, press B or choose **Coast walk → Run**. The 40-second route takes you past the rock into the shallows and turns back. It resets time, waves and player. **Copy summary** gives the five section timings and optional GPU pass timings. **Save measurements** retains the full report. The timed route excludes download and startup. Resizing or hiding the tab cancels it.
3. Let the game keep rendering in the foreground for ten minutes, then repeat with the same camera. Save the second result. Compare mean FPS, mean frame time, 95th percentile frame time and reported internal pixel dimensions. Check how often intervals exceed 33.3 ms on the phone and 16.7 ms on the G16. Those are the requested 30 and 60 FPS targets. There is no automatic quality reduction.
4. To compare the saved files, use the command below in this folder. The tool compares the driver, renderer, camera, resolution, scale, light, reflections, water and hour. It assigns each frame interval to its starting section. The exports also include the raw frame times, splash and wet step counts, water contacts, returning drops, local wave steps and caustic and shadow activity. Normal runs are local. A separate [invited walk](docs/HOSTING.md) offers one private summary upload after an explicit click.

```sh
node tools/compare-runs.mjs cold.json warm.json
```

## Develop

For a prepared cloud checkout, see [Codex Cloud](CONTRIBUTING.md#codex-cloud). For a fresh local checkout with Node 24 (see `.nvmrc`), install the locked dependencies and start Vite.

```sh
npm ci
npm run dev
```

Visit [the development server](http://127.0.0.1:5173/). The following commands run the simulation tests, build the site and create the single-file export.

```sh
npm test
npm run build
node tools/standalone.mjs
```

The main bundle contains Three.js and the custom passes together. Keeping a single JS entry makes the inlined export simple. Vite reports a size advisory at 500 kB. The compressed geometry and maps are the larger part of the download.

### Source map

| Files under `src` | Responsibility |
|---|---|
| `coast.js`, `geometry.js` | Deterministic metre-based layout, terrain height, glTF loading, mesh levels, instances and terrain generation. Y is up. Negative Z faces the sea. |
| `jungle-creek.js`, `cascade.js`, `creek-water.js`, `waterfall.js` | Inland channel, airborne parcels, pool waves and spray. |
| `spring-layout.js`, `spring.js`, `stream-life.js` | Bed sections, freshwater inflow, breaking waves over the east shelf, freshwater fraction, bubbles and leaves. |
| `wet-assets.js`, `rock-outlets.js` | Drainage registry and generated release points for wet props. |
| `tide-pool.js`, `shallow-water.js`, `foam-trails.js` | Local water levels, momentum and foam transport through the west inlet and sand hollows. |
| `sets.js`, `wave-layout.js`, `surf.js`, `rock-flow.js`, `swash.js` | Wave frequencies, measured profiles shared by JS and shaders, scan contours, current, wetness and foam transport. |
| `rock-contact.js`, `wavelets.js` | Vertical spans from rock triangles, wet film and pore history, wave propagation and local pressure inputs. |
| `water.js`, `caustics.js`, `sea-haze.js` | Refraction, reflection, impacts, projected underwater sunlight and mist from stone entries. |
| `material-arrays.js` | Full-resolution terrain layers and separate or packed surf textures. |
| `bioluminescence.js` | Solar visibility, drifting flash response, spray light and local emission in breaking water. |
| `ground-shader.js`, `impressions.js`, `spray.js` | Height and roughness blending, local foot pressure, wave contacts and ledge drainage. |
| `swimming.js`, `swim-pose.js` | Buoyancy, stroke forces, drag, dive, surface and joint animation. |
| `immersion.js`, `air-bubbles.js` | Underwater attenuation, shafts, refraction from below and bubbles. |
| `camera.js`, `traveler.js`, `stride.js`, `footing.js` | First person and orbit, camera clearance, castaway rig, planted feet, surface probes and throw. |
| `shadows.js`, `atmosphere.js`, `surfaces.js`, `light-field.js`, `contact-light.js`, `exposure.js`, `renderer.js` | Daylight and sky, materials, contact shadows, light shafts, metering and render targets. |
| `probe-layout.js`, `irradiance.js`, `radiance.js` | Sky visibility, canopy direction, local occlusion and radiance encoding. |
| `day.js`, `atmosphere.js`, `tools/bake-sky.mjs` | Island clock, solar and lunar lighting, and the offline scattering table. |
| `visibility.js` | View-dependent terrain, vegetation, water and shadow culling. |
| `shore-kernel.js`, `native/shore.cpp` | Shared shore state and the compiled waves, wetting and shallow water kernels. |
| `quality.js` | Shared fixed water parameters for rendering and the measurement export. |
| `vegetation.js`, `garden.js`, `understory.js`, `island.js`, `musa.js`, `thicket.js`, `lianas.js` | Palms, hand-placed planting beds, hanging vines, leaf geometry, ground cover, exposed roots and tree colliders. |
| `brush.js`, `fronds.js`, `dew.js`, `leaf-wind.js` | Intermittent wind, bone and leaf contact, angular springs, attached water beads, drips and floor height for mist. |
| `rock-shape.js`, `rock-floor.js`, `climb-route.js`, `climb.js`, `climb-pose.js` | Scanned stone contacts, support, ledge selection, weight transfer and limb placement. |
| `physics.js`, `collisions.js`, `input.js`, `display.js` | Walking, jumping, projectiles, collision, touch, keyboard, mouse, orientation lock and phone viewport mapping. |
| `route.js`, `telemetry.js`, `main.js` | Scripted walk, frame statistics, settings and frame loop. |

For a second tile, start with another layout in the same world units, offset its origin and ensure heights match along the seam. The current tile origin, bounds and wetness extent are fixed. Replace those with per-tile extents before streaming. Keep the global phase in `surf.js` for a continuous sea. The portable GLBs contain geometry and UVs. Matching textures are applied by name in `geometry.js` and `surfaces.js`.

Wildlife, weather beyond time-dependent humidity and streaming are deferred. A future wildlife module can receive the world scene plus the `land(x,z)` and `swash.level(x,z,t)` samplers, and update agents separately from the player. Local water disturbances can call the existing `water.impact(x,z,time,strength)` entry point. A future animal can leave a track by adding another sole shape to the local impressions pass.

### Art sources

[Marisol](https://anua-cove.jesf777.workers.dev/?start=marisol) is an original interpretation of a three-metre Yucatán alijo pulpero. The face and stepped border are original decorative paintwork. See the [Progreso workshop photos](https://www.yucatan.com.mx/yucatan/2021/07/22/reparan-alijos-pulperos.html) for the wooden construction and contrasting paint. The palm at the western point supplies the mooring position. The boat, line, collision footprint and water cutout follow the same transform in metres.

To prepare the game copy, export the Y-up hull and both oars without the loose gear, bake occlusion into vertex colour and run `gltfpack -noq -si 0.13 -se 0.002`. Combine the primitives, multiply vertex colours by the linear material tints and remap the five UV charts into a 2560-square atlas. Pack colour and tangent X/Y plus roughness as separate WebP files at qualities 86 and 82. The running line uses the cordage patch in the same atlas. The processed GLB and maps are in public/assets.

[Credits and licenses](public/credits.txt) list the Quixel Megascans sets, CC0 scans, materials, sky and derived work. All processed assets are included. See [the traveler and shadow guide](docs/TRAVELER.md) for the character build and animation. For an optional scenery rebuild, the manifest lists upstream URLs and SHA-256 checksums. The full upstream downloads are omitted. The first command needs network access. The remaining commands replace the processed maps and geometry in this project.

The [Megascans pass](docs/FLORA.md#megascans) supplies the shipping foliage, bark, mineral and ground maps. The commands below overwrite them with the base materials before the final scan bake. For a full rebuild, first prepare the separate scan environment, source archives and KTX tools linked there. Ordinary builds use the prepared assets directly.

Only offline ripple authoring needs the following Python environment. Create it from the repository root before the full bake.

```sh
python3 -m venv .venv-ripples
.venv-ripples/bin/python -m pip install -r tools/ripple-spectrum-requirements.txt
```

```sh
node tools/originals.mjs
node tools/pack.mjs
node tools/understory.mjs
node tools/blades.mjs
COVE_RIPPLE_PYTHON=.venv-ripples/bin/python node tools/materials.mjs
node tools/wave-field.mjs
node tools/relief.mjs
node tools/rock-drainage.mjs
.build/scans/bin/python tools/megascans/bake.py originals/megascans
node tools/pack-foliage.mjs
npm run build
node tools/standalone.mjs
```

The capillary image has original transport slopes in RG and periodic optical slopes in BA. The latter redistribute the existing radial slope energy over a directional Fourier spectrum with matched covariance, avoiding the strong fourfold pattern of the former optical field. It is a single RGBA8 texture layer, shared by both sea layouts. The independent `caustic.webp` remains unchanged; relief authoring must not overwrite the BA slopes.

For an isolated ripple bake, run:

```sh
COVE_RIPPLE_PYTHON=.venv-ripples/bin/python node tools/materials.mjs --ripples-only
```

This command regenerates only `capillary.png` from the original seeded authoring field, with the exact decoded-pixel contract checked by `node --test tests/relief.test.mjs`. Omit `--ripples-only` for the complete material bake. On Windows set `COVE_RIPPLE_PYTHON` to the virtual environment's Python executable. Normal development, builds and the game do not need Python or these dependencies.

Regenerate `swell.png` with `node tools/wave-field.mjs` after changing rocks, the beach or the main wave bands. After moving rocks, terrain or palms, [rebuild both visibility fields](docs/ISLAND.md#reproduction). The packer writes `public/assets/light.png` and `public/assets/island-light.png`. Research files in `tools/gi/study` stay outside the browser build. The supplied assets are ready to use.

## Verification and limits

[Launch and reload on desktop](docs/start/local.json) · [Public phone layout](docs/start/public.json) · [Engine comparison](docs/RENDERING.md) · [Timed walk](docs/walk-swim-loaded.json) · [Public game test](docs/swim/release/public.json) · [Touch test](docs/high/touch/checks.json) · [Wave height checks](docs/swim/parity.json) · [Offline frame](docs/start/offline.png)

These checks use headless Chromium on Linux with SwiftShader. The scripted walk samples real animation callbacks. Software rendering produces too few intervals to estimate performance on either target device. The other tests use controlled steps for input and water interactions. The mobile check emulates touch, orientation and denied browser permissions. The offline check supplies the single HTML file as the only document in a network-disabled browser and verifies a 900 × 563 drawing buffer at 125% scale. Thermal behavior and sustained frame rates need measurements on the actual devices.

These are development diagnostics. Every deployment follows the [direct Cloudflare procedure](docs/HOSTING.md#updating-the-cove) and skips browser testing.

To repeat the browser checks during development, set `CHROME` if your Chromium executable is elsewhere than `/usr/bin/chromium`. With packages installed and the prebuilt site running on port 3000, run these separately.

```sh
node tools/start-check.mjs
COVE_URL=https://anua-cove.jesf777.workers.dev/ node tools/start-check.mjs
node tools/swash-study.mjs
node tools/roller-parity.mjs
node tools/shore-check.mjs
node tools/crossing-check.mjs
SHOTS=docs/swim/touch node tools/swim-check.mjs --touch
COVE_URL=https://anua-cove.jesf777.workers.dev/ node tools/swim-check.mjs
node tools/swim-gallery.mjs
node tools/swim-gallery-check.mjs
node tools/landscape-check.mjs
node tools/profile.mjs --after-load
node tools/offline-check.mjs
```

The `?verify` flag exposes a local inspection interface for these tests. Earlier studies in `docs` and their capture tools record older builds, including removed settings. The comparison galleries preserve those original captures. The above commands exercise the current game.
