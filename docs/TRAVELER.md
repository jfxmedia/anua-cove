# Walking the cove in third person

Press **V** or tap the eye icon to follow the traveler. Start at the western rocks, walk onto the open sand and orbit while standing still. The mouse wheel moves the camera closer. On a phone, the left thumb moves and the right thumb orbits. Each fresh load opens in first person.

Hold **Shift** while moving on the keyboard to run. On a phone, tap the runner on the right to toggle running speed while moving the left stick. Centering or releasing the stick stops movement without turning off the run selection. Tap again to return to walking speed. Drag the open screen to look. The toggle clears when entering or leaving the water, climbing, opening settings or pausing. While swimming, tap it to swim faster when moving the stick. Press **Space** or tap the jump arrow. In chest-deep water the traveler begins to float and the same control initiates a dive. See [the field guide](UNDERSTORY.md) for the movement and vegetation checks.

## Camera and motion

- `camera.js` follows a point 1.44 m above the terrain. A shoulder offset leaves the center of the view clear. The default arm is 1.78 m in portrait and 2.14 m in landscape. A clearance test shortens the camera arm for solid footprints, the bed and passing waves. When space opens it eases back out. If the camera is pressed close to the traveler the body is temporarily hidden. Leaves between the subject and lens stay visible.
- `physics.js` captures the world point and direction of each footfall at the same substep that stamps sand or disturbs water. Only grounded travel advances the stride. A change of 0.75 on the gait clock means one step. `gait.js` varies its length from 48 cm at low speed to 86 cm at a brisk walk and 1.22 m at a run. Full forward input on level dry sand gives about 162 walking or 174 running steps per minute. The camera bob, sole targets and wading wake follow that same clock.
- The walking and running foot paths use [CMU walk 35_01](https://github.com/una-dinosauria/cmu-mocap/blob/master/data/035/35_01.bvh) and [run 09_01](https://github.com/una-dinosauria/cmu-mocap/blob/master/data/009/09_01.bvh) as movement references. The curves were fitted by hand for this character. A run shortens the planted phase, brings the foot closer under the body at contact and lifts the heel back after toe-off. The shoulders counter the hips and the elbows tuck as the torso pitches forward.
- Solid bases cover coconut and understory palms, Pachira trees and the mature and daughter stems of banana plants. Extra segments follow leaning trunks and low forks up to jump height. The collision grid checks which sections overlap the player. Leaves, ground cover and young banana shoots still yield.
- `footing.js` indexes static runoff props before the first visibility pass compacts the instance buffers. A one-metre grid rejects distant objects. Probes compare the terrain with nearby triangles under the heel, forefoot, centre and sides. Loose props smaller than 8.3 cm or over 32 cm high are excluded from this detail pass. Solid obstacles and mountain trail stones have their own support queries.
- `stride.js` holds the loaded foot in place, rolls from heel through ball and swings toward a predicted landing. A sharp turn shortens the stride and widens the next plant while the hips catch up. The stance foot pivots about the ball. The free heel and toe stay on their own side even when reversing, landing or interrupting a stop. A moment of zero velocity with the stick held no longer triggers the idle stance. A jump carries the departure pose into a knee tuck and extends toward the two landing contacts. `traveler.js` limits pelvis height using both legs' reach, solves the knees and compensates with the spine, shoulders and head. The stone blends from the grip to the physics trajectory. `swim-pose.js` takes over in deeper water. Both cameras share the movement clock and body contact poses.
- The 52-joint rig combines procedural motion with [Blender and Rigify swim clips](ANIMATION.md). Sharp turns may still pivot across a small stone and a narrow lip between sample points can intersect the foot. Cloth follows the skeleton. The face has no speech or expression rig. The primary, reflection and sun passes share the same skin matrices and hair cutout.

For a reversal check, run along the sand, tap backward mid-stride, switch forward and cut sideways. Repeat after a brief stop and in knee-deep water. Watch the inside ankle, the stance toe and the first foot to land. The Traveler tests compare lateral joint order in the rotating body frame, check the deformed skin below the knees and measure frame-to-frame foot travel at 20, 30, 60 and 144 Hz.

## Jumping and water transitions

- Release forward movement after takeoff to coast. In flight, direction changes have less authority than on the ground. Predicted impact speed opens the arms and lowers the torso before the feet land.
- Walk into a rising wave and stop. The traveler bends his knees and spreads his arms. The signal compares the water level at one position 150 ms apart so stepping into deeper still water cannot cause a false brace.
- Jump into deep water to carry the hips through the change to flotation. Entry speed sets the splash strength. Turn during a breaststroke to see the shoulders bank and the inside pull shorten. The feet follow the turn during the press. The original Blender actions still set stroke timing.
- Run `node --test tests/{foliage-guard,jump,rock-jumps,breaststroke,swimming,traveler}.test.mjs` in Bash.

## Walking over obstacles and through vegetation

Keep walking to take a low step. `STEP_HEIGHT` in `rock-floor.js` defaults to **0.40 m** up or down, measured from the current support. A low shelf on a larger rock can qualify. The solver checks tread depth, width, height variation and overhead clearance. A greater drop starts a fall. The height is a gameplay setting. Keep pushing forward against a higher ledge to climb automatically when there are reachable holds and a safe landing. Trees still require Jump to grab the trunk.

For a new static solid, register its oriented footprint and a `shape.height(x, z)` function returning the highest surface in world metres or `-Infinity` outside. Supply a `shape.face` probe only for climbable holds. The geometry loader builds these queries from upright meshes. Trunk and canopy collision volumes alone have no supporting surface.

1. The walker samples along actual travel. Three adjacent height differences separate sustained grade from a sudden rise or drop. The filtered grade and step height shorten stride and reduce approach speed. The camera follows the hill by at most 4.5° and fades the correction when looking across it. Look input stays independent.
2. Each swing probes the route between the planted foot and its predicted landing. The solver lifts the toe early at a riser and carries the heel beyond a drop. Near a ledge the physics substeps retain a landing for the last part of the swing. A turn or large change of reach releases it. The same point drives the print, sound and rendered stance.
3. Uphill the traveler pitches forward from the pelvis and spine. Downhill he sits back and flexes the loaded knee before extending his free foot. The solver bounds vertical transfer in world space, then checks actual leg reach. A narrow lip between samples can still clip the heel or toes, especially at running speed.
4. `BrushField.obstruction` checks chest and face height along the path. Each arm reaches for the strongest movable crossing on its side. A frond spanning the path gets one hand. In dense foliage the palms alternate their reach with the stride, and a short hold bridges gaps between blades. The traveler lowers his chin for higher contacts. The guard yields to jumping, climbing, swimming and throwing. The normal swept arm and hand contacts drive the existing leaf springs in both cameras. Wind can move a leaf tip away from its resting sample. The first-person body stays hidden.

The timing draws on [Prentice et al. on ramp transitions](https://pubmed.ncbi.nlm.nih.gov/15531172/), [Lay et al. on slope loading](https://doi.org/10.1016/j.jbiomech.2005.05.005) and [Moudy et al. on stepping down](https://pubmed.ncbi.nlm.nih.gov/31896535/). Implementation references include [Rapier autostep](https://rapier.rs/docs/user_guides/javascript/character_controller/), [Unreal pose warping](https://dev.epicgames.com/documentation/en-us/unreal-engine/pose-warping-in-unreal-engine), [two-bone IK](https://docs.unity3d.com/Packages/com.unity.animation.rigging@1.2/manual/constraints/TwoBoneIKConstraint.html) and [interactive foliage springs](https://dev.epicgames.com/documentation/en-us/unreal-engine/python-api/class/InteractiveFoliageActor?application_version=5.4).

Run `node --test tests/{auto-step,terrain-stride,traveler,camera,foliage-guard}.test.mjs` in Bash. For an island check, walk from (0.12, 17.07) at yaw 1.178 radians over the mossy rock. Walk from (−24.2, 50) at yaw π/2 for the guard. Watch the palm before the chest arrives and the branch after the elbow passes. Compare side and rear views on the hillside at x = 5.5 between z = 18 and 23.

## Tree climbing

Face a coconut palm or a mature trumpet tree at its base and tap **Jump** or press **Space**. The hop ends in a bear hug. Push the left stick up to climb or down to descend. Push left or right to circle the trunk. Diagonal input combines both motions. **WASD** and the arrow keys do the same on the keyboard. Release to hold the current position, even halfway through a stroke. Keep pressing down at the base to step off. If the ground is blocked or out of reach, move around to another side. Turn away from the tree to make a normal jump. Low rosettes, bushes, buttressed trunks and low forks have no climbing path.

Once the hop ends, press **Space** or tap **Jump** again to hang by both hands at the current height. On a leaning trunk the traveler circles to the underside first. On a straight trunk he keeps his side. He tries the other way around a neighboring trunk, or lowers on the last clear side if both paths are blocked. The stick no longer climbs while hanging. Press **Space** or tap the down arrow to let go, even during the turn. Gravity takes him to the ground, a rock or the water below, not back to the launch point.

To spring away instead, press **F** or tap the right arrow that replaces the stone button while gripping the trunk. The traveler plants both feet and pushes directly away from the bark, even if the camera faces another way. If the path is blocked, circle to a clearer side. The push is unavailable once hanging. Neither climbing action throws a stone.

Each eligible tree stores its planted bark rings in `trunk-path.js`. At the hop, `trunk-climb.js` measures distance along those rings and checks room for the body on the approach side. The traveler crouches, springs up and catches with both arms before bringing the feet in. The legs push against the bark while the hands reach higher in sequence. Both arms then hold while the knees come out and the feet move up together. The lead hand changes on the next push. Wider trunks shorten the wrap. At full upward input a cycle takes 1.46–1.64 seconds and covers at most 36 cm along the stem.

The sideways motion divides each turn into 16 steps. The leading hand and opposite foot reach around first. The other pair stays planted until the weight transfers. Reversing the stick retraces those contacts. The body follows the bend of the trunk and checks for obstructions as it moves. The camera turns with the grip, keeping any offset from independent look input.

The timing and ankle roll draw on the [video analysis of professional coconut climbers](https://pmc.ncbi.nlm.nih.gov/articles/PMC3681038/). The staggered hands and paired feet are an adaptation for the traveler without an ankle strap. [Kovar, Schreiner and Gleicher](https://graphics.cs.wisc.edu/Papers/2002/KSG02/) describe holding a contact in world space while the root moves. The shared two-bone solver in `climb-pose.js` uses that principle for wrists and ankles. The game derives the pose at runtime from its own rig and tree geometry. The ring approximation omits fine bark relief and individual fronds.

Run `node --test --test-concurrency=1 tests/{trunk-path,trunk-climb}.test.mjs` for the planted geometry, skinned contacts, camera clearance, mid-climb reversal, dismount, suspended grips and drops. Try the western palm near (−2.18, 14.81) and the leaning palm at (−17.35, −4.2).

## Rock climbing

Running directly at a low, narrow obstacle can trigger a one-handed vault. The traveler checks the hand plant, leg clearance, landing and next stride before committing. If the route is blocked, ordinary obstacle handling stays in effect. The mobile Run toggle stays selected through a vault. Releasing the stick still stops the run after landing.

Keep moving forward into the obstacle to climb. This also works on successive shelves at the waterfall. From a standstill you can tap the jump arrow or press **Space** to reach for a ledge. The camera can move independently after the approach starts. Pull back on the stick or press **S** before the final press to return to the start. Keep moving forward to continue across the top, or release to stand. If the approach is blocked, too steep at the landing or too narrow for both feet, try a different side. An unavailable climb leaves the normal jump or dive in place.

| Measured rise | Movement |
| --- | --- |
| 13 cm to below 63 cm | Place a foot first, shift weight and bring the other foot up. |
| 63 cm to below 1.74 m | Brace on the lip, press on the palms, replace one hand with a high knee and stand. |
| 1.74 to 6.5 m | Move close to the wall. Reach and push with alternating limbs in short stages, then pull over the rim. |

The height is relative to the current support. The first stable shelf can be lower than the summit. `rock-shape.js` shares one triangle index per mesh and converts rays to local space, including the instance's actual rotation and vertical scale. New solid geology placements marked `stone` in `wet-assets.js` inherit climbing through `geometry.js`. For another placement system attach a matching `rockShape` to the obstacle before indexing it. Loose pebbles and other small props remain foot-placement details.

To jump between rocks, move toward the next shelf and press jump before leaving the edge. Releasing forward lets the traveler coast. A clear arc lands on the scanned surface. When the arc falls short, the traveler can automatically catch an approaching face, then step, pull up or climb. The catch needs reachable holds and a clear landing. Pulling back during the first part of the catch releases it and gravity resumes.

After 75 ms of blocked forward movement the traveler checks the obstacle for a reachable shelf, including a higher tread on the current rock. A brief brush or sideways step leaves the traveler walking. At the waterfall the next stride triggers the reach when a foot meets the riser. A clear landing and enough room to pull up are both required. The first 120 ms carry the incoming stride into the reach. In flight a short probe tests nearby faces against the predicted height of the feet. A rejected face is skipped for the rest of the jump. The pose blends from the last airborne frame over 148–198 ms. A faster approach shortens the initial plant. Travel between holds speeds up enough to shorten typical wall climbs and mantles by another 16.5% and low steps by 10%. The catch and the 240 ms loaded transfer keep their timing. Broad shelves can take longer to cross.

`rock-grit.js` follows locked holds on the same clip clock. After the rig updates, it checks the solved wrist or ankle against the rock face or shelf. A contact can dislodge one to three chips, and a stationary hold cannot fire again. Supported steps and landings use the physics prints. A pool of 16 small instances shares the existing pebble geometry and material in the main view. They tumble, bounce against the rock or ground and disappear on water contact. Randomness is cosmetic and independent of placement and player physics.

The route planner `climb-route.js` probes for an approach, foot room across the landing, clearance and a reachable front. `climb.js` plans a timed path for the pelvis and four contacts from the sampled face and crest. The physics substeps move the player's reference point along it. `climb-pose.js` fits the arm and leg chains to those targets at render time. Planted targets stay in the rock frame while the root moves. The solver respects bone lengths, so a hand or foot can still miss or clip an irregular surface near full extension. The climb is guided along one route. It does not model friction or finger strength, allow free lateral traversal or solve a roof overhang. Gravity resumes when the traveler leaves support.

The design draws on Guerrilla’s [traversal presentation](https://gdcvault.com/play/1024699/Player-Traversal-Mechanics-in-the) for measuring the ledge and locking contacts, Epic’s [motion warping](https://dev.epicgames.com/documentation/en-us/unreal-engine/motion-warping-in-unreal-engine) and [distance matching](https://dev.epicgames.com/documentation/en-us/unreal-engine/distance-matching-in-unreal-engine) for adapting motion to the target, and [REI’s technique photographs](https://www.rei.com/learn/expert-advice/climbing-techniques.html) for the hip turn, foot drive and mantle. The implementation uses the existing rig and Three.js math. The browser uses local animation samples and the existing rig. There is no runtime animation service.

Run `node --test tests/{traveler,jump,rock-shape,climbing,rock-jumps,rock-grit,trunk-collisions}.test.mjs` in Bash. Run `node tools/climb-check.mjs` to sweep twelve approach angles around the island’s solid rock placements at 30 Hz. This offline test keeps the water below ground, uses actual rock and vegetation collision data and checks the climb, handoff and next 3.1 seconds of forward movement. It counts reachable approaches. Several may lead to the same shelf. Check the actual landmark in third person from the sand just inland of the large slanted boulder. Orbit during the press, release movement at the top and then jump off. Repeat with a high rock at the edge of the cove. On a phone check the stick and camera together.

### Climbing motion sources and checks

`src/climb-motion.js` stores three small sets of samples. The game stretches them over each route and mirrors the lead side as needed. The rock sets the height, contact points and number of steps. The source skeletons and their root translations stay offline.

- [CMU 01_02](https://github.com/una-dinosauria/cmu-mocap/blob/master/data/001/01_02.bvh) shows a person climbing on playground equipment. The hip and ankle heights in frames 487–587 at 120 Hz capture a push into the next hold, including the foot lifting a little above its landing before settling. For a tall face, the game applies a retimed push to each change of support. The supporting leg extends as the other knee rises.
- [CMU 81_14](https://github.com/una-dinosauria/cmu-mocap/blob/master/data/081/81_14.bvh) is a person backing off a ledge. Reading nine shoulder-to-hip angles from frame 1900 back to 1202 gives the torso lean during the press, knee transfer, crouch and recovery. The game plans its own timing and keeps room for the camera and hands. See [usage rights for the CMU captures and Bruce Hahne’s BVH conversion](https://github.com/una-dinosauria/cmu-mocap/blob/master/READMEFIRST.txt#L169-L185).
- [Quaternius Universal Animation Library 2](https://opengameart.org/content/universal-animation-library-2), CC0 1.0. The Standard pack’s `ClimbUp_1m_RM` is a fast running step onto a one-metre obstacle. Frames 4–14 at 30 Hz supply the leading and trailing knee directions through the weight transfer. The game projects the knee along a forward bend plane perpendicular to the hip-to-ankle axis. The sampled outward component adjusts that plane as each leg folds.

To reproduce the bake, place the two linked BVH files and the Standard archive’s `Unreal-Godot/UAL2_Standard.glb` in one directory outside the repository. Run `node tools/animation/climb-motion.mjs /path/to/directory` from the project root after `npm ci`. The importer verifies all three hashes before writing the generated module. The in-place animation pack uses different keys. The browser needs no extra downloads. See [asset credits](../public/credits.txt).

Check the rear view with the camera facing directly into the wall, then move to the side to check clearance. On the western boulder the leading heel draws back, the knee comes up between the arms and one hand moves onto the shelf. On the taller granite face each foot takes a short step while the other leg lengthens. Test backing down before the press as well. At simulated 30, 60 and 144 Hz the climbing tests measure actual posed knees relative to hips and ankles. The exact path can still miss a hold or intersect uneven stone, particularly at slanted edges and very high reaches.

## Jump and breaststroke

The same 52-joint mesh uses new runtime controls. From rest, a jump loads both legs over 146 ms, rocks onto the toes and swings both arms through. A sprint shortens the preparation to 54 ms and pairs the free knee with the opposite arm. The launch speed in air stays at 3.32 m/s. The landing reach follows estimated time to ground. Both the feet and the physical footprints use the same landing offsets. A dry launch rises about 56 cm. Water reduces the push. Travel speed sets the arm swing and split between leading and trailing legs. Predicted contact time controls the reach, and impact velocity controls compression. Walking off a lip starts a fall without a takeoff impulse.

In water, each stroke takes about 1.6 seconds at normal speed or 1.23 seconds at sprint speed. The phase starts at the end of the glide. The hands fan outward, catch around 20%, then sweep in under the chin. The shoulders lift while the elbows fold. The knees fold under the hips as the hands gather. Around 52% the heels are still inside the knees. As the hands reach forward, the knees narrow and the feet sweep out and back. Propulsion peaks around 69%. The legs close and point by 87%, giving a quiet glide. The analytic solver used for the initial clip bake and transitions sets each knee and ankle width in metres, then derives the sideways angles from the lengths of the skinned bones. The timing tracks also drive water impulses and paired wake loads.

Surface swimming keeps the head up. The rig samples water at the lower beard as well as the body, leaving 33 mm clearance under the beard in the solved surface pose. Spray, the fine render waves and the motion of diving or surfacing can still cross that level. During a dive the spine flexes through a smaller arc and the hips follow the chest into the glide. Releasing movement at depth relaxes the kick and leaves a gentle sculling motion. At the surface the knees fold to tread water. On the way back to shore the rig blends the last stroke into grounded footsteps.

### Motion references

The following sources were used for observation only. The game contains original joint curves and no reference footage.

- [Open-water swimmers](https://stock.adobe.com/video/underwater-shot-of-two-men-swimming-breaststroke-on-the-surface/340618304), frames 550–673. The legs trail through the catch. Hands recover before the legs close.
- [Overhead kick](https://stock.adobe.com/video/277325115), frames 93–103. The heels come up inside the knees and stay close until the outward press.
- [Underwater profile](https://stock.adobe.com/video/dolly-shot-of-female-swimmer-in-cap-and-goggles-swimming-underwater-with-breaststroke-technique/162222488), frames 204–243. The projected knee angle changes quickly through the heel draw and kick. [Side breathing sequence](https://stock.adobe.com/video/a-young-strong-man-swims-breaststroke-in-the-blue-water-of-an-indoor-pool-side-view-slow-motion/502828984) shows the chest rising with the pull. The surface pose retains more neck extension through the glide for visibility.
- [Front view](https://stock.adobe.com/video/393808147), frames 98–145, and [three synchronized 24-frame animations](https://en.wikipedia.org/wiki/Breaststroke) informed the high elbow catch and the narrow recovery. See also [Swim England coaching](https://www.swimming.org/masters/improving-your-breaststroke-technique/).
- [Exercise sequences](https://github.com/yuhonas/free-exercise-db/tree/main/exercises) for standing long jump, single-leg stride jump, knee tuck and repeated box jumps informed the countermovement and arm drive.

## Fitting the shirt and shorts

For the standing profile, compare the [Patagonia Go To](https://www.patagonia.com/product/mens-go-to-lightweight-button-down-shirt/52691.html) worn over shorts and the back views of the [Faherty Breeze](https://fahertybrand.com/products/ss-breeze-shirt-molokai-scenic-tropical-1) and [camp shirt](https://fahertybrand.com/products/ss-breeze-camp-shirt-golden-beach-stripe). These are visual references only. The fabric hangs from the upper back, clears the waist and curves up at the side seams near wrist height. Check that the hips rest over the ankles with the knees relaxed. The change in posture blends out as the traveler moves.

`tools/tailoring.py` shapes the shirt and subdivides the shorts offline. The front of the shirt follows a raised thigh more closely than the back. Both thighs influence the shorts at the inseam. The cuff follows the upper shin slightly during a deep bend. Check high steps, the knee tuck, the final pull onto a ledge and the breaststroke recovery for intersections. Cloth uses bone weights, so tight folds can still intersect at extreme joint angles. The standing test in `tests/traveler.test.mjs` measures the posed shirt at four heights from 91 to 118 cm above the feet.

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

## Articulated hands and motion layers

The 52-joint traveler has three weighted joints per digit. Fingers and Tips retain the first two middle-finger joint names for hand contacts. Run `python3 tools/traveler.py originals/traveler` then `python3 tools/hand-poses.py originals/traveler` with NumPy and SciPy. The bind helper supplies identical anatomy to both generators. Adjust the open, rest and fist targets in the generator and time the curl in hands.js and traveler.js. Rigify's Digits.L and Digits.R control manual overrides on new takes.

Run `python3 tools/capture-gait.py /path/to/bvh-folder` with the two CMU files linked above to fit phase-aligned pelvis, shoulder, elbow and heel curves. The four-harmonic fit samples each stride at 48 positions. The game retains foot placement and jump physics. arm-takes.json contains normalized-on-read XYZW rotations scaled by 32767 for eight upper-limb joints from NVIDIA Kimodo. Walk samples 36–73 of example 05 use a six-frame seam blend. Cove uses 43 frames generated offline from example 01 with SOMA-RP-v1.2. The runtime maps the jump to vertical speed and mirrors the opposite lead. No inference runs on the player's device.
