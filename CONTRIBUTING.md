# Working in parallel

Use the public [jfxmedia/anua-cove](https://github.com/jfxmedia/anua-cove) repository with one task per session. Each session can merge its own reviewed PR after syncing and testing. Coordinate one release at a time on the existing Cloudflare Worker. Every session has [standing approval for routine game releases](AGENTS.md#routine-releases). A branch isolates history. A separate checkout isolates the files that a running session edits.

This is a public project. Keep all credentials, account information and device reports outside the repository. Public visibility does not grant a license to redistribute original code or art. Third-party items retain the [listed licenses](public/credits.txt).

## First five minutes

Read [AGENTS.md](AGENTS.md) at the start of every request and resume. Follow its pull and push steps each time you work on a change. If an older checkout has different instructions, fetch origin and read `git show origin/main:AGENTS.md` before continuing.

Open **jfxmedia/anua-cove** in a new Codex task for each feature. Each task needs access to the repository, its own checkout and the Node version in `.nvmrc`. Start a fresh branch from current main for every new task. Only resume your own unmerged branch on that same task. In a fresh clone on main, fetch origin and use `git switch --no-track -c astra/issue-42-waves origin/main` to start from the current remote commit. Choose a unique name. Keep a clean main checkout for integration.

### Codex Cloud

Choose the saved **anua-cove** environment for a new task. Each task gets an isolated checkout at `/workspace/anua-cove`. Reuse it. A restored snapshot may contain an older commit, installed dependencies and old build outputs. Check the branch and files before starting a server.

1. For a new change, inspect the clean checkout and open PRs, fetch `origin` and create a uniquely named branch from `origin/main` as above. Follow the pull sequence below. If the request continues unfinished work, check the PR state, head SHA and local edits first. Resume that branch only when ownership is clear. A merged PR starts a new task from main.
2. Some cloud checkouts fetch only main. Check `git config --get-all remote.origin.fetch`. If it covers only main, verify your published branch with `git ls-remote --heads origin "refs/heads/$branch"` using its exact name in `branch`. Fetch it explicitly with `git fetch --no-tags origin "refs/heads/$branch:refs/remotes/origin/$branch"`. On that clean branch, use `git pull --ff-only origin "$branch"` for the upstream pull if Git cannot resolve the upstream. Still integrate main separately.
3. In each shell, use `export npm_config_cache=/workspace/.npm-cache`. Match `.nvmrc` and run `npm ci --no-fund --no-audit` if dependencies are absent or the Node version or dependency files changed. Use `npm run dev` for live editing at the root. Check the port is free or already serving this checkout.
4. For all five pages, run `npm run check` and then `npm start`. Rebuild after edits. Vite can return the root HTML with status 200 for `/water/`, `/gpu/` and `/pc/`. Verify the page title and actual renderer before comparing views.

| Built path | Expected starting point |
| --- | --- |
| `/` | WebGL 2, western beach in a regular tab |
| `/water/` | WebGL 2 water study, spring |
| `/gpu/` | WebGPU water study, spring |
| `/pc/` | Western beach, high-performance WebGPU request with WebGL 2 fallback |
| `/inlet/` | Separate inlet study |

For a matched shore comparison, use `/water/?start=east&hour=9.7` and `/gpu/?start=east&hour=9.7`. Match effect settings, resolution and simulation time too. See the [eastern pool observations](docs/TIDE-POOL.md#eastern-shelf) and [renderer comparison](docs/WEBGPU.md).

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

The opt-in guard installs a repository-local pre-push hook for that clone and its worktrees. It blocks pushes to main or master, rewriting published history, replacing tags and deleting refs. It preserves existing hooks and fails with instructions if a hook manager already exists. Other clones must opt in. GitHub UI/API writes are outside a local hook's control. To disable just this project's installed path use `git config --local --unset core.hooksPath '^\.githooks$'`.

## Handoff

Keep the next step with the task or draft PR so a fresh chat can recover it. Use the following short checklist. Leave private captures, invitations and personal device reports out of public GitHub text.

- **Work** — branch, verified commit, PR, owned files, shared interfaces and any unpushed changes.
- **Reproduce** — route, start, time, input sequence, renderer, viewport, internal resolution and relevant settings.
- **Evidence** — observed result, tests passed or outstanding, software or physical device, and any regression.
- **Continue** — first unresolved question, next check and expected result. Record merge and deployment status separately, including any hold.

## Copy into a session

> Reread AGENTS.md on every request and resume. Pull before work, check for updates before handoff and push verified checkpoints to your own branch. Work only on [task] in your isolated branch. Own [files]. Coordinate [shared interface] before changing it. Success means [observable result]. Check open PRs, run the relevant tests and submit a draft PR with matching before and after evidence. Follow the integration steps below to merge your own PR. After merging a game change, follow the [routine release rules](AGENTS.md#routine-releases) and publish the verified site and PC build without asking again. Honor any explicit hold.

Use a GitHub issue or the task brief for ownership. Reserve shared wiring for one session. For example the water session owns the impulse generator and wavelets, the desktop session owns the launcher and HUD, and the integrator wires both into the frame loop. Two changes to distant lines can still disagree about units or lifetimes.

## Checks and review

- `npm run check` runs simulation, privacy and Git isolation tests, builds the game, checks shipped assets and bundles the Worker into .build/ outside the public tree.
- `npm run check:webgl` needs a built dist/ and Chromium. Set CHROME to the executable if needed. It runs the shadow edge fixture, limited-sampler views and the first-turn GPU checks offline. Captures stay in captures/.
- `npm run check:webgpu` exercises the island renderer. `npm run check:pc` checks an isolated Chrome app window, the existing Windows shortcut, the WebGPU preference, beach spawn and WebGL fallback. Both run locally against dist/.
- For each release, run [the numbered release checks](docs/HOSTING.md#updating-the-cove) and all three browser checks. Every release includes the PC page and all existing game links at the same version.
- `npm start` serves dist/ locally on port 3000. Set PORT for concurrent previews. `node tools/standalone.mjs` regenerates the portable HTML. Neither build output is checked in.
- The GitHub workflow runs **Test and build** on PRs targeting main or manual dispatch. It has read-only repository permissions, no deployment credentials, and cancels superseded jobs for the same PR. Use standard public-repository runners. Keep paid features off. Device and WebGL reviews remain separate.

Run this sequence before starting work, before every push including the first and immediately before each merge. Preserve local changes before integrating. Inspect any remote changes and resolve unexpected divergence before continuing.

```sh
git status --short --branch
git branch -vv
git fetch --no-tags origin
# For an existing branch tracking its own matching origin branch
git pull --ff-only
# Every feature branch, including an unpublished branch
git pull --no-rebase origin main
```

Review the diff and commit only the intended files. Run the applicable checks, then publish and verify the checkpoint. The two commit IDs must match.

```sh
npm run check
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
3. Publish routine player-facing updates from reviewed, tested main using [the hosting guide](docs/HOSTING.md). Skip documentation-only and test-only releases. If another session has already shipped the change, verify that release and avoid a duplicate. Record its commit and Worker version. Keep one production URL. Use a release tag after verification. For a regression, roll back the existing Worker to the previous verified release if authorized and use a revert PR to bring main into agreement.
4. Remove only your own clean worktree after its PR is merged, with `git worktree remove <path>` from the parent checkout. Keep any uncommitted changes safe. Do not force cleanup.

The tag `baseline-2026-12-14` preserves the imported game and its studies before collaboration tooling. Older inlined builds, transient captures and dependencies can be recreated or kept as local artifacts. For a separate offline backup, use `git bundle create ../anua-backup.bundle --all` and verify it with `git bundle verify ../anua-backup.bundle`.
