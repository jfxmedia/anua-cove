# Sharing Anua Cove

[Play Anua Cove](https://anua-cove.jesf777.workers.dev/)

Anyone with the link can play without signing in. The game runs locally in Chrome. The page asks search engines to skip indexing it. People can still forward the link and download the delivered game files.

The [inlet study](https://anua-cove.jesf777.workers.dev/inlet/) uses the same Worker. Keep the `dist/inlet/` directory from `npm run build` in the asset manifest. Check `/inlet/` and its hashed script alongside the root game after each release. See the [inlet guide](INLET.md) for controls and tests.

The [full-island water study](WATER-STUDY.md) also uses this Worker. Include `dist/water/` and verify [the water page](https://anua-cove.jesf777.workers.dev/water/) and its hashed script with each release.

Keep the [WebGPU island](WEBGPU.md) on the same Worker. Include `dist/gpu/` and verify [the WebGPU page](https://anua-cove.jesf777.workers.dev/gpu/), its hashed JavaScript bundle and the referenced island JSON shader library.

Every release also includes [the PC game](https://anua-cove.jesf777.workers.dev/pc/). Its page in `dist/pc/` loads the same WebGPU bundle and shaders as `/`, `/water/` and `/gpu/`. The [Windows launcher](../tools/windows/Readme.txt) points at that page. Existing Windows Chrome app windows that launch the bare root follow it automatically. Ordinary browser tabs, Android, explicit queries and invitations keep their original destinations.

Cloudflare serves the contents of `dist/` as Workers Static Assets on the dedicated `anua-cove` Worker. The Cloudflare Access application applies to that Worker alone. Its **Anua Cove public play** policy uses Bypass for Everyone. Alternate preview URLs are off. The owner rule remains configured for a future return to private access.

## Updating the cove

[Hold live deployment by default](../AGENTS.md#routine-releases). A reviewed PR can merge while the existing Worker continues serving the last release. Share [local clips](../CONTRIBUTING.md#local-clips) privately for visual review. Start the release steps below only when the owner explicitly requests a deployment. Skip changes already live and documentation or test updates alone.

1. Fetch and pull the latest reviewed main commit into a clean release checkout and run `npm ci`. Record the current deployment ID, active Worker version and `result_info.total_count` from `GET /accounts/{id}/workers/scripts/anua-cove/deployments`. Count production deployments only. Uploading a Worker version or running tests does not advance the number.
2. Run `npm run release:check`. It reads the current live label, adds one thousandth, runs tests, builds all five pages and verifies their labels and assets without publishing. Confirm the candidate matches the deployment count plus one. To initialize the label or recover after a rollback, pass the verified deployment count, e.g. `npm run release:check -- 49` produces `v0.050`. Ordinary builds show `dev`. Repeating a check before publishing produces the same number.
3. Run `npm run check:pc` and `TOUCH=1 npm run check:webgpu` against the numbered build. Exercise it as described in the [guide](../README.md). Save the static digest printed by the release check. An ordinary build replaces the numbered output.
4. Upload the complete `dist/` as static assets with `.build/worker.mjs` and the existing KV binding. Preserve the Worker ID so its Access application stays attached. Include `app.webmanifest`, `app-192.png`, `app-512.png` and `app-maskable.png` with MIME types `application/manifest+json` and `image/png`. Run `node tools/app-icons.mjs` before building if the logo changes.
5. Immediately before switching traffic, recheck main, the active Worker version, the deployment ID and the count. If any changed, sync and verify what is live. If another session published the same update, skip the switch. Otherwise repeat the checks against the latest main and deployment count. Publish the verified Worker version once at 100% traffic. Changes to source files do not deploy automatically.
6. Verify the active Worker version and check the public files against the build. Run `node --use-system-ca --use-env-proxy tools/release-check.mjs` to compare all five pages and their bundles with the numbered build and open the Android and PC starts in signed-out Chromium. Confirm `/`, `/pc/`, `/gpu/`, `/water/` and `/inlet/` have the same version under the game name. Keep HTML revalidating so relaunching loads the updated bundles. Record the release tag, main commit, Worker version and digest.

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
