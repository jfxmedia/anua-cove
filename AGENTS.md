# Working on Anua Cove

This is a public repository for the browser game and its build inputs. Keep the earlier Tidal Cove project separate. Prioritize a believable eye-level view in motion on Chrome for Galaxy S26 Ultra and ASUS G16. Target 30 and 60 FPS respectively, and report actual device evidence separately from software rendering.

## Design priorities

- Build on the existing island and preserve the western cove composition. Water realism is the main visual priority. Start environmental changes with a specific observation from accessible footage, field references or research. Say when a source was unavailable. Test the result in the existing world and keep review media brief unless requested.
- Prefer the built WebGPU island at `/gpu/` for development and visual review. Keep WebGL 2 working and compare against `/water/` at matching settings. The WebGL root and Windows launcher retain their own entry points.
- Let local conditions drive the effect wherever they occur. Keep calm water transparent, let breakers and collisions entrain bubbles, and let foam drift, break up and drain. Check for hard white lines, dark underlines and permanent rock outlines from the beach and above the eastern pools.
- For foliage, compare sheltered understory with exposed palms. Check canopy continuity from high rocks, quiet intervals in the wind and contact close to the body. Avoid uniform sway, glowing leaves and distant gaps.

## Every request and resume

1. Open the repository root and reread `AGENTS.md` on every request, including follow-ups and resumed sessions. Read the applicable nested instructions, [system map](docs/ARCHITECTURE.md) and relevant [workflow](CONTRIBUTING.md). Historical experiments in docs/ show older settings. Check the deployed version before describing what players see.
2. Verify `git remote get-url origin` points to `jfxmedia/anua-cove`. Inspect `git status --short --branch`, `git branch -vv`, `git worktree list`, open PRs and overlapping tasks. Fetch with `git fetch --no-tags origin`. Read `git show origin/main:AGENTS.md` too if it differs from this checkout. Check again after syncing.
3. For each new change start a **fresh branch from the latest origin/main**. In an isolated [Codex Cloud task](CONTRIBUTING.md#codex-cloud), use its existing clean checkout and a unique branch name. The saved environment can predate recent merges. Use `npm run session -- short-task` only for parallel sessions in a shared clone. Resume a branch only for the same unfinished task. Start fresh after a merge. Never switch, stash, reset, clean or edit another session's checkout. Never commit features on main.
4. **Pull before work, every push and every merge.** Fetch and inspect changes first. On your clean published branch verify the upstream matches your branch on origin, then run `git pull --ff-only`. Skip that upstream pull only before first publication. On your own feature branch always run `git pull --no-rebase origin main` to integrate current main, including before the first push. Preserve dirty work, investigate divergence and resolve overlaps deliberately. Never pull another session's feature into yours without coordination.
5. Declare shared files in the task or draft PR. Coordinate changes to src/renderer.js, src/main.js, src/geometry.js, src/visibility.js, src/water.js, shader uniforms, generated maps and the lockfile. Avoid shared scratch paths, broad formatting and changes to unrelated evidence.
6. Match Node in .nvmrc. Reuse prepared dependencies when the runtime and lockfile match. Otherwise run `npm ci`. Use Vite for root game edits. For comparisons build and serve `dist/` with `npm run build` and `npm start`. Verify the route and renderer in **M** before collecting evidence. Never stop another session's server.

## Picking up a change

- Read the task or PR handoff, inspect the diff against main and reproduce the last observation before changing behavior. Compare the PR head and merge state with Git. Old feature branches survive squash merges. Check release tags and the live site separately. Flag any missing evidence.
- For shore work, follow the [surf](docs/ISLAND-SURF.md), [swash](docs/SWASH-INTERACTIONS.md#rendered-water) and [pool](docs/TIDE-POOL.md) guides. Check a quiet face, a strong break and the retreat in motion. Use `?start=rollers`, `?start=east` and `?start=runoff` for sand, pools and rock drainage. Keep optical foam cues separate from forces on the player.
- For camera or input work, check **P** freezes the world and audio while the camera flies, then restores the player's view and clock on resume. Preserve Escape, **V**, **I** for metrics, the small paused indicator and touch flight controls. Keep movement on the bottom-left stick with simultaneous look. Keep the play area clear of comparison bars and pause overlays.
- For shared shaders compare matching starts on `/water/` and `/gpu/` and run `npm run check:webgpu` alongside WebGL checks. Include `npm run check:pc` for launcher, adapter or fallback changes. Preserve the [shared simulation](docs/WEBGPU.md).

## Non-negotiable project constraints

- Keep the standalone local WebGL 2 experience, first-person western beach start, V camera switch and simultaneous touch controls. Experimental GI defaults off on every load. Keep the temporary bulb and G comparison opt-in. Preserve full-resolution assets and moving shadows in the high-quality reference configuration.
- Share world coordinates, height, water level and simulation time across gameplay, contact, foam and render paths. Keep JS and Wasm in parity. Regenerate derived inputs with their documented tools. Never hand-merge generated blobs.
- Observe the 16 fragment texture unit minimum. Exercise the actual scene when changing shaders. Test multiple angles, movement and the first turn. Avoid synchronous GPU readback in play.
- For character motion read the [animation guide](docs/ANIMATION.md). Use the cloud Blender tools with a private take or a new project from the current clips. Keep the master, preview renders and Codex profile out of public assets.
- Only ship licensed assets. Record attribution and generation steps. Never commit secrets, browser state, personal telemetry or walk invitations. Keep tests and ordinary play local by default.

## PC and Android

Use one codebase, one browser build and one shared simulation. A player loading the same save on either device must find the same trees, paths, collisions and water levels. Record render scale, [effect resolution and reflection timing](docs/performance/MOBILE.md) for comparisons. Handhelds default to Balanced and Adaptive, desktops to Full and Standard. Verify saved overrides. Use the following plan for future work.

1. **Separate world generation from rendering first.** Give interactive objects stable IDs. Keep placement randomness, physics and simulation time independent of graphics settings. Avoid switching `compact` by device in `src/renderer.js` while it changes vegetation placement, rock sampling and water simulation. Replay the same inputs from the same seed across profiles and compare world state at equal simulation times.
2. **Scale rendering to the hardware.** Choose the Automatic preset using graphics capabilities and sustained frame times. Offer Performance, Balanced, High, Ultra and Custom in the gear menu. Save manual choices per browser profile, separately from world saves. Honor explicit overrides including `anua.renderScale`. Keep the interface at display resolution and the GI comparison opt-in.
3. **Load only the detail needed.** Evaluate compressed textures (KTX2), mesh levels of detail and cheaper distant foliage. Scale shadow and reflection cost, atmospheric effects and cosmetic particles while keeping nearby interactions and visible obstacles consistent.
4. **Persist changes to the island.** Record changes such as felled trees, trampled plants and flooding against stable object IDs or terrain cells. Update affected collisions, shadows and local lighting together. Keep baked lighting for stable scenery and correct it locally where the world changes. Test loading the same changes across profiles.

**Measure on both devices as you go.** Repeat the same **B** walk cold and after ten minutes. Also walk into and out of the shallows repeatedly to catch frame spikes. Target 60 FPS on ASUS G16 (16.7 ms per frame) and 30 FPS on Galaxy S26 Ultra (33.3 ms). Record adapter, profile, actual render size, mean and P95 frame times and stalls per the [measurement guide](docs/ARCHITECTURE.md#evidence-and-release). Confirm [current bottlenecks](docs/performance/WORKLOAD.md) before changing rendering quality or architecture. Preserve the high-quality reference.

## Before handoff

- Run `npm run check`. For rendering changes also run `npm run check:webgl` with Chromium, plus targeted motion tests. Compare the same pose, time, renderer and internal resolution. Document what ran, what failed and which physical devices still need testing.
- Keep diagnostics in captures/ or a task-specific temporary directory. Some older tools write into docs/ by default. Inspect the diff and stage only intended paths.
- **Every session may merge its own completed work as it goes.** The owner authorizes routine PR merges without a designated integrator or another permission request. Review the diff, commit only your changes and use the pull sequence above. Resolve conflicts, test the integrated branch and push at each completed checkpoint and before handoff. Publish with `git push --set-upstream origin HEAD` once, then `git push origin HEAD`. Verify the remote SHA matches HEAD and report the branch, commit, checks and any unsynced changes. No empty commits, direct pushes to main, force pushes or blanket conflict resolutions.
- Use a draft PR to coordinate overlapping work. If another session has unpublished edits, leave its worktree intact and flag the overlap. Before pausing unfinished work, leave a [handoff](CONTRIBUTING.md#handoff) with the last verified result, remaining issue and next reproducible step.
- Immediately before a squash merge, repeat the pulls and check both remote tips. If either changed, integrate, review, retest and push again. Require GitHub checks to pass on the exact PR head, then merge and verify the result on `origin/main`. A merge does not itself deploy the game.

## Routine releases

- **The owner gives every Anua session standing approval to publish routine game updates.** After merging a player-facing change, deploy the reviewed, tested main build to the existing `anua-cove` Worker without asking for release approval. Honor explicit instructions to hold, stay on a branch or merge only. Skip a release for documentation or tests alone and for changes already live.
- Coordinate one release at a time. Fetch and pull current main in a clean release checkout. Immediately before publishing, verify that main, the active Worker version, deployment ID and deployment count still match the checked build and its starting deployment. If anything changed, sync, check whether the update is already live and repeat the release checks if still needed.
- Preserve the existing public URL, access policy, WALKS binding and invite-only write path. Separate permission is still required for new sites, preview deployments, changes to access or data sharing, paid services, or publishing reports or private files.
- Include the Windows launcher at `/pc/` in **every** release alongside `/`, `/gpu/`, `/water/` and `/inlet/`. Use `npm run release:check` on the merged commit and check the label against the Cloudflare deployment count. Advance by 0.001 once per live publish across all five pages. Never publish a `dev` build. Run `npm run check:pc`, `npm run check:webgl` and `npm run check:webgpu` before release.
- Follow the [hosting guide](docs/HOSTING.md). Verify the merged build, the active Worker version and the public HTML and game bundles against that build. Record the release number, live commit and Worker version separately from feature branch status.
