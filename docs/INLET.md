# Inlet study

The study is a small, separate creek mouth for comparing browser graphics on the same storm. It uses the project's shallow-water solver and existing art. It has four viewpoints and a repeatable camera path. The playable island, character, save data and public build stay separate.

## Try it

[Play the inlet on Cloudflare](https://anua-cove.jesf777.workers.dev/inlet/). On Android, open the link in Chrome and rotate to landscape for a wider view. The study shares the island's public assets and uses a separate script loaded only on this route.

With the repository dependencies installed, run `npm run dev -- --port 5175` on a free port and open `/inlet/`. To make a portable version run `node tools/inlet-build.mjs` and open `captures/Anua-Inlet.html` in Chrome. The file embeds the models, textures, sound, code and credits. Keep this local artifact out of dist/ and Git.

1. Look out to sea, drag to turn the camera, or use the view arrows. The mouse wheel adjusts zoom. Tap the pool near a fish to disturb it. Sound starts on request.
2. Switch to **Upstream** and start a storm. The rain builds for four seconds. The branch begins to fall at 3.5 seconds, strikes the stream and leaves a muddy patch. Watch fish scatter and regroup as water finds its way past the end of the branch.
3. Switch to **Overhead** and lift the branch. Watch trapped leaves break free. Try dropping it again without rain, then look below the surface. Pause freezes the simulation while the views remain available. Reset restores the original seed.
4. Open the graphics panel to switch renderers and adjust resolution. The study reads the game's stored scale when both share a browser origin. Changes here stay local to the experiment. The long side is capped at 1920 pixels and the short side at 1200 before scaling. Switching renderer reloads the scene. Check the displayed renderer and buffer size after the switch.

## Matched measurement

**Run 20 s comparison** resets the pool and plays a storm through a 1,200-step route. It moves from the trees toward the mouth, looks down at the fallen branch, turns upstream and crosses the surface twice. The route stops if you take control, resize the window or hide the page. At completion the study pauses and displays the result. No results are sent anywhere.

Record the browser, GPU, displayed backend, resolution, frame rate, mean and P95 frame interval, intervals over 50 ms and skipped steps. These are animation frame intervals. A frame can advance up to eight physics steps. Excess wall time counts as skipped steps, so a slow run can take over 20 seconds while still simulating every state in sequence. This measures pacing after the scene opens. Time startup and first input separately.

On the ASUS G16 and Galaxy S26 Ultra, run each renderer after launch and after ten minutes at matching sizes. Track heat, battery use and any resolution or timing changes. Also run the island's own **B** walk as described in [the system map](ARCHITECTURE.md#evidence-and-release). Targets are 16.7 ms and 33.3 ms respectively. The study compares two Three.js backends and cannot predict the speed of the full island's custom shaders.

## What is shared

- [model.js](../inlet/model.js) uses [ShallowWater](../src/shallow-water.js) on a 64 × 100 grid with 16 cm cells and a 60 Hz clock. Upstream inflow and the seaward surge are the two water exchanges. The moving branch raises a local sill, preserving the displaced column. The tracer travels with the solver. Foam advects with the current and a high-water mark drains gradually.
- Leaves and fish have stable IDs. Leaves slide along the obstruction or escape through the open end. The school steers around shallows, reacts to local impacts and seeks shelter downstream. Fish geometry, debris, bark, rain and spray are drawn by [life.js](../inlet/life.js). The obstacle is a hinged approximation. Fish and drifting leaves do not displace water.
- [water.js](../inlet/water.js) sends two small textures from the CPU to the graphics backend. A 256 × 256 WebGPU compute dispatch or WebGL 2 full-screen pass builds the same 16 wind components and rain rings. Reflection, refraction, sediment absorption and foam use the same Three.js nodes. Gameplay never waits for GPU readback. The water has a single height per point. Overturning breakers and volumetric flood debris remain future experiments.
- [landscape.js](../inlet/landscape.js) generates the streambed, headlands, palms and bank placement from fixed coordinates and seeds. The sun casts one dynamic shadow map shared between camera and reflection. [assets.js](../inlet/assets.js) lists the existing files used from public/assets/. See [art and audio credits](../public/credits.txt) and [asset preparation](../README.md#art-sources). The branch, school, headlands and procedural effects are generated at runtime.

## Reproduce the checks

```sh
node --test tests/inlet.test.mjs
node tools/inlet-build.mjs
node tools/inlet-check.mjs
node tools/inlet-check.mjs --webgpu
npm run check
node tools/inlet-check.mjs --hosted
node tools/inlet-check.mjs --hosted --webgpu
npm run check:webgl
```

The browser checks use the local HTML, intercept requests and reject external traffic. The `--hosted` option tests the production files in dist/ with the shared asset URLs. Chromium needs its SwiftShader Vulkan libraries for the WebGPU check. Its test-only flags are unnecessary on a supported hardware browser. Each check requires the requested backend, prints a state digest at tick 420 and captures matched views under captures/. Compare the digests and inspect the opening, impact, overhead, dive, surface crossings and touch layouts. The checks use controlled simulation steps and cannot measure physical device performance.

To review a flow change, [inlet.test.mjs](../tests/inlet.test.mjs) compares two identical storms with and without the automatic fall. It checks reduced flow across the trunk, increased flow in the opening, sediment transport, trapping, release, fish response and the water budget. It also checks display cadence independence, the camera path and the manual branch override.
