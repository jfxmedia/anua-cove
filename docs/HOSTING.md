# Sharing Anua Cove

[Play Anua Cove](https://anua-cove.jesf777.workers.dev/)

Anyone with the link can play without signing in. The game runs locally in Chrome. The page asks search engines to skip indexing it. People can still forward the link and download the delivered game files.

The [inlet study](https://anua-cove.jesf777.workers.dev/inlet/) uses the same Worker. Keep the `dist/inlet/` directory from `npm run build` in the asset manifest. Check `/inlet/` and its hashed script alongside the root game after each release. See the [inlet guide](INLET.md) for controls and tests.

The [full-island water study](WATER-STUDY.md) also uses this Worker. Include `dist/water/` and verify [the water page](https://anua-cove.jesf777.workers.dev/water/) and its hashed script with each release.

Keep the [WebGPU island](WEBGPU.md) on the same Worker. Include `dist/gpu/` and verify [the WebGPU page](https://anua-cove.jesf777.workers.dev/gpu/), its hashed JavaScript bundle and the referenced island JSON shader library.

Every release also includes [the PC game](https://anua-cove.jesf777.workers.dev/pc/). Its page in `dist/pc/` loads the same WebGPU bundle and shaders as `/`, `/water/` and `/gpu/`. The [Windows launcher](../tools/windows/Readme.txt) points at that page. Existing Windows Chrome app windows that launch the bare root follow it automatically. Ordinary browser tabs, Android, explicit queries and invitations keep their original destinations.

Cloudflare serves the contents of `dist/` as Workers Static Assets on the dedicated `anua-cove` Worker. The Cloudflare Access application applies to that Worker alone. Its **Anua Cove public play** policy uses Bypass for Everyone. Alternate preview URLs are off. The owner rule remains configured for a future return to private access.

## Updating the cove

[Merge only by default](../AGENTS.md#routine-releases). On “go live”, deploy directly to the existing Worker through the Cloudflare API. The owner does the live testing. Skip extra tests, public downloads, browser launches and video work.

1. Fetch and pull merged main in a clean checkout. Read the active version, deployment ID and `result_info.total_count` from `GET /accounts/{id}/workers/scripts/anua-cove/deployments`. Use the release tag or Worker message to confirm the live source is included. Skip changes already live and documentation or tests alone.
2. Reuse the numbered output for the exact commit and next version if available. Otherwise use the prepared dependencies when Node and the lockfile match. Set `count` to the current production deployment count and build the five pages and Worker once.

   ```sh
   ANUA_DEPLOYMENT_COUNT="${count:?missing deployment count}" npm run build
   node_modules/.bin/esbuild worker/walks.js --bundle --platform=browser --target=es2022 --format=esm --outfile=.build/worker.mjs
   ```

3. Upload `dist/` and `.build/worker.mjs` to `anua-cove` using the [Workers Direct Upload API](https://developers.cloudflare.com/workers/static-assets/direct-upload/) or Wrangler's `versions upload` with the existing private configuration. Preserve `WALKS`, the invite-only route, access settings, app icons and manifest. Include the release number and commit in the version message. Keep private files outside `dist/`.
4. Confirm main and the starting deployment ID, version and count are unchanged before switching traffic. If they moved, sync and skip duplicate work. Deploy the uploaded version once at 100%. Confirm the active version via the API and immediately share the [live link](https://anua-cove.jesf777.workers.dev/) and release number. Record the release tag, commit and Worker version.

### Optional release tests

Only when explicitly requested, use `npm run release:check` in place of the build commands, followed by `npm run check:pc` and `TOUCH=1 npm run check:webgpu`. For a requested public browser check after deployment, run `node --use-system-ca --use-env-proxy tools/release-check.mjs`.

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
