# Reading the waterline

[Open the cove on High](https://anua-cove.jesf777.workers.dev/?quality=high) · [Inspect the ground in first person](https://anua-cove.jesf777.workers.dev/?quality=high&view=first)

![A wave running up the landmark](runup.png)

## Three places to stop

1. Start in the shade. At about 07:20, walk two metres and turn toward a broad leaf. Look along the central ridge, then down at its tip. A hanging drop can break free when brushed. Look for pinpoints of moisture on the ground below the plant. Compare with midday.
2. Step onto the beach. Walk around the left side of the largest rock and stop in ankle-deep water. Watch the edge of the shine as a wave falls back. The dark line on the stone lingers above the draining sheet. Drop a pebble or jump. A short, slower ripple follows the first ring. The water clouds locally and clears again.
3. Face the trail and walk back about six metres. Switch to first person with **V** or **Camera**, face the sea and look down. Follow the heel marks and separated toes back to the surf. Wait through several waves and compare the lowest prints with the ones above the waterline.

[Scrub through 24 seconds of wave and moisture readings](waterline.html) · [Retreating wave](drawdown.png) · [Sand in low sun](ripple.png) · [Trail in shade](rainforest.png) · [Third-person walk](leaving-water.png) · [Mobile view](tracks-mobile.png)

![Wet prints fading on the sand](tracks.png)

## Surface detail

The material build uses 12 additional height scans and eight roughness scans from the [credited Poly Haven materials](../public/credits.txt). The [manifest](../tools/originals.json) pins the original images by SHA-256. The [art build](../README.md#art-sources) runs the relief packer last. Keep the packed channels together when moving to another renderer.

| Material | Relief and moisture response |
|---|---|
| Sand, shells, soil and litter | Diffuse RGB plus roughness in alpha. Normal RGB plus remapped relative height in alpha. Surface gradients in world units perturb the normal. On High, a small view-dependent shift aligns close texture detail with the relief. Water smooths some of that detail first in the low spots. |
| Rock, roots and small stones | An offline screened Poisson solve recovers local relief from scanned slopes, with cavity detail from occlusion and useful displacement scans. Two boulder height inputs had negligible contrast and were omitted. Retained water darkens the base. A draining film changes the specular reflection. |
| Palm bark and woody debris | Bark ridges use scan normals, height and roughness. Humidity darkens the creases. Washed wood near the waterline responds to waves. |
| Leaves | The existing vein and bead normals raise only the local detail. At midday the bead sheen subsides. Independently animated drops leave tiny damp patches when they hit land. |
| Traveler and sand | Each foot carries a separate wetness value. Heel, arch, ball and toes deform shading on contact. Compression and a displaced rim change the local normal. Shin wetting recedes after the traveler exits the sea. |

## What persists

The shore uses a 48 × 36 m grid with 9.375 cm spacing on High and 12.5 cm on Mobile. One half of the GPU texture holds pore moisture, foam and two contact masks. The other holds surface water, two recent rock water levels and wave attack. The incoming face of a rock gets increased wave reach. The same contact field drives the spray sources. The [current wave field](SURF.md) incorporates refraction and scattering from the bed and rock cuts.

Foot contacts and drips are separate world-space events. The game draws nearby ones into a 10 m local square, at 1280² on High and 800² on Mobile. It retains up to 86 prints and 340 wet spots. Another wave can erase a print by covering it for long enough. Drying is accelerated so that the change is visible during a short walk. The current time of day changes evaporation and the humus response. A reset, page reload or change of preset rebuilds the history.

The microrelief is a shading effect. The foot collider still follows the terrain mesh height function, and the toe marks do not excavate sand geometry. The moisture values are normalized artistic controls. They are not measured soil water content. Water does not yet flow downhill through a network of pores. Local silt is an optical effect tied to recent impacts. The spray uses the mean rock contour and a gravity model, so individual droplets can still cross irregular overhangs.

## Repeatable checks

Run the local server, then use `node tools/moisture-check.mjs` from the project folder. The test uses the movement solver and a fixed water timeline. It renders the same pose with and without the stored print list and reads back actual pixels. A difference counts if the absolute change in weighted display brightness exceeds 4 on an 8-bit scale.

| Preset | Internal resolution | Repeating identical state | Adding back the prints | Most active samplers in one program |
|---|---:|---:|---:|---:|
| Mobile | 640 × 360 | 0 changed pixels | 1,002 changed pixels | 16 |
| High | 1100 × 660 | 0 changed pixels | 3,695 changed pixels | 16 |

The 6.63 m test walked out of shallow water at the same position on each preset. It produced eight footfalls, one fully submerged step, one eroded print and six retained impressions. [Raw results](moisture.json) are from Chromium 156 with SwiftShader. The test uses controlled simulation time and measures visual differences. The separate [timed walk](walk.json) uses browser frame intervals.

The [material checks](../tests/relief.test.mjs) compare both axes of the normal and height maps after WebP compression. They also verify that the focused light map matches the packed blue channel pixel for pixel.

The [unit checks](../tests/moisture.test.mjs) also exercise dry versus submerged ground, sunlight, partial and repeated wave wash, left and right foot transfer, paired landing and the direction of spray. In the original analytic-wave test, at x = −0.046875 m and z = 0.984375 m with a 09:42 sun, water covered the sample at time zero. At two simulated seconds the normalized surface film had fallen to 0.122 while retained moisture was 0.903. Both returned to 1 by three seconds.

For real hardware, select **High**, save **Run coast walk** once cold, keep the cove active for ten minutes and repeat at the same scale and orientation. The [measurement guide](../README.md#repeat-the-same-walk-cold-and-warm) explains the exported frame intervals and device comparison.
