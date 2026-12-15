# Character animation in the cloud

The editable swimmer uses [Blender 4.3](https://docs.blender.org/manual/en/4.3/) and [Rigify](https://docs.blender.org/manual/en/4.3/addons/rigging/rigify/index.html). A small [MCP bridge](../tools/animation/bridge/README.md) lets Codex inspect, pose, render and save a separate take. The game loads only `public/assets/strokes.glb` alongside the existing skinned character. This 53,560-byte GLB contains no meshes or textures. All animation sampling runs locally. The bridge is an offline authoring tool and has no Worker route.

## Start here

Use an isolated checkout and `npm ci` as described in [AGENTS.md](../AGENTS.md). In the original animation workspace, the trusted, packed file is `/workspace/Anua-Animation/Traveler.blend`. Treat this file as a reference. Give each session its own project when making edits. Use the branch's shipped clips if another session has changed them.

```bash
studio="$(mktemp -d /workspace/Anua-stroke-XXXXXXXX)"
project="$studio/Traveler.blend"
python3 tools/animation/studio.py create "$project" --from-game
python3 -I tools/animation/bridge/client.py "$project" check "$studio/tuck.png"
```

The first command after selecting paths rebuilds both actions from the branch's GLBs and procedural body pose. It preserves edits to the shipped limb keys and refuses to replace a project. Omit `--from-game` **only** to regenerate from the analytic solver and the original hand and toe refinements. Each path checks every joint before fitting the FK controls and tests switching all five control groups on.

The authoring scripts were exercised with Blender 4.3.2, bundled Rigify 0.6.10, Node 24.22.3 and Python 3.12. The bridge uses the MCP Python SDK 1.29.0. For a new environment follow the [bridge setup](../tools/animation/bridge/README.md). The client runs through standard input and output, including in an existing cloud chat. The dedicated Codex CLI profile is optional. Never enable Blender auto-execution on a downloaded project. The tools expect a trusted file produced by this pipeline.

## Inspect or edit

```bash
client=tools/animation/bridge/client.py
python3 -I "$client" "$project" inspect_traveler
python3 -I "$client" "$project" sample_stroke \
  '{"action":"Surface","frames":[14,25,34,45,57],"bones":["Head","KneeR","FootR","HandR"]}'
python3 -I "$client" "$project" preview_stroke \
  '{"action":"Dive","frame":45,"view":"rear"}' "$studio/press.png"
```

Use `edit_stroke` on a new take for small changes. The [bridge examples](../tools/animation/bridge/README.md#review-an-edit) cover previewing and refining it. Edits are expressed in each imported bone's local Blender axes. Check both sides visually. Never assume the same Euler rotation on the opposite leg produces a mirror pose.

For manual posing in Blender open the project with automatic scripts disabled. The selected character has six textured mesh parts. The side camera follows the pelvis. Play frames 1–64 at 40 fps, with frame 65 repeating frame 1. The timeline marks the catch, insweep, knee load, press and glide. Pair these actions when switching takes.

| Object | Surface | Underwater |
| --- | --- | --- |
| Traveler | Surface | Dive |
| Motion | SurfaceMotion | DiveMotion |
| Traveler Rigify | SurfaceControls | DiveControls |

The default pose uses the original skinned armature. To use the matched FK controls, unhide **Traveler Rigify** in the Outliner. Under Object Properties → Custom Properties, raise the chosen chain's influence from 0 to 1. Key that influence independently on each Controls action to isolate a take. Unkeyed values apply across both actions.

- `Leg.L` or `Leg.R` selects the thigh, shin, foot and toe. Rotate `thigh_fk.L` and `shin_fk.L` to draw the left knee forward and load the heel. Check the rear view before opening the feet.
- `Arm.L` or `Arm.R` selects shoulder, upper arm, forearm and hand. Start with `shoulder.L`, `upper_arm_fk.L` and `forearm_fk.L`. Fingers and tips stay on Traveler.
- The FK controls match the original keys at creation. If you edit a chain directly on Traveler with the MCP bridge, leave the corresponding control weight at zero. For a fresh FK match bake the take to a working branch, then create a new project with `--from-game`.
- `Torso`, hair, head and Motion are preview references. Keep the game in charge of posture, balance, wave height and the waterline. The exporter reads only evaluated local rotations on the twenty limb joints. Scale and translation are rejected. Retime the source in `src/breaststroke.js` if changing the timing of water loads.

## Bake and check

```bash
# Point chosen at the approved .blend or its Traveler-takes/<id>.blend copy.
chosen="$project"
python3 tools/animation/studio.py bake "$chosen" --out "$studio/candidate.glb"
# After review, write the same export into this session's checkout.
python3 tools/animation/studio.py bake "$chosen"
node --test tests/{breaststroke,swimming,traveler,jump}.test.mjs
npm run check
npm run check:webgl
```

`src/stroke-clips.js` uses a [Three.js AnimationMixer](https://threejs.org/docs/#AnimationMixer) on detached rotation targets. Physics supplies the absolute stroke phase. The mixer blends the two clips by submersion. While cruising, the analytic limb solver is skipped. During a transition it blends back in to handle wading, treading and the underwater idle scull. The live torso solve preserves the head-up constraint before skinning. If the clip download fails the analytic motion remains available.

Check a rear quarter view with **V**, move into deep water, stop to tread, resume, then dive with **Space** and surface again. Watch knee recovery before turnout, head clearance, hand loads and the walking transition. The game tests also check exact loop keys and prove that a modified underwater key affects the right limb and depth. Keep a reviewed reference project outside public assets. Commit the generated GLB and any generator changes together. A clean checkout can recover the shipped motion with `--from-game`. The editable control history and private takes stay with the authoring project.
