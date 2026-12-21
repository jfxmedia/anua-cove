## Player-visible change

Describe what changed and where to see it. Link the task and any overlapping PR.

## Review evidence

- [ ] Merged the latest main into this branch and checked the combined result.
- [ ] Ran `npm run check`. Include any skipped checks or failures.
- [ ] For performance changes, follow the [Android and Windows workflow](https://github.com/jfxmedia/anua-cove/blob/main/docs/performance/PLATFORMS.md). Summarize fixed-quality and sustained results, tradeoffs and missing physical checks. Keep personal reports private.
- [ ] For rendering changes, include matching views and a motion check. State hardware or emulation, internal resolution, frame times, draws and sampler use.
- [ ] For input changes, check mouse and simultaneous touch movement and look.
- [ ] For asset changes, include the source, license and regeneration steps.

## Release notes

Mention shared interfaces, generated data, risks and rollback. After merge, follow the [routine release rules](https://github.com/jfxmedia/anua-cove/blob/main/AGENTS.md#routine-releases). Record the verified release or why it was skipped.
