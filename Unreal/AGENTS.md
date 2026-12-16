# Working on Anua Cove in Unreal

This folder is the UE 5.9 beach study. Read README.md here. In a full checkout also read the root instructions. Keep this requested line of work on the dedicated `unreal` branch in its own checkout. Preserve the browser game, main branch and deployment. Keep generated assets, reviews, logs, personal settings and machine paths out of Git. A ZIP is a standalone snapshot.

## First task on the Windows host

- Verify the selected computer, project path, engine version and GPU from actual evidence. A paired phone controls the G16 host. A Linux cloud checkout alone cannot access the host's loopback server.
- Run `.\Beach.cmd status` in this directory if a session may already exist. Otherwise run `.\Beach.cmd start` and follow `Saved/BeachStatus.json` and `Saved/Logs/AnuaCove.log`. Allow cold shader compilation. Do not launch duplicate instances. Inspect failures, fix the cause and retest. Use the installed engine's stubs and plugin sources for build-specific API differences.
- The first real G16 run is pending at initial handoff. Verify the selected D3D12 adapter, the generated map and both palms. Read an actual image file using an image viewing tool. Report the observed result and share a representative image with the user.
- Use Epic's native Unreal MCP on loopback. Check process and project identity before writes. Discover `AnuaBeachTools` with `list_toolsets`, inspect the actual schemas with `describe_toolsets` or `describe_tools`, then use `call_tool`. If Tool Search is off, inspect the directly listed tools. Confirm a successful status call through Codex as well as the launcher's discovery check. Use the readme tool before using the native Python scripting toolset.
- Never expose the port or broaden allowed origins. Avoid arbitrary script execution when a project tool suffices. For a shutdown use `.\Beach.cmd stop` when idle. Preserve unsaved work. Never kill unrelated editor processes or discard edits.

## Iterate

1. Start with a specific visual observation and a matched baseline. Use `beach_status` for the active phase, level, errors and paths. Keep one job in flight. A queued response only acknowledges the request. Poll until ready or failed.
2. Edit generator or shader sources. `build_beach` reloads the scene and geometry modules and captures a quick still. It reuses unchanged levels and geometry. Restart after changes to the host, registry, launch options or preview presets. Keep geometry in metres with +Y seaward, Z up and the material clock in seconds. Preserve the shared shoreline in geometry, shading and displacement.
3. `review_beach` accepts a mode. Use `quick` for the general view or `waves` for initial water work. Inspect the PNGs at identical poses and times before and after the change. Look for continuous incoming movement, clear troughs, intermittent breaking, foam breakup and retreat, wet sand, floating trunks or gaps between leaflets. Use `motion` if timing needs closer inspection and `detail` for close stills. No routine movie renders.
4. Recheck `.\Beach.cmd status` after a capture. Validate visually even when file checks pass. Separate observed image quality from estimated quality and real-time performance. Report the actual evidence, unresolved failures and next reproducible step.
5. Offline checks from this folder are `python -m unittest discover -s Tests` and, with Microsoft's standalone DXC, `python Tests/compile_shaders.py path-to-dxc`. These check geometry, launcher safety, preview contracts and shader bodies. The engine must also compile the actual materials, render the map and expose the project tools on the G16.
