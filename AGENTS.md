# Working on Anua Cove

This is a public repository for the browser game and its build inputs. Keep the earlier Tidal Cove project separate. Prioritize a believable eye-level view in motion on Chrome for Galaxy S26 Ultra and ASUS G16. Target 30 and 60 FPS respectively, and report actual device evidence separately from software rendering.

## Required at the end of every task

**Always push live at the end of every Anua Cove task.** The owner gives standing authorization to deploy the merged game and Worker to the existing production site. Apply this rule in every session without waiting for a separate “go live” request. Only an explicit owner instruction to hold a release overrides it.

Finish development checks and review, merge, then follow the [release procedure](#routine-releases) before handoff. If the task changes nothing shipped or the same work is already live, skip the duplicate deployment and version bump. If publication is blocked, report the blocker and the last confirmed live version. A merge alone does not complete a task that changes production.

For a direct “go live” request, publish merged work immediately. The owner tests the live game. The development, review, evidence and video requirements below do not apply to the deployment step.

## Minimize credit usage without losing quality

- Apply this on every task. For questions, use current evidence when it answers the question. For changes, inspect the relevant code, diff and measurements. Keep logs local, summarize the findings briefly and research only when it can change a decision. Use a short handoff when starting a fresh session.
- During iteration, run focused checks for the behavior at risk. Include the real failing path, especially returning players and saved settings. Reserve the full suite for integration. Reuse passing results for identical inputs, build and settings. Repeat affected checks after a change, failure or inconclusive result. Keep required CI, privacy and device checks during development.
- Default to one representative view and one short normal-speed clip. Reuse a verified clip when the scene is unchanged. Add views or longer captures only for a specific risk or request. Keep the matched reference private.
- Save work by removing repetition. Preserve the visual target, water physics, controls and PC and Android support. Batch related changes into one release at task completion.

## Design priorities

- Do not make HTML analysis pages or extra review artifacts unless explicitly requested. Summarize findings briefly in chat. Conserve usage by reusing valid results and running only the checks and short visual comparisons needed for the change.
- Build on the existing island and preserve the western cove composition. Water realism is the main visual priority. Start environmental changes with a specific observation from accessible footage, field references or research. Say when a source was unavailable. Test the result in the existing world and keep review media brief unless requested.
- Use the [Day at the Beach close-up at 2:06–2:15](https://youtu.be/8AB-Yu6yB_w?t=126) as the [shore water dynamics standard](docs/SHORE-WATER-REFERENCE.md) on every beach. Prioritize the rounded leading lip, individual bubble walls, clear openings and the split between retreating webs and bubbles left on sand. Follow the old foam until the next front overtakes it. Keep David Pickup’s real beach footage for small-wave timing.
- Watch the meeting of the next run-up and the previous backwash even on calm sand. Look for a short secondary ridge, localized froth and a moving, perforated film that leaves clear water between strands.
- Maintain WebGPU only. All island entries (`/`, `/pc/`, `/gpu/` and `/water/`) default to the western cove in first person at noon on every load. Use `?start=spring` for the spring. All four load the same island code and shaders. Skip duplicate renderer comparisons and use only the relevant checks.
- Let local conditions drive the effect wherever they occur. Keep calm water transparent, let breakers and collisions entrain bubbles, and let foam drift, break up and drain. Check for hard white lines, dark underlines and permanent rock outlines from the beach and above the eastern pools.
- For foliage, compare sheltered understory with exposed palms. Check canopy continuity from high rocks, quiet intervals in the wind and contact close to the body. Avoid uniform sway, glowing leaves and distant gaps.

## Every request and resume

1. Open the repository root and reread `AGENTS.md` on every request, including follow-ups and resumed sessions. Read the applicable nested instructions, [system map](docs/ARCHITECTURE.md) and relevant [workflow](CONTRIBUTING.md). Historical experiments in docs/ show older settings. Check the deployed version before describing what players see.
2. Verify `git remote get-url origin` points to `jfxmedia/anua-cove`. Inspect `git status --short --branch`, `git branch -vv`, `git worktree list`, open PRs and overlapping tasks. Fetch with `git fetch --no-tags origin`. Read `git show origin/main:AGENTS.md` too if it differs from this checkout. Check again after syncing.
3. For each new change start a **fresh branch from the latest origin/main**. In an isolated [Codex Cloud task](CONTRIBUTING.md#codex-cloud), use its existing clean checkout and a unique branch name. The saved environment can predate recent merges. Use `npm run session -- short-task` only for parallel sessions in a shared clone. Resume a branch only for the same unfinished task. Start fresh after a merge. Never switch, stash, reset, clean or edit another session's checkout. Never commit features on main.
4. **Every session must pull and merge the latest main before every push, including the first.** Reuse existing results for unchanged code when syncing. Follow the [sync sequence](CONTRIBUTING.md#checks-and-review) before work, immediately before pushing and again before merging a PR. Fetch and inspect changes. On a published branch, verify its matching upstream and run `git pull --ff-only` first. On your clean feature branch run `git pull --no-rebase origin main`. Resolve conflicts, review the combined diff and rerun affected checks. If main advances, repeat before pushing. Preserve dirty work and never merge another session's feature branch without coordination.
5. Declare shared files in the task or draft PR. Coordinate changes to src/renderer.js, src/main.js, src/geometry.js, src/visibility.js, src/water.js, shader uniforms, generated maps and the lockfile. Avoid shared scratch paths, broad formatting and changes to unrelated evidence.
6. Match Node in .nvmrc. Reuse prepared dependencies when the runtime and lockfile match. Otherwise run `npm ci`. Use Vite for root game edits. For comparisons build and serve `dist/` with `npm run build` and `npm start`. Verify the route and renderer in **M** before collecting evidence. Never stop another session's server.

Enable the pre-push check in each clone with `npm run guard`. Preserve any existing hook manager and chain the project check there. The outgoing commit must contain the current remote main commit. Never bypass a failed check. This rule also applies to sessions using tools that skip local Git hooks.

## Picking up a change

- Read the task or PR handoff, inspect the diff against main and reproduce the last observation before changing behavior. Compare the PR head and merge state with Git. Old feature branches survive squash merges. Check release tags and the live site separately. Flag any missing evidence.
- For shore work, follow the [surf](docs/ISLAND-SURF.md), [swash](docs/SWASH-INTERACTIONS.md#rendered-water) and [pool](docs/TIDE-POOL.md) guides. Check a quiet face, a strong break and the retreat in motion. Use `?start=rollers`, `?start=east` and `?start=runoff` for sand, pools and rock drainage. Keep optical foam cues separate from forces on the player.
- For camera or input work, check **P** freezes the world and audio while the camera flies, then restores the player's view and clock on resume. Preserve Escape, **V**, **I** for metrics, the small paused indicator and touch flight controls. Keep movement on the bottom-left stick with simultaneous look. Keep the play area clear of comparison bars and pause overlays.
- For shared shaders use `npm run check:webgpu` for `/gpu/` or `TOUCH=1 npm run check:webgpu` for the beach and touch controls. Include `npm run check:pc` for launcher or adapter changes. Preserve the [shared simulation](docs/WEBGPU.md).

## Non-negotiable project constraints

- Keep the standalone local WebGPU game, first-person western beach start, V camera switch and simultaneous touch controls. Experimental GI defaults off on every load. Keep the temporary bulb and G comparison opt-in. Preserve full-resolution assets and moving shadows in the high-quality reference configuration.
- Share world coordinates, height, water level and simulation time across gameplay, contact, foam and render paths. Keep JS and Wasm in parity. Regenerate derived inputs with their documented tools. Never hand-merge generated blobs.
- Use the [texture capacity reported by each renderer](docs/WEBGPU.md#texture-capacity). Higher-capacity materials may exceed 16 textures. Preserve a full-resolution fallback for 16-unit devices and check WebGPU sampler counts separately. Exercise both layouts in the actual scene when possible. Test multiple angles, movement and the first turn. Avoid synchronous GPU readback in play.
- For character motion read the [animation guide](docs/ANIMATION.md). Use the cloud Blender tools with a private take or a new project from the current clips. Keep the master, preview renders and Codex profile out of public assets.
- Only ship licensed assets. Record attribution and generation steps. Never commit secrets, browser state, personal telemetry or walk invitations. Keep tests and ordinary play local by default.

## PC and Android

Use one codebase, one browser build and one shared simulation. A player loading the same save on either device must find the same trees, paths, collisions and water levels. Record render scale, [effect resolution and reflection timing](docs/performance/MOBILE.md) for comparisons. Handhelds default to Balanced and Adaptive, desktops to Full and Standard. Verify saved overrides. Use the following plan for future work.

1. **Separate world generation from rendering first.** Give interactive objects stable IDs. Keep placement randomness, physics and simulation time independent of graphics settings. Avoid switching `compact` by device in `src/renderer.js` while it changes vegetation placement, rock sampling and water simulation. Replay the same inputs from the same seed across profiles and compare world state at equal simulation times.
2. **Scale rendering to the hardware.** Choose the Automatic preset using graphics capabilities and sustained frame times. Offer Performance, Balanced, High, Ultra and Custom in the gear menu. Save manual choices per browser profile, separately from world saves. Honor explicit overrides including `anua.renderScale`. Keep the interface at display resolution and the GI comparison opt-in.
3. **Load only the detail needed.** Evaluate compressed textures (KTX2), mesh levels of detail and cheaper distant foliage. Scale shadow and reflection cost, atmospheric effects and cosmetic particles while keeping nearby interactions and visible obstacles consistent.
4. **Persist changes to the island.** Record changes such as felled trees, trampled plants and flooding against stable object IDs or terrain cells. Update affected collisions, shadows and local lighting together. Keep baked lighting for stable scenery and correct it locally where the world changes. Test loading the same changes across profiles.

**Measure on both devices as you go.** Follow the [Android and Windows performance workflow](docs/performance/PLATFORMS.md) for comparisons and architecture decisions. Repeat the same **B** walk cold and after ten minutes. Also walk into and out of the shallows repeatedly to catch frame spikes. Target 60 FPS on ASUS G16 (16.7 ms per frame) and 30 FPS on Galaxy S26 Ultra (33.3 ms). Record adapter, profile, actual render size, mean and P95 frame times and stalls per the [measurement guide](docs/ARCHITECTURE.md#evidence-and-release). Confirm [current bottlenecks](docs/performance/WORKLOAD.md) before changing rendering quality or architecture. Preserve the high-quality reference.

## Before handoff

- Run `npm run check` during integration. Reuse passing results for unchanged inputs through push and merge. For rendering changes use the relevant WebGPU browser check and targeted motion tests. Compare the same pose, time, renderer and internal resolution. Document what ran, what failed and which physical devices still need testing.
- **End development and review tasks with a video.** Include a playable [local clip](CONTRIBUTING.md#local-clips) of the relevant area in the final reply, including for audits, questions and documentation work. For visual changes, capture the latest result and match the before and after camera, lighting and timing. When the scene is unchanged, reuse a verified current clip. Keep review media out of the public repository, PR and site.
- Keep diagnostics in captures/ or a task-specific temporary directory. Some older tools write into docs/ by default. Inspect the diff and stage only intended paths.
- **Every session may merge its own completed work as it goes.** The owner authorizes routine PR merges without a designated integrator or another permission request. Review the diff, commit only your changes and use the pull sequence above. Resolve conflicts, test the integrated branch and push at each completed checkpoint and before handoff. Publish with `git push --set-upstream origin HEAD` once, then `git push origin HEAD`. Verify the remote SHA matches HEAD and report the branch, commit, checks and any unsynced changes. No empty commits, direct pushes to main, force pushes or blanket conflict resolutions.
- Use a draft PR to coordinate overlapping work. If another session has unpublished edits, leave its worktree intact and flag the overlap. Before pausing unfinished work, leave a [handoff](CONTRIBUTING.md#handoff) with the last verified result, remaining issue and next reproducible step.
- Immediately before a squash merge, repeat the pulls and check both remote tips. If either changed, integrate, review, retest and push again. Require GitHub checks to pass on the exact PR head, then merge and verify the result on `origin/main`. After the final merge, complete the [required release](#routine-releases) before handoff.

## Routine releases

- Deploy at task completion using the [direct Cloudflare procedure](docs/HOSTING.md#updating-the-cove). Finish tests during development and PR review. Never start or repeat tests, browser checks, benchmarks, captures, public file comparisons or CI for a deployment.
- Use current merged main and the existing `anua-cove` Worker. Skip duplicate publishes and changes that leave the shipped game and Worker unchanged. Preserve the live source, public URL, access policy, disabled previews, `WALKS` and invite-only writes. Separate permission is still required for new sites, preview deployments, changes to access or data sharing, paid services, or publishing reports or private files.
- Reuse the matching numbered output or run `npm run release:build -- <current-deployment-count>` once. Ship all five pages together, including `/pc/`. Advance the label by 0.001 once per production deployment. Never publish a `dev` build.
- Switch traffic once through the Cloudflare API. As soon as Cloudflare confirms the version is active, give the owner the live link and version. Record the commit and Worker version in the release tag. No follow-up test phase.
