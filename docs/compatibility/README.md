# Restoring the beach and sea on 16-unit WebGL 2 drivers

Two materials exceeded the number of textures a fragment shader can sample at once on some browsers. Both failed to link, leaving just the background below the rocks. The previous Chromium check reported a total of 21 texture bindings across a program and allowed 32 fragment textures. That test missed the per-stage ceiling of 16 that a portable WebGL 2 shader must respect.

| Controlled view | Before | After |
|---|---|---|
| East boulder | ![Missing terrain and water](before/side.png) | ![Restored shore and ocean](after/side.png) |
| Starting view | ![Empty horizon](before/opening.png) | ![Water and sand](after/opening.png) |

## Measurements

| Material | Fragment units before | After | Link under a 16-unit limit |
|---|---:|---:|---|
| Terrain | 17 | 12 | Passed |
| Ocean | 17 | 16 | Passed |
| Wet rock | 15 | 15 | Passed |

The six 1024 × 1024 sand, dune and soil maps now share a WebGL 2 texture array. The two 512 × 512 foam and small-wave textures share a second array. Each layer keeps its resolution, edge wrapping and mipmaps. The terrain layers all use the highest anisotropy of the originals, so some ground normals now use 4× instead of 2×. The renderer uploads decoded images directly to preserve the roughness and height channels. No water, lighting or vegetation quality setting changed.

[Old compiler results](before/samplers.json) · [New compiler results](after/samplers.json) · [Tests](tests.txt) · [Pixel differences](detail.json)

The 800 × 460 tests used Chromium 156 and ANGLE SwiftShader on Linux. The driver supports 32 fragment texture units. The check keeps the excess units active with additional sampler uniforms, applying the real compiler and linker to a remaining budget of 16. This is why the error log still names the physical ceiling of 32. The old build failed on both surfaces, with WebGL error 1282. The new build passed with zero WebGL errors across six views. This emulates a resource constraint. A Windows laptop and a physical Galaxy were unavailable.

Compared with an unconstrained rendering of the previous build, the mean change per RGB channel was below 0.06 on the 0–255 scale in each of the coast, inland and night comparisons. The extra bindings exist only in the local test.

## Repeating the test

Build the game, then run the command below with Chromium installed. Playwright serves the local production files from disk. Set ARCHIVE to an older dist directory to check that version. A nonzero exit is expected for the affected older build.

```sh
npm run build
DRAW_LIMIT=1 node tools/sampler-check.mjs docs/compatibility/after
```

The current game selects [separate or packed ocean maps](../WEBGPU.md#texture-capacity) at startup. Run `npm run check:webgl` to check the native layout and force the packed layout. In the constrained test the renderer sees 16 fragment units and the linker reserves the driver's remaining units.

![Night surf on the constrained render](after/night.png)

## Public check

The [signed-out desktop load](main.json) returned HTTP 200, loaded 110 assets, opened in first person and reported no browser or WebGL errors. The public HTML and JS matched the build byte for byte. This check used the ordinary clock and renderer on the existing public address.

![Live desktop page](main.png)
