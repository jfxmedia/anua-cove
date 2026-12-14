# How the rock pools work

For current swell and crest timing see [Small rollers](ROLLERS.md). The [west tide pool](TIDE-POOL.md) now has its own shallow-water model. The surface wavelets, spray and wet stone below still apply. The earlier comparison frames and performance logs predate the change to the west inlet.

[Stand by the reef at 08:12](https://anua-cove.jesf777.workers.dev/?quality=high&view=first&start=rocks&hour=8.2) · [Inspect wet stone at 09:48](https://anua-cove.jesf777.workers.dev/?quality=high&view=first&start=wash&hour=9.8) · [Drag to compare the captures](wavelets/compare.html)

![A game frame looking toward the two rocks in the shallows](wavelets/high/rocks.png)

Stand still and look just left of the nearest rock. The dark reflection breaks into narrow ridges. Wait for foam to retreat, then drop a stone into the gap with **F** or the stone button. Cross the shallows to see the effect from the other side. At the second start look above the foam. The moving sheen drains away, leaving a darker patch on the stone.

Open **Settings → Water → Wavelets**. **Full** is the default on both presets. **Soft** halves the injected strength. **Off** stops the local solver and binds a flat texture. It leaves the swell, short wind chop, immediate splash crown, wetness, transported foam and airborne spray running. Switch back to Full and allow a couple of seconds for the field to develop. GI starts off. Both links start in first person for inspection. The normal [trail start](https://anua-cove.jesf777.workers.dev/) remains third person.

## What the research suggests

The important choice is what each layer can pass to the others. A splash needs a launch position on the moving surface. When the drops return they need a receiver. A film left on a rock needs a memory after the crest has gone. These sources informed different parts of the implementation.

| Source | Technique and implication for Anua |
|---|---|
| [Crest Dynamic Waves](https://docs.crest.waveharmonic.com/Manual/Simulation/Ripples.html), [Foam](https://docs.crest.waveharmonic.com/Manual/Appearance/Foam.html), [Shallow Water](https://docs.crest.waveharmonic.com/Packages/ShallowWater/Manual.html) | Crest superimposes a locally forced wave simulation on animated ocean waves. Crest also separates crest and shallow-water foam from user inputs. Keep the existing shore-shaped swell, use geometry to block short waves and let disturbances add foam locally. |
| [Unity HDRP 17.3 VFX Graph interaction](https://docs.unity3d.com/Packages/com.unity.render-pipelines.high-definition@17.3/manual/water-vfx-interaction.html) and [foam](https://docs.unity3d.com/Packages/com.unity.render-pipelines.high-definition@17.3/manual/introduction-to-foam.html) | Particles can query water height, normal and current. Evaluating small ripples or deformations is a separate precision and cost decision. Anua shares swell and flow with spray and feeds larger returning droplets into the small-wave field. It avoids waiting on a GPU readback for each droplet. |
| [Epic Niagara Fluids overview](https://dev.epicgames.com/documentation/unreal-engine/fluid-simulation-in-unreal-engine---overview) | Epic describes height fields for shallow water and wakes, 2D FLIP for splashes and 3D FLIP for complex bulk flows. For the browser we use a height field and gravity-driven spray. There is no 3D pressure solve. |
| [SideFX Whitewater Source](https://www.sidefx.com/docs/houdini/nodes/sop/whitewatersource.html) and [Whitewater Solver](https://www.sidefx.com/docs/houdini/nodes/sop/whitewatersolver.html) | An offline reference for where spray is born and how bubbles, floating foam and airborne spray differ. We use breaking, opposing currents, face orientation and water rise to select emission sites. The landing receiver controls what remains. |
| [Guerrilla, Rendering Water in Horizon Forbidden West, SIGGRAPH 2022](https://advances.realtimerendering.com/s2022/SIGGRAPH2022-Advances-Water-Malan.pdf), slides 4–5, 13, 19 and 26–27 | Guerrilla baked animated breaking-wave sections, applied them along curved fronts, and also baked local deformations for effects around rocks. A useful direction for an eventual curling crest. Our baked data describes swell phase and amplitude around this beach. Impacts and returning waves evolve at runtime. |
| [Three.js WebGL water example](https://github.com/mrdoob/three.js/blob/dev/examples/webgl_gpgpu_water.html) and [Yuksel, House and Keyser, Wave Particles](https://www.cemyuksel.com/research/waveparticles/) | The Three.js example illustrates neighboring GPU height samples and disturbance injection. Wave Particles describes an alternative in which particles transport the surface waves themselves. Anua uses a regular grid to handle many overlapping impulses at predictable cost. Its visible spray particles represent airborne water. |
| [Sébastien Lagarde on absorption](https://seblagarde.wordpress.com/2013/03/19/water-drop-3a-physically-based-wet-surfaces/) and [wet materials](https://seblagarde.wordpress.com/2013/04/14/water-drop-3b-physically-based-wet-surfaces/) | Absorption into a rough porous material and reflection from an overlying water film affect appearance differently. Track them separately so the sun glint disappears before the dark patch does. |

These are references for original code. The game retains its [credited assets](../public/credits.txt). There are no extra engine, plug-in, server or runtime asset dependencies.

## From an incoming wave to a drying rock

1. The long waves use the existing [terrain and scan response](SURF.md). [Swash](../src/swash.js) updates the local level, bed, rate of rise, wave activity and current about 20 times per second at normal frame rates. Flow turning around rock, meeting backwash and rising into shallows drives spray, mist and transported foam.
2. At load, [StoneProfile](../src/rock-contact.js) projects the transformed triangles of the rock scans and larger shoreline debris into minimum and maximum elevations for each vertical column. At each wave step the GPU compares that span with the local moving water level. A covered low stone lets a wave pass. An exposed face reflects it. Dry cells contribute no flow. The outer metre of the simulation gradually absorbs waves to avoid a reflection from the edge of the grid.
3. The [local solver](../src/wavelets.js) covers 32 × 14 metres of playable shoreline. It integrates the damped wave equation in fixed 1/60 second steps with a four-neighbour stencil. Where a neighbour is solid, its height is replaced with the centre height to give zero normal flux. Incoming activity at exposed walls supplies a short, irregular pressure signal. A quiet wall can reflect a wave without generating one. Local speed ranges from 0.54 to 1.12 m/s with water depth. These speed and pressure curves are tuned for short ripples.
4. [Spray](../src/spray.js) leaves rising crests and exposed rock contacts. [Droplets](../src/water.js) follow ballistic arcs. A rock hit adds wet film, a sand hit leaves a damp mark, and sufficiently large drops that reach water add a depression with a raised rim and a small dose of bubbles. They do not start an endless cascade of spray. Footfalls, landings and thrown stones feed the same field. A short analytic crown supplies detail during the first part of a splash.
5. The GPU interpolates between steps. Heights move the surface mesh. Slopes change reflected sky, refracted seabed and [caustic projection](../src/caustics.js). Convex curvature compresses foam where it already exists. The flow field continues transporting foam after a droplet disappears.
6. The [wet stone material](../src/surfaces.js) samples six world-space bands 12.5 cm apart. Each band stores fast surface film and longer-lived absorbed moisture. Runoff feeds the band below. Cavity, grain and roughness control the shape of the darkening, wet glints and streaks. Drying slows when the sun is low. The extra work is limited to cells near scan projections.

![Exposed rock after earlier waves](wavelets/high/wash.png)

## Checks and limits

The scene captures are unedited Chromium frames. The two High pairs share camera, simulation time, light, spray and foam history. One comparison disables local wavelets. The other clears only the six wetness layers while retaining the existing instantaneous contact and high-water response. The [comparison](wavelets/compare.html) makes subtle changes easier to see.

| Check | High | Mobile |
|---|---:|---:|
| Local solver resolution | 768 × 336 | 512 × 224 |
| Cell spacing | 4.17 cm | 6.25 cm |
| Actual drawing buffer for the matched frames | 1008 × 567 | 760 × 396 |
| Local wavelet height, RMS at the reef | 5.35 mm | 5.17 mm |
| Largest absolute local displacement in that sample | 39.55 mm | 38.42 mm |
| Paired impulse test, cells with reinforcement / cancellation | 216 / 196 | 168 / 136 |
| Relative RMS difference from adding two single-source runs | 2.31% | 3.69% |

**Reading the numbers.** The reef measurements are a single instant at simulation time 8.44 s. They cover water cells in a 7 × 8 m box around the camera, clipped to the field. They exclude the much larger base swell. The actual sea state can change quickly. See the [High](wavelets/high/results.json) and [Mobile](wavelets/mobile/results.json) results. The camera test advances earlier wetness for 6.4 seconds and then simulates spray and ripples for 1.75 seconds. A normal shared link primes 1.67 seconds of motion before play.

**Wet stone.** [A separate 16-second test](wavelets/soaking.json) ran the actual scan geometry, swash and wet material history at 20 updates per second with spray particles disabled. At 25 cm above mean water, 344 of 530 High contact cells in the selected rock area crossed 62% film coverage twice, falling below 18% between hits. One sample at (−5.203, −2.109) m retained 86.45% saturation while its film had fallen to 1.05% by the end. See **Wet stone** in the [viewer](wavelets/compare.html) to inspect the trace. These percentages describe normalized model variables. Actual absorption of the scanned material has not been measured.

**Isolated propagation.** In a still test basin, a pulse starts 52 cm from the wall. At 1.2 seconds the integrated squared height beyond the solid wall is zero on both grids. Removing the wall or putting its top below water gives identical nonzero results. A separate comparison on the source side finds the returning wave. Two pulses reinforce in some cells and cancel in others. By 3.6 seconds the single pulse retains about 9–11% of its 1.2-second squared height. These are numerical behavior tests, independent of camera angle and screen reflections. Readbacks occur only in test tools. See [High basin](wavelets/basin-high.json) and [Mobile basin](wavelets/basin-mobile.json).

**Timed route.** The [saved walk](walk-wavelets-loaded.json) used Linux Chromium, ANGLE SwiftShader software rendering, Mobile, third person, GI off and Advanced lighting at 640 × 360. It recorded 47.72 m, 21 wet steps, one thrown stone splash, 22 primary ripple inputs and 677 spray returns. Over 37.09 seconds it delivered 18 frame intervals, mean 2060.5 ms, p95 3845.2 ms, 0.49 FPS. This heavily stalled run exercises the recovery cap and is useful for functional verification only. A 60 Hz solver describes simulation steps. It gives no guarantee of 60 rendered frames per second. [Repeat the same walk cold and after ten minutes](../README.md#repeat-the-same-walk-cold-and-warm) on the S26 Ultra and G16.

**Playback and controls.** The [signed-out HTTPS check](wavelets/public.json) started High at 960 × 540, made 103 requests without errors and exercised keyboard, mouse look and a narrow desktop layout. [Phone-sized touch checks](wavelets/touch/quality.json) switched Wavelets through Soft and Off, restored Full and changed water, GI and quality presets on the public site. A [local gesture test](wavelets/landscape/checks.json) exercised landscape, move, look and jump in Chromium touch emulation. The [Water menu](wavelets/touch/water.png) shows the controls. These checks ran on software graphics.

**Limits.** The solver stores two signed fixed-point heights per texel in RGBA8, so it needs no floating-point render extension. It caps recovery at ten steps per frame. Very long stalls skip elapsed simulation and can miss individual drop contacts. A vertical span approximates overhangs and cannot represent passages through stacked rocks. Airborne drops and the walker sample the primary water surface on the CPU. The GPU-only short waves can shift visible contact by a few centimetres. The long swell and foam flow do not receive a full momentum solve from the ripple field. The current implementation cannot conserve water in a cut-off pool or overturn a wave.

**Next experiment.** Test a small conservative shallow-water patch in the gap between two rocks. Compare retained water, the timing of backwash and the lifetimes of foam streaks against slow-motion shoreline footage. Feed its local velocity back into the drops and transported foam. Compare the cost on the phone after ten minutes before extending this patch along the beach. For a larger plunging breaker, an authored or offline-simulated cross-section can supply the overhanging geometry while the live solver continues handling the last few metres.

## Repeat the checks

Run `npm ci`, `npm test`, `npm run build` and `npm start` in the project directory. With the local site on port 3000 and Chromium installed, run the following in another terminal. Set `CHROME` to the executable path if needed.

```sh
node tools/rock-measure.mjs
node tools/ripple-check.mjs
node tools/ripple-check.mjs --high
node tools/rock-check.mjs
node tools/rock-check.mjs --mobile
node tools/surf-review.mjs --wavelets
node tools/surf-review-check.mjs --wavelets
node tools/profile.mjs --after-load --wavelets
```

The optional `node tools/ripple-film.mjs` uses FFmpeg and captures the High renderer at fixed 50 ms simulation intervals. Its playback speed is set by the capture script. It is separate from the timed route.
