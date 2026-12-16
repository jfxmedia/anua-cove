# Water on the full island

[Open the comparison](https://anua-cove.jesf777.workers.dev/water/?hour=9.7) in Chrome. The link opens in daylight without changing the saved clock. [Anua Cove](https://anua-cove.jesf777.workers.dev/) and the [small inlet](https://anua-cove.jesf777.workers.dev/inlet/) retain their own entries.

## Play

Use the same movement, touch, first-person and third-person controls as in the game. On a phone, turn to landscape to see the banks together. Press Escape to release the mouse before clicking controls on PC.

Open **Settings → Water tests** for the view selector, water mode, branch and comparison. These controls stay out of the play area.

- At **Spring**, drop the branch with the button or **J**. Watch the current around the tip, the floating leaves and the fish. Lift it and follow the plume around the bend.
- Tap **Enhanced** or press **K** to switch to the original water while keeping your camera position. Switching resets the branch and stream. The view selector jumps to the breakers, dive, estuary, beach or jungle. Use the normal swim controls to stay below the surface.
- **Compare** runs the same camera path twice in the full island renderer. Each pass gets a second to settle and 12 measured seconds. It crosses the spring, surf and underwater scenes at 09:42 island time. The enhanced pass drops the branch. Stop with the cross or Escape. A resize or hidden tab cancels the run. On completion the player returns to the selected viewpoint. This resets transient play state.
- **Settings → Wind waves** switches the enhanced short-wave calculation between WebGL 2 and WebGPU if available. Select the backend before starting a comparison. The main renderer always uses WebGL 2. The resolution control reads the same browser setting as Anua Cove.

## Device test

On the Galaxy S26 Ultra and ASUS G16, use the same orientation, render scale and camera settings for each pair of runs. Leave GI off. Run after loading and again after ten minutes. Record the browser, GPU in Settings, actual internal dimensions, wave backend, FPS, mean and 95th percentile frame intervals and frames over 50 ms. Screenshot the results before dismissing them. They stay on screen locally and aren't uploaded. Repeat with WebGPU wind waves where available. Watch for stuttering, shimmer at the shoreline and changes after the phone warms up.

The comparison measures the combined cost of all enhanced effects. Original uses the baseline paths inside this instrumented build. Use the production game's **B** walk for a separate check on the unmodified game. Software rendering in automated tests cannot predict physical device performance.

## Implementation

The build bundles the same game entry with the water mode enabled. The normal production build removes the hooks. Both use the same island geometry, high-quality materials, assets, world coordinates, hardware-independent game logic and controls. The WebGL 2 comparison lives in `dist/water/`. The [full WebGPU renderer](WEBGPU.md) uses the same water mode in `dist/gpu/`.

- [BranchFlow](../water/flow.js) moves a local sill on the 40 Hz spring grid. It preserves the volume of the displaced columns. A separate passive tracer models suspended fines. The water shader reads this field below the stream in unused atlas rows. Freshwater transport is independent.
- The [wood](../water/branch.js) pivots at a fixed bank position. The obstruction approximates the wood and trapped material in a depth-averaged solver. It can be stepped through and does not have rigid-body collisions. Fish steer in the solved current and dart after splashes. Leaves slide along the obstruction. Fish and leaves do not displace water.
- [Wind waves](../water/waves.js) evaluates the same spectrum on a 128 × 128 tile at up to 30 updates per second of simulation. WebGPU dispatches a compute shader and presents its canvas to the WebGL gradient pass. Browser transfer costs can outweigh any savings. No JavaScript pixel readback runs in play. WebGL uses a small render target.
- [Shading](../water/shading.js) refines reflected positions using the existing mirror depth, adds foam along steep advancing faces and integrates scattered light along submerged sight lines. [Spray](../water/crests.js) uses the wave travel field and the game's bounded droplet system. The surface remains a height field. A breaking lip is approximated with shading and particles. The study does not model an overturning sheet of water.

## Reproduction

Use `npm run build` then `npm start` and open `/water/`. For a known baseline pose, open `/water/?start=beach&mode=original&hour=9.7` and `/?start=beach&hour=9.7` at the same resolution.

```sh
npm run check
npm run check:webgl
DRAW_LIMIT=1 W=460 H=280 VIEWS=inland,night,creek node tools/sampler-check.mjs captures/water-limit --water
node tools/water-check.mjs
node tools/water-check.mjs --webgpu
```

Browser tests run offline against dist. Only the offline fixture reads the resolved wave map to compare WebGL and WebGPU. The test drives selected camera times to check poses and UI, so the numbers visible in test captures are synthetic. Keep all captures local.
