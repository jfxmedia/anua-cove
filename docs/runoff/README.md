# Water draining off the low slab

[Open the rock view](https://anua-cove.jesf777.workers.dev/?start=runoff) · [Slide between builds](compare.html) · [Original](before/21.4.png) · [Revised](after/21.4.png)

### What changed

The old film used screen derivatives of a moving, thresholded texture. Neighboring pixels shared the same slope in two-by-two blocks. Sun reflected from those slopes exposed a visible grid. Turning off the added slope while keeping the wet material isolated the cause.

The replacement traces connected drainage channels on each scanned surface and measures their slope with centered, filtered samples. The relief map and geometry guide drainage across texture seams. Speed varies as the water reaches each outlet. Local wave height, contact history and spray drive the wet layer. The original beach spawn and first-person defaults stay in place.

### How to check

1. Run `npm ci`, `npm test` and `npm run build`. Use `npm start` to serve the build on port 3000.
2. Run `node tools/runoff-check.mjs` in a second terminal with Chromium available. Set `CHROME` if the executable is outside /usr/bin. This script captures a touch viewport and asserts the slab pose, active mouths, collision clearance and WebGL state.
3. Run `node tools/runoff-compare.mjs` to check the seven matched pairs against the archived original frames and regenerate the self-contained comparison. For a high density render, use `DPR=3 TIMES=21.4 SHOTS=docs/runoff/dense node tools/runoff-check.mjs`.
4. Run `SWASH_REPORT=docs/runoff/swash.json node tools/swash-study.mjs` to exercise the actual scans through 32 seconds of simulated waves. Regenerating the [drainage data](scan.json) is optional. Run `node tools/rock-drainage.mjs` before rebuilding if a rock mesh or its relief changes.

The [swash run](swash.json) found 677 unblocked outlets across the shore, 29 of them within 1.7 metres of the slab center. At the test ledge, water stayed 8.4 cm below the top during the smaller set and reached 4.5 cm above it during the larger one. Those figures describe the simulated scene.

### Image check

The same camera looks at the western slab in both builds. The sun is set to 09:42, and the 591 × 1070 renders use the same water steps and times. The sample area starts at pixel (224, 370) and spans 86 × 66 pixels on the sunward shoulder. The [measurements](check.json) record mean absolute pixel changes between adjacent columns and rows, split into even and odd boundaries. The score divides the combined absolute difference between those groups by the total contrast. It flags a repeating two-pixel pattern. It cannot measure how realistic the whole simulation looks.

Mean imbalance fell from 0.410 to 0.046, an 89% reduction in this sample. The change was in the same direction at all seven times, including the frame mostly covered in foam. Check the individual frames with the [divider](compare.html). The same comparison also works offline.

### Release checks

- [54 tests](tests.txt) cover drainage joins, drying, drop placement, collisions, movement, camera, swimming and the existing shoreline behavior. The wave-atlas fixtures now release their test data after each case, so the measured atlas and analytic waves can be tested in the same process.
- [Original frames](before/report.json) and [revised frames](after/report.json) use the same levels, water steps, sun angle and camera position. There were no WebGL errors. The render checks use software WebGL in headless Chromium with touch emulation.
- [Cloudflare file checks](deployment.txt) compare the released page, script, style, credits, wave and light maps and all four drainage maps with the local production build. [Offline check](offline.txt) covers the separate HTML file.
- For a device check, open the rock link in portrait, keep still through the first receding wave, then move closer. Pay particular attention to the bright shoulder and the thin paths that merge toward the lower edge. Return to this link after ten minutes and repeat with the same camera and sun. Use the performance display to check for a sustained frame-time change. Physical Galaxy and Windows hardware were unavailable for this check.

A [signed-out browser check](dense/report.json) opened the live rock view in first person at 1182 × 2139 with 677 exposed outlets and no browser or WebGL errors. [First wave](dense/launch.png) · [Draining slab](dense/21.4.png)
