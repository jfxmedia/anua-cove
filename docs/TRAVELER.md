# Walking the cove in third person

Press **V** or tap the eye icon to follow the traveler. Start at the western rocks, walk onto the open sand and orbit while standing still. The mouse wheel moves the camera closer. On a phone, the left thumb moves and the right thumb orbits. Each fresh load opens in first person.

Press **Space** or tap the jump arrow. In chest-deep water the traveler begins to float and the same control initiates a dive. See [the field guide](UNDERSTORY.md) for the movement and vegetation checks.

## Camera and motion

- `camera.js` follows a point 1.44 m above the terrain. A shoulder offset leaves the center of the view clear. The offset and follow distance decrease in portrait. A clearance test shortens the camera arm for solid footprints, the bed and passing waves. When space opens it eases back out. If the camera is pressed close to the traveler the body is temporarily hidden. The main view also fades leaves between the subject and lens. Their shadows remain intact.
- `physics.js` captures the world point and direction of each footfall at the same substep that stamps sand or disturbs water. The first contact comes after 40 cm of travel from rest. Alternating steps then occur every 75 cm. Only grounded movement advances the stride.
- `footing.js` indexes static runoff props before the first visibility pass compacts the instance buffers. A one-metre grid rejects distant objects. Probes compare the terrain with the top of nearby triangles under the heel, forefoot, centre and sides. The probe ignores props smaller than 8.3 cm and rises over 32 cm. Collision proxies still block large rocks and trunks. High boulders remain outside the walking route.
- `stride.js` holds the loaded foot in place, rolls from heel through ball and swings toward a predicted landing. Reversals pivot on the support foot. Braking finishes the free step before shifting weight. A jump carries the departure pose into a knee tuck and extends toward the two landing contacts. `traveler.js` limits pelvis height using both legs' reach, solves the knees and compensates with the spine, shoulders and head. The stone blends from the grip to the physics trajectory. `swim-pose.js` takes over in deeper water. Both cameras share the movement clock and body contact poses.
- The 26-joint rig combines procedural motion with [Blender and Rigify swim clips](ANIMATION.md). Sharp turns may still pivot across a small stone and a narrow lip between sample points can intersect the foot. Cloth follows the skeleton. The face has no speech or expression rig. The primary, reflection and sun passes share the same skin matrices and hair cutout.

## Jump and breaststroke

The same 26-joint mesh uses new runtime controls. From rest, a jump loads both legs over 104 ms, rocks onto the toes and swings both arms through. A sprint shortens the preparation to 41 ms and pairs the free knee with the opposite arm. The launch speed in air stays at 3.32 m/s. The landing reach follows estimated time to ground. Both the feet and the physical footprints use the same landing offsets.

In water, each stroke takes about 1.6 seconds at normal speed or 1.23 seconds at sprint speed. The phase starts at the end of the glide. The hands fan outward, catch around 20%, then sweep in under the chin. The shoulders lift while the elbows fold. The knees fold under the hips as the hands gather. Around 52% the heels are still inside the knees. As the hands reach forward, the knees narrow and the feet sweep out and back. Propulsion peaks around 69%. The legs close and point by 87%, giving a quiet glide. The analytic solver used for the initial clip bake and transitions sets each knee and ankle width in metres, then derives the sideways angles from the lengths of the skinned bones. The timing tracks also drive water impulses and paired wake loads.

Surface swimming keeps the head up. The rig samples water at the lower beard as well as the body, leaving 33 mm clearance under the beard in the solved surface pose. Spray, the fine render waves and the motion of diving or surfacing can still cross that level. During a dive the spine flexes through a smaller arc and the hips follow the chest into the glide. Releasing movement at depth relaxes the kick and leaves a gentle sculling motion. At the surface the knees fold to tread water. On the way back to shore the rig blends the last stroke into grounded footsteps.

### Motion references

The following sources were used for observation only. The game contains original joint curves and no reference footage.

