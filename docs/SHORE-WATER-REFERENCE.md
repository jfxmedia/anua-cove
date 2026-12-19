# Shore foam height and bubble detail

**The primary target is [2:06–2:13 in The Ultimate Physics Engine - Day at the Beach](https://youtu.be/8AB-Yu6yB_w?t=126) by Olivier St-laurent.** Use this close-up for every Anua Cove beach. Follow the same foam beside the little dark stone from arrival through reversal. The key is how a rounded white lip opens into a web of individual bubbles, part of which stays behind after the water changes direction.

## Read the foam at three scales

| Watch | What matters in Anua |
| --- | --- |
| [0:05–0:08 · looking down](https://youtu.be/8AB-Yu6yB_w?t=5) | Follow the bright edge past the small rock. It leads the visible clear sheet. Give the rim an uneven outline with water showing between lobes. Keep every bubble within the wet reach of that wave. |
| [0:15–0:19 · low beside the boulder](https://youtu.be/8AB-Yu6yB_w?t=15) | Look across the lip. Keep its rounded profile readable as it advances. Sunlit crowns, shaded creases and overlapping tufts should convey thickness even when the edge is only a few pixels tall. |
| [2:06–2:13 · reversal at the stone](https://youtu.be/8AB-Yu6yB_w?t=126) | At first, small cells pack tightly against one another. Look for bright shared walls and watery centres. On retreat, larger fragments move seaward while smaller groups cling to wet sand and the sheltered side of the stone. Watch the holes widen through the web. |
| [2:21–2:25 · pebble close-up](https://youtu.be/8AB-Yu6yB_w?t=141) | Use the pebble as a fixed scale. Follow one surviving group. The sand should reappear through openings as individual walls thin and break. A continuous white stripe fading uniformly fails this comparison. |

Times are approximate. At speed the smallest cells blend together. Judge the web in motion and inspect the larger bubbles when the camera slows. Keep David Pickup’s [19-second real beach clip](https://www.pexels.com/video/crystal-clear-beach-waves-gently-washing-ashore-31719916/) for the natural variation between bright, broken and almost clear arrivals at 3–4, 6–8 and 10–12 seconds.

## What the creator confirms

The original description links to [The Most Realistic Game](https://youtu.be/pRxf0iEnzio). St-laurent describes a [custom engine](https://www.youtube.com/watch?v=pRxf0iEnzio&lc=UgxmIKKDgSBIn4Iq_wZ4AaABAg.AeUIIif5-vxAeURO8BE5kE) using C++, Vulkan and GLSL on RTX hardware, generating the scene procedurally without loading texture, model or audio files. His reported RTX 5080 performance is specific to his setup.

He identifies [procedural bubbles](https://www.youtube.com/watch?v=8AB-Yu6yB_w&lc=Ugzs3BxnXYZX_XBdaKN4AaABAg.AeQYHq9-0b-AeQYZ8iJVOQ), discusses [a height field and transitions for sand](https://www.youtube.com/watch?v=8AB-Yu6yB_w&lc=UgwKFIhKIUheEHYNAqR4AaABAg.AeRLo9DFb1sAeSKvORHhjM) and confirms [a simpler simulation offshore](https://www.youtube.com/watch?v=pRxf0iEnzio&lc=UgxGJuIA5BGJDLIjR4h4AaABAg.AeU-sXdmW5yAeU0UjCG-pt). These sources leave the water solver and bubble representation unspecified. Visible bubbles alone cannot establish whether each one is a simulated particle.

A **height map for the foam itself remains a hypothesis**. A water height field can carry a separately shaded bubble layer. A bright rim in this video cannot tell us how much comes from geometry, a height texture or procedural lighting. Use the visible result as our standard.

## Where Anua loses relief

- **Fresh break.** The [water vertex shader](../src/water.js) lifts the aerated skin with `frothHeight`. The fragment shader derives a normal from changes in film thickness. [Rolling clusters](../src/foam-clusters.js) give the break additional volume.
- **Last centimetres.** The vertex lift tapers below 24 mm of water and stops at 4 mm. The [advancing lip](../src/swash-front.js) still tilts reflections, but `lipCells` in the water shader samples wall brightness. The moving cell pattern gives little information about the curvature of each dome.
- **Stranded foam.** The [sand shader](../src/ground-shader.js) already reads [baked dome normals, wall brightness and bubble lifetime](../tools/shore-bubbles.mjs). Its pattern is anchored to the sand. The moving and stranded layers use different coordinates, so a moving group can lose its shape or appear to be replaced when it stops.

## First experiment in WebGPU

Keep the current wave physics, foam quantity and render scale fixed. Change only how the same bubbles keep their height and catch light through reversal.

1. **Separate height from whiteness.** Give each visible group a low mound driven by local air and water supply. Within it, use curved caps for the larger resolved cells. A transparent centre can sit higher than a bright shared wall. Use height gradients for moving highlights and shading, wall thickness for scattering, and open gaps for clear water. Keep the silhouette on the existing lifted surface.
2. **Preserve the pattern when the lip stalls.** Carry cell centres with the existing flow paths. At maximum reach, freeze the stranded fraction’s coordinates, size and age at the [measured crossing](../src/runup-edge.js). Let the rest move back with the current. Transfer coverage once so the two layers cannot double the brightness or widen the rim.
3. **Drain from inside the web.** Let neighbouring openings join as their shared walls fail. Keep a few rounded beads at junctions and in sheltered clusters. Thin and lower each cluster as it loses air. Keep its highlights responsive to the camera until it vanishes.
4. **Limit the cost.** Start with the existing packed bubble data and derivative lighting near the lip. Filter subpixel cells into average coverage. Reserve geometry for shapes that change the silhouette. Check a phone before increasing texture reads or particle counts.

[Crest’s foam shader](https://github.com/wave-harmonic/crest/blob/03cad6837584918bfcc9c8cb54b8888b987178cc/crest/Assets/Crest/Crest/Shaders/OceanFoam.hlsl#L124-L144) shows how neighbouring samples produce a foam lighting normal. [GPU Gems 2, chapter 8](https://developer.nvidia.com/gpugems/gpugems2/part-i-geometric-complexity/chapter-8-pixel-displacement-mapping-distance-functions) explains view-dependent displacement. These are implementation references for Anua. Neither establishes how St-laurent rendered his bubbles.

## Acceptance shot

Use one short, normal-speed close-up at a shallow angle with a pebble in frame. Match camera, sun, simulation time and render scale. Track one group through the turn. Its highlights should roll across curved cells, its web should stretch seaward, and a few bubbles should remain fixed on the wet sand as clear gaps grow. Reject a texture swap, an expanding stamp, a straight white line or a second ghost edge. Keep the creator’s footage external to the game and repository.
