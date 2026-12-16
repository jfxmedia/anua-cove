# Anua Cove in Unreal Engine 5.9

A small Windows editor project on the dedicated `unreal` branch. The first scene is a sandy shore, two coconut palms and moving water. The phone sends prompts to Codex on the G16. The G16 runs Unreal and renders the images. You can continue the same conversation at the PC.

**First run still needs verification on the G16.** The repository contains a scene generator, shaders and source textures. Unreal creates the level and assets locally on launch. This is an editor study with fixed review cameras. It does not include the browser game's controls or a packaged game.

## Start from your phone or PC

1. Leave the G16 plugged in, awake, online and signed in with the ChatGPT desktop app running. On a paired phone choose the G16 as the computer for the new chat. On the laptop use a local chat. A Linux cloud task has its own filesystem and cannot reach the laptop's loopback server.
2. Give that chat the following prompt. It can perform the setup from a Windows folder where you keep projects.

   > Set up Anua Cove on this G16. Clone https://github.com/jfxmedia/anua-cove.git branch unreal into a separate folder, or reuse its dedicated checkout. Read Unreal/AGENTS.md. Verify the installed UE 5.9 build and the GPU, run Unreal/Beach.cmd start, diagnose any errors and verify the native MCP project tools. Open the actual first PNG, show it to me and report what you see. Keep everything local. Leave the web game alone.

3. Save the checkout's **Unreal** folder as a project, for example **Anua Cove · Unreal**. Trust it only after reviewing the source. The first launch creates `.codex/config.toml` in that folder. If the current chat started before the file existed, reopen that project in a fresh G16 chat to load the server. The launcher can create the first image independently of Codex tool discovery.

For a manual start, run these commands once in Windows PowerShell from a parent directory. If you already have the dedicated checkout, skip the clone. A downloaded project ZIP also works after extraction. Double-click **Start Beach.cmd** in its folder.

```powershell
git clone --branch unreal https://github.com/jfxmedia/anua-cove.git AnuaCove-UE
Set-Location .\AnuaCove-UE\Unreal
.\Beach.cmd start
```

The launcher checks the engine version, uses Epic's bundled Python and starts UnrealEditor.exe with D3D12, `-Unattended` and `-RenderOffScreen`. This keeps GPU rendering available without a visible editor. It runs under the signed-in Windows user, with no boot service or permanent power setting change. The first shader compilation may be slow. The launcher waits up to 30 minutes and leaves a still-running process intact on timeout.

| Command from this folder | Purpose |
| --- | --- |
| `.\Beach.cmd start` | Start one offscreen editor, build or load the beach, capture one image and check MCP |
| `.\Beach.cmd status` | Recheck the active editor, registered toolset and most recent capture paths |
| `.\Beach.cmd stop` | Ask this checkout's idle offscreen editor to quit cleanly and refuse unsaved work |
| `.\Beach.cmd view` | Open the beach in a visible editor for desktop inspection after the offscreen instance exits |

Use one instance at a time. Close the visible editor normally. Keep the offscreen editor warm during a series of edits and stop it between sessions to save GPU power.

## Pick the smallest useful visual check

Say something like “Soften the foam as it retreats. Compare it with the previous wave from the same position.” Codex should inspect the images, explain what changed and show a representative frame. These are GPU scene captures with a fixed shader clock. They avoid a full cinematic render.

| Request | Frames | Use |
| --- | --- | --- |
| `quick` | 1 at 960 × 540 | Default after a build. Check composition, light and materials. |
| `waves` | 12 at 768 × 432, 0.4 s apart | Sample one incoming wave, break and retreat. Start here for water edits. |
| `motion` | 48 at 768 × 432, 0.1 s apart | Check speed and continuity when coarse samples leave doubts. |
| `detail` | 3 at 1920 × 1080 | Examine the beach, swash and overhead views for close defects. |

PNG files live under `Saved/Reviews/<run>/`. Both wave sequences include a local `playback.html` with play, pause and scrub controls. Keep the page and PNGs together. Replaying the sequence costs no new renders. The jump at the end returns to the first sample. The water includes several wave periods and the sequence does not seamlessly loop. Fixed times help compare edits, but lighting history can vary and these samples do not measure live frame rate. Ask the G16 chat to show a frame on your phone. The launcher never publishes a gallery.

## What runs on the laptop

- Epic's experimental UE 5.9 **Model Context Protocol**, Toolset Registry, Editor Toolset and Python plugins provide local tools. The project uses Streamable HTTP at `http://127.0.0.1:18759/mcp`. The address is private to the PC. MCP has no authentication and editor tools can execute code. Leave loopback binding and origin checks intact. Never forward this port, permit network listeners or point the phone at it. Only use trusted local apps and projects.
- The launcher preserves existing project configuration. If needed, add this table to the project's existing `.codex/config.toml` without duplicating another configuration for the same server.

