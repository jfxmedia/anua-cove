# Working on Anua Cove

This is a public repository for the browser game and its build inputs. Keep the earlier Tidal Cove project separate. Prioritize a believable eye-level view in motion on Chrome for Galaxy S26 Ultra and ASUS G16. Target 30 and 60 FPS respectively, and report actual device evidence separately from software rendering.

## Before editing

1. Read the request, this file, [the system map](docs/ARCHITECTURE.md) and the relevant section of [the workflow](CONTRIBUTING.md). Historical experiments in docs/ show older settings. Current source and tests define the shipped behaviour.
2. Inspect `git status --short --branch`, remotes, open PRs and overlapping tasks. Preserve all existing changes. Work on one feature branch in an isolated checkout. Never switch a directory another session is using. A fresh Codex task already on a dedicated branch can keep it. From a shared clone run `npm run session -- short-task` and move into the printed directory. Never commit features on main.
3. Keep the change scoped. Declare shared files in the task or draft PR. Coordinate changes to src/renderer.js, src/main.js, src/geometry.js, shader uniforms, generated maps and the lockfile. Avoid shared scratch paths, broad formatting and changes to unrelated evidence.
4. Match Node in .nvmrc. Use `npm ci` once in the isolated checkout. Run Vite on a free port, for example `npm run dev -- --port 5175`. Never stop another session's server.

## Non-negotiable project constraints

- Keep the standalone local WebGL 2 experience, a single high-quality configuration, first-person western beach start, V camera switch and simultaneous touch controls. Experimental GI stays off. Preserve full-resolution assets and moving shadows unless the task changes those decisions.
- Share world coordinates, height, water level and simulation time across gameplay, contact, foam and render paths. Keep JS and Wasm in parity. Regenerate derived inputs with their documented tools. Never hand-merge generated blobs.
- Observe the 16 fragment texture unit minimum. Exercise the actual scene when changing shaders. Test multiple angles, movement and the first turn. Avoid synchronous GPU readback in play.
- Only ship licensed assets. Record attribution and generation steps. Never commit secrets, browser state, personal telemetry or walk invitations. Keep tests and ordinary play local by default.

## Before handoff

- Run `npm run check`. For rendering changes also run `npm run check:webgl` with Chromium, plus targeted motion tests. Compare the same pose, time, renderer and internal resolution. Document what ran, what failed and which physical devices still need testing.
- Keep diagnostics in captures/ or a task-specific temporary directory. Some older tools write into docs/ by default. Inspect the diff and stage only intended paths.
- Push only the task branch when authorized. Use a draft PR for coordination and update it after integrating current main. Never force push, reset shared history, discard another session's edits or silently resolve a conflict by picking a whole side.
- One integrator merges and releases. Feature sessions leave Cloudflare untouched. An authorized release uses the reviewed commit on main and the existing anua-cove Worker only. Preserve the WALKS binding, invite-only write path and single public URL. Never add preview deployments, upload reports, enable paid services or share additional private files without the owner's approval.
