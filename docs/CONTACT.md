# Ambient occlusion and local light

[Play Advanced on High](https://anua-cove.jesf777.workers.dev/?quality=high&lighting=advanced) · [Walk in AO only](https://anua-cove.jesf777.workers.dev/?quality=high&lighting=ao) · [First light](https://anua-cove.jesf777.workers.dev/?quality=high&lighting=advanced&view=first&start=palms&hour=7.1) · [Drag to compare](contact/compare.html)

![Waterline and contact shadows in the High preset](contact/tide-advanced.png)

## Where to look

Choose **Lighting** in the clock menu. The current [hybrid release](HYBRID.md) defaults to Advanced. This earlier study kept GI at Base throughout. Advanced and AO only work with both Mobile and High. Use the same quality, view and resolution for comparisons. Try walking up to the main rock, tilting the camera down and then turning around toward the palms. Check where the bare feet and small stones meet the sand and how much sky is visible between overlapping leaves.

The grayscale diagnostic displays the filtered obstruction of nearby ambient light. White means open, darker means more blocked. This diagnostic excludes direct sunlight, fog, water surface and final exposure. A bright area can still lie in a cast shadow. The screen can show the seabed beneath the water.

![Same view, showing just local obstruction](contact/tide-ao.png)

The [comparison](contact/compare.html) uses unretouched browser captures at the same pose, hour, simulation time and High setting in each pair. Each capture starts with empty temporal history. Differences in the full-color image are localized. Standard already shades contacts and uses the same [131,625 precomputed samples of sky and indirect light](LIGHTING.md). The goal is to retain bounce and bright reflections around small objects while improving their contact with the ground.

## What the code does

- **Directional visibility.** Standard takes a spiral of depth samples. Advanced reconstructs view-space normals from the shorter depth differences on each side. It takes slices through the viewing direction and tracks 32 directions per slice with an unsigned integer. Each depth sample covers a finite interval. The first sample to claim a direction contributes to its occlusion and possible reflected color. Projected sine weighting, a small normal offset, clipping at the tangent plane and depth falloff limit self-shadowing. Occlusion fades between 12 and 26 metres.
- **Thin leaves.** The blocker thickness estimate is 3.4 cm for foliage and 22.5 cm for solid surfaces. These are screen-space approximations to the occupied volume of a cluster of geometry. A narrow leaf can let light past its rear edge. The foliage keeps the alpha channel for multisample coverage. Partly resolved edges can still switch categories.
- **Nearby reflected color.** Visible samples contribute a bounded estimate of outgoing scene radiance. A facing heuristic discounts surfaces that face away from the receiver. A local estimate of diffuse reflectance tints and limits the returned energy. This complements the static probes with view-dependent changes. There is no recursive tracing or separate albedo buffer.
- **Where the shadow goes.** Opaque materials store an estimate of their indirect share in the color buffer's alpha. Leaves use brightness as a proxy. The occlusion term reduces this share of the pixel and is weaker on surfaces that return more light. A short ray of about 32 cm toward the same sun as the shadow maps estimates direct contact shadows. Cavities in the material maps also soften grazing light on rock, wood, soil and sand. The split is approximate, especially on wet highlights.
- **Stability.** Each new frame rotates the ambient samples. A previous camera matrix reprojects the same surface into a second pair of lighting textures. Depth disagreement, screen motion and leaf coverage reduce reuse. The shader clamps the difference it accepts. A pause of at least 130 ms, a large change to the sun direction, mode change, resize, reset or time reversal clears history. Shadow-map motion, the near sun ray and volumetric light use the present frame. This pass has no per-object motion vectors. Fast-moving geometry can still leave a short residual or shimmer.
- **Integration.** A depth-weighted nine-tap reconstruction runs in the opaque composite and on the refracted seabed. Wave reflections, water optics and the existing exposure pipeline remain active during normal play. AO only bypasses those passes. The work runs locally using the current Three.js WebGL 2 renderer and custom GLSL ES 3 shaders.

| Advanced lighting | Mobile | High |
|---|---:|---:|
| Lighting width and height as fractions of the main buffer | 0.50 | 0.69 |
| Visibility slices × sides × samples | 2 × 2 × 3 | 3 × 2 × 5 |
| Maximum near-sun depth checks | 5 | 8 |
| Volumetric shadow checks per ray | 14 | 30 |
| Approximate combined size of two RGBA8 outputs and both history buffers at the preset pixel budget | 4.0 MiB | 28.7 MiB |

The render targets allocate on first use. Standard uses one RGBA8 lighting texture. Switching back to Standard stops the extra work. Already allocated buffers can remain until a resize, quality switch or reload. At the edge of the view or behind opaque objects, the local pass has no data. The broader sky, indirect light, shadow maps and mirror camera still cover that space. Mist, wind, shadows, water and impacts continue to use simulation time.

## Checks and measurements

[Raw light buffers and timings](contact/passes.json) · [Advanced walk](walk-advanced-loaded.json) · [Settings](contact/settings.png) · [Desktop release](contact/public.json) · [Touch and landscape](contact/touch/checks.json)

The measurements below are from headless Chromium on Linux, ANGLE SwiftShader software rendering. They are useful for diagnosing this build. Only the target devices can establish sustained frame rates.

- With a 640 × 360 Mobile drawing buffer and a 320 × 180 lighting field, the isolated test rendered the same trailhead view per mode. It froze the inputs, advanced the lighting sample time at 1/60 s per call, warmed up twice and synchronized ten draws with one-pixel readbacks. The median for the combined occlusion, shafts and fog pass was 66.75 ms on Standard and 65.35 ms on Advanced. The ranges overlap substantially. No speed advantage can be inferred. This excludes the geometry, full-resolution reconstruction, water and postprocessing.
- Of 57,600 Advanced lighting samples, 5,672 had an occlusion code above 25/255, 1,288 had a direct-contact code above 25/255 and 1,180 had a color channel above 8/255 after square-root encoding. These count the raw signals before the material response. A separate movement check used two 17 ms simulation steps. Both rendered moving shadow maps. It observed a 0.837 maximum history weight during motion and zero after moving daylight to 07:06. The GPU reported no WebGL errors.
- In the actual after-load walk at the same resolution, Advanced recorded 20 frame intervals over 40.01 s, a mean of 2,000.5 ms, p95 of 3,159.6 ms and about 0.50 FPS. This software renderer overshot the nominal 37 s by the time the last callback arrived. Physics still completed the 47.75 m route with 27 wet steps and one thrown-stone splash. All 20 measured frames included moving shadows. These long frame times disable temporal reuse, which is tested separately using controlled steps. The test verified the downloaded JSON.
- The deployed High version loaded without sign-in in a clean 960 × 540 browser and responded to a keyboard walk and mouse drag. In touch emulation the public Mobile version moved forward, turned and jumped in the same three-finger gesture. The rotated fallback rendered at 844 × 390 in a 390 × 844 viewport with both optional APIs denied. A change to a wide viewport preserved the player position. Neither browser reported a WebGL error.
- On the Galaxy and G16, use **High**, open the slider menu, enable **Show performance** and tap **Run coast walk**. Save the result. Keep the same view, resolution, power mode and orientation for ten minutes in the foreground, then rerun and save. Compare the two downloads with `node tools/compare-runs.mjs cold.json warm.json`. For a cost comparison repeat with Standard under matching conditions. The timings include browser scheduling and display pacing. Watch for dark fringes around feet, leaf shimmer and highlights that follow the camera.

To reproduce from the project directory, run the included server in one terminal and these commands in another with the development dependencies installed. The browser scripts use `CHROME` or the local Chromium executable.

```sh
node tools/contact-check.mjs
node tools/profile.mjs --advanced --after-load
node tools/contact-review.mjs
node tools/light-review-check.mjs --contact
LIGHTING=advanced SCREENSHOTS=docs/contact/touch node tools/landscape-check.mjs
node tools/release-check.mjs --advanced
```

The release script checks the public Worker in a fresh browser context. The landscape script defaults to the local server and accepts a `COVE_URL` ending in a slash. It emulates touch input and includes a denial of the optional browser orientation APIs. The comparison tool embeds the included images in a standalone HTML file. To recapture them after an edit, use `node tools/contact-captures.mjs` before running it. The matching positions and sun times live in that script.

## Research and next experiments

The custom shader in [contact-light.js](../src/contact-light.js) draws on [Screen Space Indirect Lighting with Visibility Bitmask](https://arxiv.org/abs/2301.11376) and [Olivier Therrien's implementation notes](https://cdrinmatane.github.io/posts/ssaovb-code/). [Intel's archived XeGTAO reference](https://github.com/GameTechDev/XeGTAO) discusses parameter tuning and filtering for ground-truth ambient occlusion. [Filament's material documentation](https://google.github.io/filament/Filament.md.html) explains the distinction between indirect diffuse, specular and direct occlusion. The shader uses its own angular weighting, surface estimates, sample pattern and reprojection strategy.

1. **Reflections on water films.** Trace nearby reflections against a hierarchy of depth levels and filter by roughness. Blend into the existing planar mirror and sky as hits become uncertain. Check the wet side of the boulder at grazing angles during a slow orbit. Avoid adding a duplicate reflection to water that already uses the mirror.
2. **Wave-driven caustics.** Project sunlight through the current displaced water normals onto the seabed. Accumulate it in a small world-space texture and attenuate with depth, shadow and foam. Compare the timing under one passing crest with the existing animated offline light pattern.
3. **Temporal antialiasing.** Export motion from the wind, traveler and water shaders. Reject history at newly uncovered surfaces, foam and fast specular changes. Compare leaf edges on a slow pan and check for ghosting behind feet and spray before enabling it on phones.
4. **Dynamic indirect light beyond the frame.** Test updating a small area of world-space probes in WebGPU when large objects or the canopy change. Compare the quality and sustained frame time against the baked field before moving renderers. A separate native RTX hardware ray tracing build could provide an offscreen reflection and bounce reference.
