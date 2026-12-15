# Working on Anua Cove

This is a public repository for the browser game and its build inputs. Keep the earlier Tidal Cove project separate. Prioritize a believable eye-level view in motion on Chrome for Galaxy S26 Ultra and ASUS G16. Target 30 and 60 FPS respectively, and report actual device evidence separately from software rendering.

## Every request and resume

1. Open the repository root and reread `AGENTS.md` on every request, including follow-ups and resumed sessions. Read the applicable nested instructions, [system map](docs/ARCHITECTURE.md) and relevant [workflow](CONTRIBUTING.md). Historical experiments in docs/ show older settings. Check the deployed version before describing what players see.
2. Verify `git remote get-url origin` points to `jfxmedia/anua-cove`. Inspect `git status --short --branch`, `git branch -vv`, `git worktree list`, open PRs and overlapping tasks. Fetch with `git fetch --no-tags origin`. Read `git show origin/main:AGENTS.md` too if it differs from this checkout. Check again after syncing.
3. Each cloud session owns a unique feature branch and an isolated checkout. Reuse only your own unmerged branch. From a shared clone use `npm run session -- short-task` and move into the printed directory. Never switch, stash, reset, clean or edit another session's checkout. Never commit features on main.
4. For each work cycle, pull your clean feature branch with `git pull --ff-only` after verifying its upstream is the same branch on origin. A new branch starts at the fetched `origin/main` and gets its upstream on first push. Integrate newer `origin/main` into your own branch before editing and again before handoff. Inspect overlaps first. Preserve dirty work, investigate divergence and resolve conflicts deliberately. Never pull another session's feature into yours without coordination.
5. Declare shared files in the task or draft PR. Coordinate changes to src/renderer.js, src/main.js, src/geometry.js, src/visibility.js, src/water.js, shader uniforms, generated maps and the lockfile. Avoid shared scratch paths, broad formatting and changes to unrelated evidence.
6. Match Node in .nvmrc. Use `npm ci` once in the isolated checkout. Run Vite on a free port, for example `npm run dev -- --port 5175`. Never stop another session's server.

## Non-negotiable project constraints

- Keep the standalone local WebGL 2 experience, a single high-quality configuration, first-person western beach start, V camera switch and simultaneous touch controls. Experimental GI defaults off on every load. Keep the temporary bulb and G comparison opt-in. Preserve full-resolution assets and moving shadows unless the task changes those decisions.
- Share world coordinates, height, water level and simulation time across gameplay, contact, foam and render paths. Keep JS and Wasm in parity. Regenerate derived inputs with their documented tools. Never hand-merge generated blobs.
- Observe the 16 fragment texture unit minimum. Exercise the actual scene when changing shaders. Test multiple angles, movement and the first turn. Avoid synchronous GPU readback in play.
- For character motion read the [animation guide](docs/ANIMATION.md). Use the cloud Blender tools with a private take or a new project from the current clips. Keep the master, preview renders and Codex profile out of public assets.
- Only ship licensed assets. Record attribution and generation steps. Never commit secrets, browser state, personal telemetry or walk invitations. Keep tests and ordinary play local by default.

## Before handoff

- Run `npm run check`. For rendering changes also run `npm run check:webgl` with Chromium, plus targeted motion tests. Compare the same pose, time, renderer and internal resolution. Document what ran, what failed and which physical devices still need testing.
- Keep diagnostics in captures/ or a task-specific temporary directory. Some older tools write into docs/ by default. Inspect the diff and stage only intended paths.
- The owner requests a pull and push on every work cycle. Fetch again, pull your published branch with `--ff-only`, integrate current main and retest any new changes. Commit only your work and push only your task branch at each completed checkpoint and before handoff. Use `git push --set-upstream origin HEAD` on first push. Verify the remote SHA matches HEAD and report the branch, commit, checks and any unsynced changes. No empty commits. Never force push or silently pick a whole side of a conflict.
- Use a draft PR to coordinate overlapping work. If another session has unpublished edits, leave its worktree intact and flag the overlap. A branch push or passing GitHub check does not deploy the game.
- One integrator merges and releases. Feature sessions leave Cloudflare untouched. An authorized release uses the reviewed commit on main and the existing anua-cove Worker only. Preserve the WALKS binding, invite-only write path and single public URL. Never add preview deployments, upload reports, enable paid services or share additional private files without the owner's approval.
- Follow the [hosting guide](docs/HOSTING.md). Verify the merged build, the active Worker version and the public HTML and game bundle against that build. Record the live commit and Worker version separately from feature branch status.