```toml
[mcp_servers.anua]
url = "http://127.0.0.1:18759/mcp"
startup_timeout_sec = 40
tool_timeout_sec = 300
```

- Geometry Script creates the sand, the water surface and the two palms. Near-shore geometry has finer spacing than the distant ocean. Meshes can be reused when editing shaders. Generated assets live under `Content/AnuaBuild/` and stay local. Save hand-authored variations outside that generated folder.
- The ocean uses Epic's included **Single Layer Water** shading model, Lumen and a project-specific wave model. `Shaders/Shore.hlsl` sets the moving surface and drives wet sand. `Water.hlsl` adds surface ripples, absorption, scattering, refracted-light variation and patches of foam near breaking crests. This approximates swash and wetting without running a fluid solver. No marketplace purchases, additional water package or third-party MCP bridge are required.
- `SourceArt/sand.jpg` and `SourceArt/bark.jpg` come from the repository's CC0 swatches, [Coast Sand 01 by Rob Tuytel](https://polyhaven.com/a/coast_sand_01) and [Palm Tree Bark by Dimitrios Savva and Rico Cilliers](https://polyhaven.com/a/palm_tree_bark). Regenerate from a full checkout with `node Unreal/SourceArt/export.mjs` after installing the browser project's dependencies. Routine Unreal work uses the included JPGs.

## Diagnose the first run

- If Epic is installed elsewhere, set the current PowerShell session's `$env:UE_5_9_ROOT` to the directory containing `Engine`, then run the launcher again. It checks `Engine/Build/Build.version`. Confirm the bundled editor plugins are installed for that engine build.
- Watch `Saved/BeachStatus.json` for the job phase and `Saved/Logs/AnuaCove.log` for `LogD3D12RHI`, `LogModelContextProtocol`, `LogPython` or shader errors. Verify the **selected** adapter. On a hybrid laptop choose High performance for UnrealEditor.exe in Windows graphics settings if the integrated GPU is selected, then restart.
- If the port is in use, check status first. Keep other editors intact. If discovery fails, check project trust, restart the Codex connection and use `ModelContextProtocol.RefreshTools` in the Unreal console when appropriate. Check engine version, project and process identity before issuing any write calls. Experimental schemas can change across engine builds.
- A failed build can leave an incomplete local asset directory. Review the logged error first. Preserve any hand edits, repair the source and retry. The generator refuses to overwrite a partial directory. Never delete an entire Content or Saved tree to clear an error.
- If a frame is empty, dark or still compiling, inspect the log, exposure and active renderer. Use a fresh `quick` capture after the editor settles. `-NullRHI` disables the graphics path needed by material compilation and visual review.

## Documentation used

- [OpenAI remote connections](https://developers.openai.com/codex/remote-connections/) and [project MCP configuration](https://developers.openai.com/codex/extend/mcp/)
- [Epic UE 5.9 release notes](https://dev.epicgames.com/documentation/en-us/unreal-engine/unreal-engine-5-9-release-notes), [Unreal MCP](https://dev.epicgames.com/documentation/en-us/unreal-engine/unreal-mcp-in-unreal-editor) and [Python toolsets for AI agents](https://dev.epicgames.com/documentation/en-us/unreal-engine/using-python-with-ai-agents-in-unreal-engine)
- [Command-line arguments](https://dev.epicgames.com/documentation/en-us/unreal-engine/unreal-engine-command-line-arguments-reference), [material compilation](https://dev.epicgames.com/documentation/en-us/unreal-engine/python-api/class/MaterialEditingLibrary?application_version=5.9) and [render target exports](https://dev.epicgames.com/documentation/en-us/unreal-engine/python-api/class/RenderingLibrary?application_version=5.9)
- [Epic Water System](https://dev.epicgames.com/documentation/en-us/unreal-engine/water-system-in-unreal-engine) and [Single Layer Water](https://dev.epicgames.com/documentation/en-us/unreal-engine/single-layer-water-shading-model-in-unreal-engine)

## Offline developer checks

From this directory run `python -m unittest discover -s Tests` for the geometry, launcher and preview tests. With [Microsoft DXC](https://github.com/microsoft/DirectXShaderCompiler/releases), run `python Tests/compile_shaders.py path-to-dxc` to compile the five shader bodies. With GNU C++20, `python Tests/check_runup.py` samples 101 shore sections over 4.8 seconds against the sand height function. It flags gaps and jumps in the moving waterline. It uses the scalar wave formula on the CPU, so mesh interpolation, foam shading and motion still need a visual review inside Unreal.
