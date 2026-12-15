# Blender tools for Codex

These four tools run on the authoring computer through the [MCP Python SDK](https://github.com/modelcontextprotocol/python-sdk). Each call starts a fresh background Blender process with offline mode and automatic script execution disabled. The bridge uses standard input and output. It opens no network port and has no telemetry or general Python execution tool. Only configure a trusted, locally generated Traveler project and a private directory for the Codex profile. Blender's offline flags do not sandbox arbitrary files.

## Set up once per cloud workspace

Tested on Linux with Blender 4.3.2 on PATH, Codex CLI, Python 3.12 and `mcp==1.29.0`. Use the preinstalled SDK or install that version in a private Python virtual environment. The profile and all takes belong outside the repository.

```bash
bridge=tools/animation/bridge
studio=/workspace/Anua-Animation
profile="$studio/bridge/codex"
bash "$bridge/setup.sh" "$studio/Traveler.blend" "$profile"
python3 -I "$bridge/client.py" "$profile" check
```

Setup writes only to the designated Codex profile and stores absolute paths. Use a persistent checkout. Repeat setup after moving the scripts or changing the source path. The check opens a real MCP session, inspects both actions, tests rejected input, compares an eased knee edit at the loop boundary, removes its own test take and verifies a CPU-rendered PNG.

Launch a new Codex CLI session with `CODEX_HOME="$profile" codex` in an authenticated environment. The profile has independent login state. For an existing cloud chat or an environment without a CLI login, run the same tools directly through the local client. The local client accepts either the profile directory or a trusted `Traveler.blend` path as its first argument. Run `python3 -I "$bridge/client.py" --help` for the call syntax. No extra model call is required by the client.

```bash
python3 -I "$bridge/client.py" "$profile" inspect_traveler
python3 -I "$bridge/client.py" "$profile" sample_stroke \
  '{"action":"Dive","frames":[25,33,41],"bones":["KneeR","FootR","Head"]}'
python3 -I "$bridge/client.py" "$profile" preview_stroke \
  '{"action":"Surface","frame":33,"view":"side"}' "$studio/tuck.png"
python3 -I "$bridge/client.py" "$profile" edit_stroke \
  '{"action":"Surface","edits":[{"bone":"KneeR","frame":33,"degrees_xyz":[3,0,0],"radius":4}]}'
```

## Review an edit

- `Surface` and `Dive` select the corresponding Motion and optional Rigify Controls actions too. Samples return world joint positions in metres with +X right, +Y forward and +Z up. The orthographic side, rear, front and top previews show the skinned character in studio lighting.
- Each edit creates a new `Traveler-takes/<id>.blend` beside the original. Pass the returned ID as `"take":"<id>"` in a later call to compare or refine that copy. The optional radius eases the local rotation over up to eight frames on either side. Frames 1 and 65 are the same pose. Avoid overlapping edits to the same bone.
- The bridge allows only the 20 exported limb tracks and a maximum of 30 degrees per axis per edit. Review symmetry, glide, knee recovery, and head clearance before baking a chosen take with the character export script. The bridge never replaces a game asset, publishes a file or deploys the game.
