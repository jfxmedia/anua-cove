# Shore water standard

**[The Ultimate Physics Engine - Day at the Beach](https://youtu.be/8AB-Yu6yB_w)** by Olivier St-laurent (9:23) is the primary visual and interaction target for every Anua Cove shoreline. Keep Anua’s tropical water colour and small swells. Aim for the same continuity between moving water, individual bubbles, solid objects and wet sand, from eye height down to the waterline.

## What to compare

These are approximate viewing windows. Follow one patch of water past a fixed stone or impression, through the arrival and the retreat.

| Watch in the demo | What to look for | Goal for Anua Cove |
| --- | --- | --- |
| [0:00–0:57](https://youtu.be/8AB-Yu6yB_w?t=0) | A thin wash crosses damp sand and pebbles. A bright, bubbly edge thins into scattered bubbles. | Keep most of the incoming face clear. Where the swell runs into backwash, show the water slow, pile up and tumble locally. Carry the resulting foam uphill with the spreading sheet. |
| [0:58–2:01](https://youtu.be/8AB-Yu6yB_w?t=58) | Ripples in the sand stay readable through the shallows. Moving light plays over the bottom. | Preserve the scale of grains, ripples and pebbles. Let highlights move with the surface while submerged silhouettes stay stable. Wet sand should darken beyond the last glossy film. |
| [2:02–4:45](https://youtu.be/8AB-Yu6yB_w?t=122) | Groups of bubbles of different sizes collect at rocks and in impressions as the water drains. | Give the breaking edge thickness. Open clear holes between strands. Let water and air linger in low spots. Break the stranded rim into separate clusters within the actual reach of the lip. |
| [4:46–7:36](https://youtu.be/8AB-Yu6yB_w?t=286) | Whitewater gathers where waves strike larger rocks and trails away during retreat. | Split the flow around each obstacle. Let the exposed face throw spray and leave the sheltered side quieter. A still, submerged stone should produce no recurring burst or white outline. |

For natural wave timing, retain David Pickup’s [19-second tropical beach footage](https://www.pexels.com/video/crystal-clear-beach-waves-gently-washing-ashore-31719916/). Compare the bright first break at 3–4 s, the broken strands at 6–8 s and the nearly clear arrival at 10–12 s. Let local water depth, currents and obstacles determine which response occurs.

## What the creator confirms

The original description links to [The Most Realistic Game](https://youtu.be/pRxf0iEnzio). St-laurent describes a [custom engine](https://www.youtube.com/watch?v=pRxf0iEnzio&lc=UgxmIKKDgSBIn4Iq_wZ4AaABAg.AeUIIif5-vxAeURO8BE5kE) using C++, Vulkan and GLSL on RTX hardware, generating the scene procedurally without loading texture, model or audio files. His reported RTX 5080 performance is specific to his setup.

He identifies [procedural bubbles](https://www.youtube.com/watch?v=8AB-Yu6yB_w&lc=Ugzs3BxnXYZX_XBdaKN4AaABAg.AeQYHq9-0b-AeQYZ8iJVOQ), discusses [a height field and transitions for sand](https://www.youtube.com/watch?v=8AB-Yu6yB_w&lc=UgwKFIhKIUheEHYNAqR4AaABAg.AeRLo9DFb1sAeSKvORHhjM) and confirms [a simpler simulation offshore](https://www.youtube.com/watch?v=pRxf0iEnzio&lc=UgxGJuIA5BGJDLIjR4h4AaABAg.AeU-sXdmW5yAeU0UjCG-pt). These sources leave the water solver and bubble representation unspecified. Visible bubbles alone cannot establish whether each one is a simulated particle.

## Applying it in WebGPU

1. **Check motion before shading.** Watch the [breaking front](../src/breaking-front.js) obliquely. The advancing crest should visibly change shape at contact. A white band sliding through an unchanged swell fails this check.
2. **Follow the same air through the wash.** Compare [bubble clusters](../src/foam-clusters.js), [drifting strands](../src/foam-trails.js) and the [stranded rim](../src/runup-edge.js). The handoff should preserve position and direction. Check for repeated patterns, straight lines and simultaneous fading.
3. **Test what the sand contributes.** [Footprints](../src/impressions.js) respond to water, while the [local solver](../src/tide-pool.js) samples terrain and obstacles. A useful next experiment is shallow retention in existing impressions. Compare one footprint against adjacent flat sand under the same wash.

Use one short normal-speed comparison for the behaviour being changed. Match camera, lighting, simulation time and render scale. Keep the [moving shore grid](ISLAND-SURF.md#where-work-happens) local and measure phone performance separately. Keep the creator’s footage external to the game and repository.
