# Working in parallel

Use the public [jfxmedia/anua-cove](https://github.com/jfxmedia/anua-cove) repository with one task per session. Each session can merge its own reviewed PR after syncing and testing. [Push live at the end of every task](AGENTS.md#routine-releases) under the owner’s standing authorization. A branch isolates history. A separate checkout isolates the files that a running session edits.

This is a public project. Keep all credentials, account information and device reports outside the repository. Public visibility does not grant a license to redistribute original code or art. Third-party items retain the [listed licenses](public/credits.txt).

## First five minutes

Read [AGENTS.md](AGENTS.md) at the start of every request and resume. Follow its pull and push steps each time you work on a change. If an older checkout has different instructions, fetch origin and read `git show origin/main:AGENTS.md` before continuing.

When planning or reviewing any island system, follow the [living island direction](AGENTS.md#living-island-standing-direction-for-every-session). Describe the local cause, the response it can produce and one condition that should change or suppress it. Look for interactions you did not explicitly stage. Include current sources and relevant open-source alternatives, what you adopted or rejected, and how you checked realism and cost. Keep this in the existing task or PR rather than a separate report.

Open **jfxmedia/anua-cove** in a new Codex task for each feature. Each task needs access to the repository, its own checkout and the Node version in `.nvmrc`. Start a fresh branch from current main for every new task. Only resume your own unmerged branch on that same task. In a fresh clone on main, fetch origin and use `git switch --no-track -c astra/issue-42-waves origin/main` to start from the current remote commit. Choose a unique name. Keep a clean main checkout for integration.

### Pi development

Use the dedicated CLI checkout and read its ignored `.private/README.md` for the configured execution worker and invocation. Coordinate and run lightweight checks on the Pi; send heavy builds, browser correctness tests, asset processing and other compute-heavy commands to the configured worker. Use cloud Codex for reasoning rather than switching to local inference. On each worker use a fresh isolated checkout and the native runtime matching `.nvmrc`, with bounded concurrency, memory, CPU and time limits. Keep the previous release checkout pinned. On a configured Pi clone, `git pi summary` shows the comparison baseline, `git pi profile` runs the working solver in both orders, `git pi check` integrates the game and `git pi clip` records the most recent build. Reserve these heavier local paths for deliberate Pi-specific checks, not concurrent routine work; use the configured worker or hosted CI otherwise. Keep servers on loopback and devices off the critical path. Log software rendering separately from solver costs and physical GPU results.

For a breakdown in any checkout, run the following with the same seed and impacts. The probes add overhead, so leave `SHORE_STAGES` unset for comparisons. The `sandMeanMs` values are milliseconds per measured tick including all substeps. The resolve stage includes packing and painting. The profiler excludes drawing and concurrent worker time.

```sh
SHORE_STAGES=1 SHORE_WORKER=3 SHORE_X=-5.83 SHORE_Z=2.27 HOUR=12 HZ=30 IMPACTS=1 STUDY_SECONDS=10 node tools/shore-profile.mjs
```

### Codex Cloud

Choose the saved **anua-cove** environment for a new task. Each task gets an isolated checkout at `/workspace/anua-cove`. Reuse it. A restored snapshot may contain an older commit, installed dependencies and old build outputs. Check the branch and files before starting a server.

1. For a new change, inspect the clean checkout and open PRs, fetch `origin` and create a uniquely named branch from `origin/main` as above. Follow the pull sequence below. If the request continues unfinished work, check the PR state, head SHA and local edits first. Resume that branch only when ownership is clear. A merged PR starts a new task from main.
2. Some cloud checkouts fetch only main. Check `git config --get-all remote.origin.fetch`. If it covers only main, verify your published branch with `git ls-remote --heads origin "refs/heads/$branch"` using its exact name in `branch`. Fetch it explicitly with `git fetch --no-tags origin "refs/heads/$branch:refs/remotes/origin/$branch"`. On that clean branch, use `git pull --ff-only origin "$branch"` for the upstream pull if Git cannot resolve the upstream. Still integrate main separately.
3. In each shell, use `export npm_config_cache=/workspace/.npm-cache`. Match `.nvmrc` and run `npm ci --no-fund --no-audit` if dependencies are absent or the Node version or dependency files changed. Use `npm run dev` for live editing at the root. Check the port is free or already serving this checkout.
4. To check all five pages, run `npm run check` and then `npm start`. Rebuild after edits to shaders or the material catalogue. Restart Vite to refresh the development shader library.

| Built path | Expected starting point |
| --- | --- |
| `/` | WebGPU, western beach at 08:30 in a regular tab |
| `/water/` | Western beach at 08:30, add `?start=spring` for the study |
| `/gpu/` | Western beach at 08:30, add `?start=spring` for the study |
| `/pc/` | Western beach at 08:30, high-performance WebGPU request |
| `/inlet/` | Separate WebGPU inlet study |

For the [eastern pools](docs/TIDE-POOL.md#eastern-shelf), use `/?start=east&hour=9.7`. When comparing changes, match effect settings, resolution and simulation time. See [WebGPU](docs/WEBGPU.md).

### Shared local clone

For sessions using the **same clone**, run from a clean, up-to-date main clone with an origin remote.

```sh
npm run guard
npm run session -- water-wakes
npm run session -- desktop-hud
```

The latter commands print different working directories, branches and base commits. Give each session exactly one directory. The helper fetches origin/main, uses a random suffix, creates a sibling worktree and leaves the original files and branch alone. It works before dependency installation. For an environment restricted to a single checkout, use separate cloud tasks instead.

In each working directory run the following, choosing a different free port per session. The lockfile includes the libraries for the tests and bundler.

```sh
npm ci
npm run dev -- --port 5175
```

Run `npm run guard` once in every clone, including isolated cloud tasks. The hook covers its linked worktrees. It checks the current commit on `origin/main` once per branch push and rejects any outgoing branch that omits it, even on first publication. If the lookup fails, restore access and sync again. The guard also blocks direct pushes to main or master, history rewrites, replacing tags and deleting refs. If a hook manager already exists, preserve it and chain `.githooks/pre-push` with the original push arguments and input. GitHub UI and API writes skip local hooks, so verify the same ancestry before those writes.

## Handoff

Keep the next step with the task or draft PR so a fresh chat can recover it. Use the following short checklist. Leave private captures, invitations and personal device reports out of public GitHub text.

- **Work** — branch, verified commit, PR, owned files, shared interfaces and any unpushed changes.
- **Reproduce** — route, start, time, input sequence, renderer, viewport, internal resolution and relevant settings.
- **Evidence** — observed result, tests passed or outstanding, software or physical device, and any regression.
- **Continue** — first unresolved question, next check and expected result. Record merge and deployment status separately, including any hold.

### Local clips

Only use this workflow when the owner explicitly asks for a rendered preview. Keep the requested media private and out of the public repository and site. For requested comparisons, match the camera, settings and simulation times. Skip captures during deployment.

For water, build with `npm run build` and serve the local game with `npm start`. From a second shell run `node tools/water-clip.mjs shore pools`. Select only the shots needed from `strike` (western ledge near the boat), `shelf` (eastern pool gap), `peel` (seven seconds through reversal and the next wave), `pebble` (lip around two stones), `runoff` (rock drainage), `shore` (low beach), `backwash` (same view into the next wave), `pools` (eastern rocks), `swash` (higher beach) and `stream` (quiet pebbles). Use the same `PORT` in both shells. The tool needs Chromium and FFmpeg with libx264.

The tool saves the WebGPU frames, MP4 and shot settings under a unique ignored `captures/water-*` directory. It steps the local simulation at fixed times for playback at 24 fps. To check framing quickly, use `CLIP_FRAMES=1 node tools/water-clip.mjs shore`. Report the renderer and settings separately from physical device frame rates.

For a matched comparison, record the first build, rebuild, then set `CLIP_BEFORE` to the first shot’s JSON when recording the second. Keep its PNG folder alongside it. The tool rejects mismatched settings and writes `comparison.mp4` with the first build on the left. Captures turn off the mesh and particle markers, leaving water and particle simulation enabled. This uses a disposable verification profile. Player defaults and saved options are untouched.

```sh
CLIP_PI=1 CHROME_SANDBOX=1 node tools/water-clip.mjs pebble
CLIP_PI=1 CHROME_SANDBOX=1 CLIP_BEFORE="$before_json" CLIP_CONTEXT=1 node tools/water-clip.mjs pebble pools runoff
```

The Pi preset uses 384 × 216 at eight frames per simulated second. Put `peel` first for 576 × 324 throughout the batch to resolve individual bubbles. Put `strike` or `shelf` first to record 576 × 324 at 16 fps for fast impacts. `CLIP_CONTEXT=1` records one frame for each additional view in the same browser, sharing the expensive software startup. Use `ANUA_OUTPUT` only for a private output directory outside the build.

## Copy into a session

> Reread AGENTS.md on every request and resume. Pull before work, check for updates before handoff and push verified checkpoints to your own branch. Work only on [task] in your isolated branch. Own [files]. Coordinate [shared interface] before changing it. Success means [observable result]. Check open PRs, run the relevant tests and submit a draft PR. Follow the integration steps below to merge your own PR. [Deploy the merged changes](AGENTS.md#routine-releases) before handoff unless the owner explicitly requests a hold. Skip duplicate or unchanged releases. Skip rendered previews unless explicitly requested. End with the Codex and local inference percentages described in AGENTS.md.

Use a GitHub issue or the task brief for ownership. Reserve shared wiring for one session. For example the water session owns the impulse generator and wavelets, the desktop session owns the launcher and HUD, and the integrator wires both into the frame loop. Two changes to distant lines can still disagree about units or lifetimes.

## Checks and review

- `npm run check` runs simulation, privacy and Git isolation tests, builds the game, checks shipped assets and bundles the Worker into .build/ outside the public tree.
- The browser checks run offline against dist/ in Chromium. Use the configured worker's documented sandbox-enabled invocation (for the supported system browser, set `CHROME` and `CHROME_SANDBOX=1`) and its bounded browser slot. The WebGPU correctness launcher selects SwiftShader; these timings are not native GPU or phone FPS. Captures stay in captures/.
- `npm run check:webgpu` checks the beach start on `/gpu/`. Set `TOUCH=1` for the main beach and two-thumb controls. `npm run check:pc` checks the Windows app launch, high-performance adapter request, beach start and unsupported devices.
- Every deployment follows the [direct Cloudflare procedure](docs/HOSTING.md#updating-the-cove). All game testing ends at merge. The owner tests the live game.
- `npm start` serves dist/ locally on port 3000. Set PORT for concurrent previews. `node tools/standalone.mjs` regenerates the portable HTML. Neither build output is checked in.
- The GitHub workflow runs **Test and build** on PRs targeting main or manual dispatch. It has read-only repository permissions, no deployment credentials, and cancels superseded jobs for the same PR. Use standard public-repository runners. Keep paid features off. Device and WebGPU reviews remain separate.

Run this sequence before starting work, before every push including the first and immediately before each merge. Preserve local changes before integrating. Inspect any remote changes and resolve unexpected divergence before continuing.

```sh
git status --short --branch
git branch -vv
git fetch --no-tags origin
# For an existing branch tracking its own matching origin branch
git pull --ff-only
# Every feature branch, including an unpublished branch
git pull --no-rebase origin main
git merge-base --is-ancestor FETCH_HEAD HEAD
```

Review the diff and commit only the intended files. Run the applicable development checks once and reuse passing results at push and merge. If main advances, repeat the pulls, review the merge and rerun only affected checks. Publish and verify the checkpoint. The two commit IDs must match.

```sh
git diff --check origin/main...HEAD
git push --set-upstream origin HEAD
git rev-parse HEAD
git ls-remote --heads origin "refs/heads/$(git branch --show-current)"
git status --short --branch
```

Commit the intended files on the feature branch before publishing. To open a PR use `gh pr create --draft --base main`. Link overlapping PRs. For a conflict, agree on the combined behaviour, inspect both diffs, resolve by hand, regenerate affected maps and test again. Git can also auto-merge changes with semantic conflicts. A green check cannot replace a motion review.

## Integration and recovery

1. Any session may merge its own PR. Repeat the sync commands above in your clean feature checkout before merging. Resolve overlaps with the latest `origin/main`, test the combined result, push the feature branch and review the exact commit. Confirm **Test and build** passed for that revision. Fetch again immediately before merging and check that the PR head still matches your tested commit and that it contains the current tip of main. If either branch advanced, repeat the sync, review, checks and push. Squash merge through GitHub with the reviewed head SHA, then fetch and verify the merge on `origin/main`. Leave other sessions' checkouts alone.
2. Where the plan permits, configure a main branch ruleset requiring a pull request, resolving conversations, passing **Test and build** against current main, and blocking force pushes and deletion. With one GitHub identity leave the formal approval count at zero to avoid self-review deadlock. Seek independent review when useful. An owner can download [the ruleset](docs/main-ruleset.json) and use **Settings → Rules → Rulesets → New ruleset → Import a ruleset**. Confirm the check name, save and verify enforcement in GitHub settings. The local guard works independently.
3. Finish every task by deploying changes to the shipped game or Worker from merged main using the [hosting guide](docs/HOSTING.md#updating-the-cove). No further release request is needed. Honor explicit holds and skip duplicate or unchanged releases. Skip all automated and manual testing during and after publication. Confirm the active version with Cloudflare and share the live URL immediately. Roll back only when authorized.
4. Remove only your own clean worktree after its PR is merged, with `git worktree remove <path>` from the parent checkout. Keep any uncommitted changes safe. Do not force cleanup.

The tag `baseline-2026-12-14` preserves the imported game and its studies before collaboration tooling. Older inlined builds, transient captures and dependencies can be recreated or kept as local artifacts. For a separate offline backup, use `git bundle create ../anua-backup.bundle --all` and verify it with `git bundle verify ../anua-backup.bundle`.
