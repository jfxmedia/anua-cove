# Sharing Anua Cove

[Play Anua Cove](https://anua-cove.jesf777.workers.dev/)

Anyone with the link can play without signing in. The game runs locally in Chrome. The page asks search engines to skip indexing it. People can still forward the link and download the delivered game files.

The [inlet study](https://anua-cove.jesf777.workers.dev/inlet/) uses the same Worker. Keep the `dist/inlet/` directory from `npm run build` in the asset manifest. Check `/inlet/` and its hashed script alongside the root game after each release. See the [inlet guide](INLET.md) for controls and tests.

The [full-island water comparison](WATER-STUDY.md) also uses this Worker. Include `dist/water/` and verify [the water page](https://anua-cove.jesf777.workers.dev/water/) and its hashed script with each release.

Keep the [WebGPU island](WEBGPU.md) on the same Worker. Include `dist/gpu/` and verify [the WebGPU page](https://anua-cove.jesf777.workers.dev/gpu/), its hashed JavaScript bundle and the referenced island JSON shader library.

Cloudflare serves the contents of `dist/` as Workers Static Assets on the dedicated `anua-cove` Worker. The Cloudflare Access application applies to that Worker alone. Its **Anua Cove public play** policy uses Bypass for Everyone. Alternate preview URLs are off. The owner rule remains configured for a future return to private access.

## Updating the cove

1. Run `npm ci`, `npm test` and `npm run build`. Exercise the local build as described in the [guide](../README.md).
2. Deploy the contents of `dist/` as static assets with the report module and its KV binding on the existing Worker. Preserve the Worker ID so its Access application stays attached. Changes to source files do not deploy automatically.
3. Include the root files `app.webmanifest`, `app-192.png`, `app-512.png` and `app-maskable.png` with each upload. Use `application/manifest+json` for the manifest and `image/png` for the icons. Run `node tools/app-icons.mjs` before the build if the logo changes.
4. Open the share link in a signed-out browser and verify that it loads the game and the assets directly. An installed desktop app starts at the same public root. Keep the root revalidating so a reload picks up the new hashed scripts and styles.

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
