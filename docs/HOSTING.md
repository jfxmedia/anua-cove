# Sharing Anua Cove

[Play Anua Cove](https://anua-cove.jesf777.workers.dev/)

Anyone with the link can play without signing in. The game runs locally in Chrome. The page asks search engines to skip indexing it. People can still forward the link and download the delivered game files.

Ship the [inlet study](INLET.md), [water study](WATER-STUDY.md) and [WebGPU island](WEBGPU.md) on the same Worker. The production build includes their pages, hashed bundles and shader library in `dist/`.

Every release also includes [the PC game](https://anua-cove.jesf777.workers.dev/pc/). Its page in `dist/pc/` loads the same WebGPU bundle and shaders as `/`, `/water/` and `/gpu/`. The [Windows launcher](../tools/windows/Readme.txt) points at that page. Existing Windows Chrome app windows that launch the bare root follow it automatically. Ordinary browser tabs, Android, explicit queries and invitations keep their original destinations.

Cloudflare serves the contents of `dist/` as Workers Static Assets on the dedicated `anua-cove` Worker. The Cloudflare Access application applies to that Worker alone. Its **Anua Cove public play** policy uses Bypass for Everyone. Alternate preview URLs are off. The owner rule remains configured for a future return to private access.

## Updating the cove

**[Push live at the end of every task](../AGENTS.md#routine-releases).** The owner authorizes each session to deploy changes to the shipped game or Worker directly from merged main to the existing Cloudflare Worker. Proceed without another request unless the owner explicitly asks to hold the release. Skip duplicate releases and changes that leave production unchanged. Run tests during development and PR review. The owner tests the live site. Skip test suites, browser runs, benchmarks, video recording and public asset comparisons for every deployment.

1. Pull current main in a clean checkout. Read the active version, deployment ID and `result_info.total_count` from `GET /accounts/{id}/workers/scripts/anua-cove/deployments`. Use the previous release tag or Worker message to ensure main includes the live source. Skip work already live and changes that leave the game and Worker unchanged.
2. Reuse the numbered output for the exact source and next label when available. Otherwise use the prepared dependencies if Node and the lockfile match. Run **`npm run release:build -- <current-deployment-count>`** once. For example, a count of 120 produces v0.121. This builds all five pages in `dist/` and the private Worker module in `.build/worker.mjs` without starting tests or contacting the public site.
3. Upload those files to `anua-cove` with the [Workers Direct Upload API](https://developers.cloudflare.com/workers/static-assets/direct-upload/) or Wrangler’s `versions upload` with the existing private configuration. Preserve the production URL, access policy, disabled previews, `WALKS`, invite-only route, app icons and manifest. Include the release number and commit in the version message. Keep private files outside `dist/`.
4. Immediately before switching, confirm main and the starting deployment ID, version and count are unchanged. If they moved, sync and skip duplicate work. Otherwise switch the uploaded version to 100% of traffic once.
5. As soon as the Cloudflare API confirms the version is active, send the [live link](https://anua-cove.jesf777.workers.dev/) and release number. Record the source commit, Worker version and deployment ID in the release tag. The owner takes over live testing immediately.

## Optional performance report

The game runs on the player's own device. The main link and the B shortcut keep measurements on the device. Only an invited session can show **Run and share**. This button opts the player into one private report. The server has no read endpoint and receives no game measurements on cancellation, ordinary play, a local test or replay. Clipboard and JSON export continue to work independently.

Bundle the module using the local esbuild installation that ships with Vite. Keep the module outside the static directory.

```sh
node_modules/.bin/esbuild worker/walks.js --bundle --platform=browser --target=es2022 --format=esm --outfile=/tmp/anua-walks.mjs
```

* Use the module as the main Worker with the existing static assets and the classic KV namespace `anua-cove-private-walks` bound as `WALKS`. Route `/api/coast-walk` to the Worker first. Assets keep their existing URLs. Avoid logging bodies, headers and tickets.
* For a private session, generate 16 random bytes with a cryptographic random generator and encode as 32 lowercase hexadecimal characters. Hash that text with SHA-256 and encode the result as lowercase hex. Using the account's authenticated KV interface, put the literal value `walk` at `invite-<digest>` with a short expiration. Only give the intended tester the existing game address with `#walk=<random text>` appended. Keep real invitations out of source, examples, and public links.
* The page immediately removes the invitation fragment. The only action that sends it is completing the opted-in walk. The request uses a custom header and omits cookies and referrer. The Worker checks the origin or same-origin Fetch Metadata, checks the ticket, validates at most 12 KiB of JSON and reconstructs an allowlisted record. Only timings, GPU, internal dimensions and game workload including camera and solver mode are retained.
* Read `walk-<digest>` through authenticated KV access. Propagation can take up to a minute. The Worker deletes the invite after storing the report. KV is eventually consistent, so immediate global exclusion of a duplicate write is not guaranteed. The report expires after 3,600 seconds. Give each new measured run its own invitation. No KV identifiers or secrets belong in the static build.

## Restoring private access

In the dedicated Cloudflare Access application, confirm the owner email rule and one-time PIN provider are still configured. Remove the **Anua Cove public play** policy. Check both the root URL and a direct asset URL in a signed-out tab. They should now require a Cloudflare sign-in. Previously downloaded copies will continue to work offline.

[Workers Direct Upload API](https://developers.cloudflare.com/workers/static-assets/direct-upload/)
