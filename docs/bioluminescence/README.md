# Light in breaking water

Tap the cove clock, select **21:00**, close the panel and face the water at the starting rock. Wait for a larger set. Follow the breaking lip sideways, then watch the remaining white foam darken. Wade in and drop a stone, swim a short loop, then look back at the wake. Compare this with a stone thrown into the clear spring. Set the time to noon to check daylight.

![An incoming set seen from the west beach](crest.png)

## Reference footage

I reviewed frames from two videos. Neither video is bundled with the game.

* Timothy R. Fallon, [Surfing on bioluminescent wave](https://commons.wikimedia.org/wiki/File:Surfing_on_bioluminescent_wave.webm), San Diego, April 2020. At about 0.25–1.25 s, separated points of bright water appear along the lip. At 1.75–2.75 s the breaking section widens into a cyan band and the front face remains much darker. By 3.75–4.75 s the band has split into irregular patches across the spent foam. This was the primary reference for timing and shape. Camera exposure and the local population both influence brightness.
* Z22, [Kayaking in the Bioluminescent Bay Vieques](https://commons.wikimedia.org/wiki/File:Kayaking_in_the_Bioluminescent_Bay_Vieques.webm), Puerto Rico, July 2017. The recording was made at very high ISO. The wake was too dim to use for reliable brightness estimates.

The [Latz Laboratory at Scripps](https://latzlab.ucsd.edu/bioluminescence/bioluminescence-questions-and-answers/) describes a typical individual dinoflagellate flash lasting roughly 0.1 second. [Scripps on red tides and bioluminescence](https://scripps.ucsd.edu/news/red-tides-and-bioluminescence) and its [researcher Q&A](https://scripps.ucsd.edu/news/everything-you-wanted-know-about-red-tides) describe mechanical stimulation in waves, the influence of darkness and large differences from one night to the next.

## Model

The cove assumes a night with a marine bloom every evening. In nature the concentration varies with local conditions. The effect fades in after the sun drops below the horizon, reaches full strength around 19:30 island time and fades out before dawn. The gate follows solar height even when the moon becomes the main light.

* The existing shallow-water solver supplies current, breaking and collision intensity. A 144 × 56 grid carries the recent response downstream. It uses two channels in a free rectangle of the existing basin texture, beyond the sand tile and its filtering margin. Each cell covers four flow samples. There is no extra full-screen pass, texture sampler or scene draw.
* The response follows the flow and decays with a 121 ms time constant. A local reserve dims repeated stimulation. Its recovery time of 1.32 s represents fresh water parcels carrying new cells through a patch. These values control the visual response of groups of organisms. They are adjustable approximations, without species-specific biochemistry.
* The surface shader combines the moving breaking lip, local pressure disturbances, impacts and the swim wake. Spatially varying density, drifting eddies and independently timed pinpoints break up the emission. Old foam alone supplies no energy. The spring's freshwater tracer suppresses the response toward the outlet. Thin water and exposed sand lose it as the wave recedes.
* Near a breaking wave, a faint reflection reaches wet faces and some ejected drops carry a flash for up to 142 ms. A submerged viewer sees the surface light attenuate along the underwater path. The existing exposure and lens filters process the light. The wet-face response approximates reflected light locally. It does not turn on global illumination.

## Reproduction

Build with `npm run build` and serve the production files locally with `PORT=3191 npm start`. With Chromium installed, run `node tools/night-surf.mjs`. It saves controlled renders and a JSON log. A previous dist directory can be supplied using the ARCHIVE environment variable. All inspection takes place in the local browser. No test routes or extra builds are published.

Run `node --test --test-isolation=none tests/*.test.mjs` for the [automated checks](tests.txt). To repeat the processor measurement use `NIGHT=1 IMPACTS=1 HZ=60 STUDY_SECONDS=7 node tools/shore-profile.mjs docs/bioluminescence/cpu.json`.

The [shore profile](cpu.json) advances 420 frames after three seconds of warm-up. At a simulated 60 Hz the flash field averaged 0.144 ms per frame and 0.430 ms on steps that updated the flow. These numbers are for the field update in Node on the cloud CPU. They exclude the graphics driver, fragment shader and display. The profile deliberately uses a fixed simulation cadence.

For a device comparison, turn on the performance readout, choose 21:00 and hold the opening view for 30 seconds, wade around the right of the rock and throw a stone. Record internal resolution, frame time and FPS. Repeat after ten minutes with the same time and route. The built-in automated walk resets to morning, so use the manual route to measure night rendering.

## Results

Chromium 156 rendered the [16 controlled views](frames.json) at an internal resolution of 780 × 360 using ANGLE and SwiftShader in a touch-enabled mobile viewport. All completed without a WebGL or browser error. The following [RGB comparisons](comparison.json) use the saved [previous build measurements](before.json). Camera, simulation time and lighting matched for each pair.

| View | Changed pixels out of 280,800 | Draws before and after |
|---|---:|---:|
| Noon | 0 | 162 |
| Sunset | 0 | 170 |
| Quiet sea | 0 | 98 |
| Stone in the freshwater spring | 0 | 203 |
| Breaking wave at 21:00 | 41,213 | 165 |
| Stone hitting the sea | 44,421 | 94 |

The [stone strike](strike.png) illuminated 9,644 pixels above a fixed blue-green threshold after 76 ms. This fell to [117 at 480 ms](tail.png) and [zero at 1.36 seconds](faded.png). The threshold uses 8-bit display values with blue over 105, blue exceeding red by more than 75 and green exceeding red by more than 42. Counts describe these renders only. They measure neither absolute intensity nor the number of organisms. The impact test injects the same impulse as a stone landing in the simulator and steps the returning spray at 30 Hz. The wake sample uses synthetic stroke positions. No Galaxy or ASUS hardware was available.

The replays also exposed small areas of foam persisting across resets where returning droplets had landed beyond the solver's active flow cells. Those isolated bubbles now have their own short decay and are cleared on reset. The measurement above includes the fix.

![A stone thrown in the sea at night](strike.png)

![Near the face of a breaking wave](spill.png)

The [public check](main.json) used a fresh signed-out Chromium context and the unmodified main address. The test set only that browser's saved clock to 21:00 before navigation. HTML and JavaScript matched the local build byte for byte, and all 110 requested assets loaded. The browser reported first-person view and zero WebGL errors.

![Public site in an emulated phone viewport](main.png)
