# Walking the cove in third person

Press **V** or choose **Third person** in the camera settings to follow the traveler. Walk toward the gap between the palms, pause and drag to orbit, then turn toward the shallows and continue. The traveler faces the direction of travel. Turning the view while stationary leaves the feet in place. On a phone, the left thumb moves and the right thumb orbits. To see small ripples from eye height, use **Camera** in the settings panel or press **V**. A reset keeps the selected view. Each fresh load opens in first person. The main link starts on the sand by the western rocks.

Tap the up arrow beside **Drop stone** or press Space to jump. Water slows the takeoff, and the landing can kick up spray. See [the field guide](UNDERSTORY.md) for the movement and vegetation checks.

## Camera and motion

- `camera.js` follows a point 1.44 m above the terrain. A shoulder offset leaves the center of the view clear. The offset and follow distance decrease in portrait. A clearance test shortens the camera arm for solid footprints, the bed and passing waves. When space opens it eases back out. If the camera is pressed close to the traveler the body is temporarily hidden. The main view also fades leaves between the subject and lens. Their shadows remain intact.
- `physics.js` integrates walking, turning and stone flight. It times alternating contacts from distance traveled. The front foot samples the same displaced water used for the tide. An impact at that foot drives the local ripple and spray.
- `traveler.js` drives a 15-joint skeleton. Each leg has a two-segment inverse kinematics solve. Ankle targets use local bed height and slope, with extra lift in water. The torso, head, hands and shoulders also respond to gait, camera direction and throws. `surfaces.js` applies the same skin matrices for the sun, mirrored camera and primary view.
- The gait is procedural. Sharp turns can still slide a foot and the terrain sampler cannot resolve every small stone. Clothes follow the rig. Rocks and trunks use collision proxies. The reflected image is reprojected between mirror updates, so small details in a reflection can lag the direct view.

## Rebuild the character

The game ships with the processed GLB and WebP textures. This optional offline asset step uses Python 3 with NumPy and the Node dependencies installed by `npm ci`. Run it from the project root.

```sh
python3 tools/traveler.py originals/traveler
npm run build
node tools/standalone.mjs
```

The script downloads missing source files, including the large MakeHuman asset packs, and checks their SHA-256 hashes against [the source manifest](../tools/traveler-sources.json). It fits the adult body, polo and cargo shorts, removes covered geometry, builds the woven hat, remaps joint weights and exports the result. Geometry, joint names and UVs live in `public/assets/traveler.glb`. The separate texture files use the mesh names. See [credits](../public/credits.txt) for authors and source licenses.

## Checking the shadow fix

The original timing gate held one sun map for 310 ms on Mobile or 145 ms on High. The current renderer splits fixed scenery and wind-blown or skinned geometry into two maps. Both use the same sun transform. The moving map uses the exact simulation time of each rendered frame. The fixed map refreshes on reset and daylight changes. This increases GPU work and allocates an additional depth target. When tuning for a slower phone, try lowering render scale first.

With the built site on local port 3000, run `node tools/shadow-check.mjs`. This uses an isolated first-person view to exclude the moving character. It temporarily enables color writes on the animated shadow pass, reads back the central 768 × 768 pixels and compares the foliage coverage. Gameplay performs no such readbacks.

| Preset | Same instant repeated | Seven consecutive 1/60 s steps | Fixed redraws at constant sun | After a daylight change |
|---|---:|---:|---:|---:|
| Mobile | 0 changed pixels | 1,065–1,159 changed per step | 0 | 1 |
| High | 0 changed pixels | 1,942–2,072 changed per step | 0 | 1 |

With the sun and wind held still, brushing the verge changed 446 shadow pixels on Mobile and 1,689 on High. Removing the deformation changed the same number back. In the mist test, the High pass changed 58,636 of 62,084 samples as the fog drifted. Repeating the same instant changed zero. The mean layer opacity on High was 9.55% at 07:06 and 1.71% at 13:48.

[Raw measurements](shadows.json) were taken in Chromium 156 with SwiftShader. The sample interval is simulated. See [the timed walk](walk.json) for measured browser intervals. On the device, pause on the shaded path and watch one frond shadow cross the sunlit sand while the camera stays still. A drop in the whole scene's frame rate will still affect the shadow. Repeat after ten minutes at the same quality, scale and camera setting.