- [Open-water swimmers](https://stock.adobe.com/video/underwater-shot-of-two-men-swimming-breaststroke-on-the-surface/340618304), frames 550–673. The legs trail through the catch. Hands recover before the legs close.
- [Overhead kick](https://stock.adobe.com/video/277325115), frames 93–103. The heels come up inside the knees and stay close until the outward press.
- [Underwater profile](https://stock.adobe.com/video/dolly-shot-of-female-swimmer-in-cap-and-goggles-swimming-underwater-with-breaststroke-technique/162222488), frames 204–243. The projected knee angle changes quickly through the heel draw and kick. [Side breathing sequence](https://stock.adobe.com/video/a-young-strong-man-swims-breaststroke-in-the-blue-water-of-an-indoor-pool-side-view-slow-motion/502828984) shows the chest rising with the pull. The surface pose retains more neck extension through the glide for visibility.
- [Front view](https://stock.adobe.com/video/393808147), frames 98–145, and [three synchronized 24-frame animations](https://en.wikipedia.org/wiki/Breaststroke) informed the high elbow catch and the narrow recovery. See also [Swim England coaching](https://www.swimming.org/masters/improving-your-breaststroke-technique/).
- [Exercise sequences](https://github.com/yuhonas/free-exercise-db/tree/main/exercises) for standing long jump, single-leg stride jump, knee tuck and repeated box jumps informed the countermovement and arm drive.

## Rebuild the character

The game ships with the processed GLB and WebP textures. This optional offline asset step uses Python 3 with NumPy and the Node dependencies installed by `npm ci`. Run it from the project root.

```sh
python3 tools/traveler.py originals/traveler
npm run build
node tools/standalone.mjs
```

The script downloads missing source files, including the large MakeHuman asset packs, and checks their SHA-256 hashes against [the source manifest](../tools/traveler-sources.json). It fits the adult body and clothing, removes covered geometry and remaps source weights. `tools/tailoring.py` shapes the camp collar and frays the hems. `tools/island-wear.mjs` bakes the original leaf, hibiscus, turtle and toucan print into the fitted shirt. `tools/surfer_hair.py` builds a layered crown and facial hair around the jaw. `tools/strands.mjs` bakes the shared clump texture. Hair tips follow a weighted joint while facial hair stays attached to the head. The exporter writes a single portable `public/assets/traveler.glb` and separate WebP maps. See [credits](../public/credits.txt) for authors and source licenses.

## Motion checks

Run `node --test tests/{traveler,jump,breaststroke,swimming}.test.mjs` for rig integrity, independent incline contact even after visibility culling, planted-foot drift at 30, 60 and 144 Hz, jump, reversal, orbit and stone release. These are simulated time steps. Use `npm run check` followed by `npm run check:webgl` to check the production bundle.

For a repeatable third-person inspection on the desktop, start on the western beach and press **V**. Walk and stop on uneven sand, reverse direction, sprint, jump and throw a stone. Orbit the front and back, then wade and swim. On a local verification build, standing at x 3.3633 and z 2.6982 with heading zero puts the right foot on a shore stone. Check from a rear quarter angle with the camera looking downward. Repeat after ten minutes to check for throttling.

## Checking the shadow fix

The original timing gate held one sun map for 310 ms on Mobile or 145 ms on High. The current renderer splits fixed scenery and wind-blown or skinned geometry into two maps. Both use the same sun transform. The moving map uses the exact simulation time of each rendered frame. The fixed map refreshes on reset and daylight changes. This increases GPU work and allocates an additional depth target. When tuning for a slower phone, try lowering render scale first.

With the built site on local port 3000, run `node tools/shadow-check.mjs`. This uses an isolated first-person view to exclude the moving character. It temporarily enables color writes on the animated shadow pass, reads back the central 768 × 768 pixels and compares the foliage coverage. Gameplay performs no such readbacks.

| Preset | Same instant repeated | Seven consecutive 1/60 s steps | Fixed redraws at constant sun | After a daylight change |
|---|---:|---:|---:|---:|
| Mobile | 0 changed pixels | 1,065–1,159 changed per step | 0 | 1 |
| High | 0 changed pixels | 1,942–2,072 changed per step | 0 | 1 |

With the sun and wind held still, brushing the verge changed 446 shadow pixels on Mobile and 1,689 on High. Removing the deformation changed the same number back. In the mist test, the High pass changed 58,636 of 62,084 samples as the fog drifted. Repeating the same instant changed zero. The mean layer opacity on High was 9.55% at 07:06 and 1.71% at 13:48.

[Raw measurements](shadows.json) were taken in Chromium 156 with SwiftShader. The sample interval is simulated. See [the timed walk](walk.json) for measured browser intervals. On the device, pause on the shaded path and watch one frond shadow cross the sunlit sand while the camera stays still. A drop in the whole scene's frame rate will still affect the shadow. Repeat after ten minutes at the same quality, scale and camera setting.
