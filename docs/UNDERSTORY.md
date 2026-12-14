# Inside the forest edge

[Open High in Chrome](https://anua-cove.jesf777.workers.dev/?quality=high) · [Inspect leaves in first person](https://anua-cove.jesf777.workers.dev/?quality=high&view=first)

![The path through the palms](trail.png)

## A short field test

1. Start at the trailhead. Open the clock and set the time to about 07:20. Pause for ten seconds and watch the low mist move behind the leaves. Slide to 13:30 to see it thin out.
2. Switch to **First person**. At 09:42, walk about two metres ahead. Look down and to the right at a broad leaf against the shaded bank. Watch a bead grow at the tip. Brush through the leaves, stop, then back away. Look for a falling drop, a bent stem and a gradual return.
3. Switch back to **Third person**. Hold forward and tap the arrow beside **Drop stone** or press Space. After landing, keep walking until the water reaches the calves. Jump again. The stroke is shorter here and the landing makes a splash.
4. For comparable performance readings, use the separate 37-second test in the settings panel. That route stays on foot. Save a run cold and repeat after ten minutes with the same camera, scale, quality, orientation and power settings.

[Morning](morning.png) · [Dew](dew.png) · [Leaves in sun](leaves.png) · [Trail jump](jump.png) · [Side view on sand](beach-jump.png) · [Looking inland](forest.png)

## Authoring the walk

| Source | What to edit |
|---|---|
| `src/coast.js` | Control stations along the path set the center, tread width, height and relative moisture. A smooth interpolant joins the points. Local banks, a hollow and runoff channel feed the same height query as movement and foot placement. Vertex masks separate humus, damp patches and washed material. |
| `src/garden.js` | Individual specimen placements, root networks, fallen branches, mossy stones, flower beds and centers of vine colonies. The first entries line the walk. The others carry it out along both sides of the cove. |
| `src/understory.js` | Curve roots over the relief. Build folded leaves, stalks, creeping stems, litter and curved sedge ribbons. Density and subdivisions vary with the preset. Seeds fill out each bed. |
| `tools/blades.mjs` | Four original pigment and normal map studies. Midrib, arched or parallel veins, insect damage, age tint, small water beads and the shape of the cuticle vary with the leaf type. |
| `tools/understory.mjs` | Pack additional Poly Haven scans. Shared 2048² atlases hold color and normals for forest litter, leaf decay, damp ground and coarse sand. See the [asset credits](../public/credits.txt). |
| `src/surfaces.js` | Blend those materials with the original sand and soil, perturb normals, adjust roughness and illuminate leaf backs. Wind and contact deformation also run when casting shadows. |

## Contact, drops and mist

`brush.js` keeps a grid of damped springs at 12.5 cm spacing. The system only integrates active cells. The traveler displaces them radially and in the direction of travel. Low blades flatten near the soles. On release the horizontal spring relaxes with slight overshoot. The foot pressure channel also breaks up the low mist. This is a local approximation. It does not solve every leaf-to-leaf collision, and close leaves can intersect. Larger trunks, roots and rocks stay rigid. The lens clears foreground leaves in the main view to keep the traveler visible.

`dew.js` tracks 120 hanging points on the carefully placed plants. It shares tip motion with the foliage shader, uses a slower refill under the midday sun and lets contact release a bead early. After detachment, drops inherit part of the tip velocity and fall under gravity. The tiny impact is a pair of secondary droplets at the terrain. The highlight speckles elsewhere are part of the procedural surface. There is no accumulating rain or water transfer between leaves.

`light-field.js` reconstructs view rays, stops at opaque depth and integrates drifting density, sunlight and shade. The volume follows the terrain and fades out over open sand. A separate, slower layer moves between distant headlands. The morning/evening envelope is tied to the daylight slider. See [measurements](shadows.json) for the repeatable shadow and atmospheric checks.

## Jump behavior

The traveler takes off at 3.32 m/s on dry ground and falls at 9.81 m/s². A level jump rises about 56 cm. Takeoff speed drops with water depth. The world-space solve finds the landing height on the moving player's path. Airborne travel stops the stride clock, avoiding phantom footsteps, while the rig tucks the legs and absorbs the landing. The camera follows part of the vertical rise. The standing collision boundaries around large boulders and trees remain solid. The jump is for moving across the ground and wading, without climbing rocks.
