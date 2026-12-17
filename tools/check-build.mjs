// Check the byte-for-byte asset copies and bundle the private endpoint outside dist.
import assert from 'node:assert/strict'
import { readdir, readFile, mkdir } from 'node:fs/promises'
import { build } from 'esbuild'
import { createHash } from 'node:crypto'
import { wetAssets } from '../src/wet-assets.js'
import { files as inletFiles } from '../inlet/assets.js'
import { buildVersion } from './versions.mjs'
import { textureRequirements } from '../gpu/texture-limits.js'

const files = async (dir) =>
  (await readdir(dir, { recursive: true, withFileTypes: true }))
    .filter((f) => f.isFile())
    .map((f) => (f.parentPath + '/' + f.name).replaceAll('\\', '/').slice(dir.length + 1))
    .sort()
const assets = await files('public')
const shipped = await files('dist')
const page = await readFile('dist/index.html', 'utf8')
assert(page.includes(await readFile('public/credits.txt', 'utf8')), 'missing embedded credits')
const manifest = JSON.parse(await readFile('dist/app.webmanifest'))
for (const icon of manifest.icons) assert(assets.includes(icon.src.replace(/^\//, '')), icon.src)
for (const [name, a] of Object.entries(wetAssets)) {
  for (const path of [(a.model || name) + '.glb', name + '-runoff.png', (a.material || name) + '.webp'])
    assert(assets.includes('assets/' + path), path)
}
for (const name of [
  'traveler.glb',
  'strokes.glb',
  'swell.png',
  'light.png',
  'island-light.png',
  'leaf-shelter.png',
  'capillary.png',
  'foam.png',
  'intertidal.webp',
])
  assert(assets.includes('assets/' + name), name)
for (const key of assets) {
  const bytes = await readFile('public/' + key)
  assert(bytes.length && bytes.equals(await readFile('dist/' + key)), key)
  if (key.endsWith('.glb'))
    assert(bytes.toString('ascii', 0, 4) === 'glTF' && bytes.readUInt32LE(8) === bytes.length, key)
}
const extra = shipped.filter((f) => !assets.includes(f))
assert(extra.includes('index.html'))
for (const ext of ['js', 'css']) {
  const entries = extra.filter((file) => file.startsWith('assets/index-') && file.endsWith('.' + ext))
  assert.equal(entries.length, 1, ext + ' entry for standalone export')
  assert(page.includes('/' + entries[0]), entries[0])
}
const inlet = await readFile('dist/inlet/index.html', 'utf8')
const inletEntry = inlet.match(/src="\/(inlet\/app-[a-f0-9]{16}\.js)"/)?.[1]
assert(inletEntry && extra.includes(inletEntry), 'missing hosted inlet bundle')
assert.equal(
  inletEntry,
  'inlet/app-' +
    createHash('sha256')
      .update(await readFile('dist/' + inletEntry))
      .digest('hex')
      .slice(0, 16) +
    '.js',
)
assert(!page.includes(inletEntry), 'main page must load independently')
assert(!inlet.includes('globalThis.inletFiles='), 'hosted inlet must reuse public assets')
for (const name of inletFiles) assert(assets.includes('assets/' + name), name)
const water = await readFile('dist/water/index.html', 'utf8')
const waterEntry = water.match(/src="\/(water\/app-[a-f0-9]{16}\.js)"/)?.[1]
assert(waterEntry && extra.includes(waterEntry), 'missing full island water study')
const bundle = await readFile('dist/' + waterEntry)
assert.equal(
  waterEntry,
  'water/app-' + createHash('sha256').update(bundle).digest('hex').slice(0, 16) + '.js',
)
assert(bundle.includes('Drop branch') && water.includes('<base href="/">'))
assert(
  !water.includes('src="/assets/index-') && !page.includes(waterEntry) && !inlet.includes(waterEntry),
)
const gpu = await readFile('dist/gpu/index.html', 'utf8')
const gpuEntry = gpu.match(/src="\/(gpu\/app-[a-f0-9]{16}\.js)"/)?.[1]
assert(gpuEntry && extra.includes(gpuEntry) && gpu.includes('<base href="/">'))
const gpuBundle = await readFile('dist/' + gpuEntry)
// The fallback is a link to /water/. Bundling WebGLRenderer here adds over
// 200 kB of unused JavaScript to every PC and WebGPU launch.
assert(!gpuBundle.includes('THREE.WebGLRenderer: Error creating WebGL context'))
const shaderEntry = gpuBundle.toString().match(/\/(gpu\/island-[a-f0-9]{16}\.json)/)?.[1]
assert(shaderEntry && extra.includes(shaderEntry))
const shaders = await readFile('dist/' + shaderEntry)
for (const [name, bytes] of [
  [gpuEntry, gpuBundle],
  [shaderEntry, shaders],
]) {
  assert(name.includes(createHash('sha256').update(bytes).digest('hex').slice(0, 16)))
  for (const source of [page, inlet, water, bundle]) assert(!source.includes(name))
}
const { modules, programs, required } = JSON.parse(shaders)
const all = Object.values(programs)
assert.deepEqual(required, textureRequirements(all))
// Only the fallback has to fit the guaranteed WebGPU defaults.
const portable = textureRequirements(all.filter((p) => !p.separateSea))
assert(portable.maxSampledTexturesPerShaderStage <= 16 && portable.maxSamplersPerShaderStage <= 16)
assert(all.some((p) => p.separateSea && p.textures.some((t) => t.name === 'chopMap')))
for (const p of Object.values(programs)) {
  assert(modules[p.vertex].includes('@vertex') && modules[p.fragment].includes('@fragment'))
}
const pc = await readFile('dist/pc/index.html', 'utf8')
assert(
  pc.includes('data-pc') && pc.includes('src="/' + gpuEntry + '"') && pc.includes('<base href="/">'),
)
assert(!gpu.includes('data-pc'))
for (const entry of [page, inlet, water, gpu, pc]) {
  assert.deepEqual(
    [...entry.matchAll(/id="version">([^<]+)</g)].map((m) => m[1]),
    [buildVersion],
  )
}
assert.equal(extra.length, 11, 'unexpected public files')
const digest = createHash('sha256')
for (const f of shipped)
  digest.update(f + '\0').update(
    createHash('sha256')
      .update(await readFile('dist/' + f))
      .digest(),
  )
await mkdir('.build', { recursive: true })
await build({
  entryPoints: ['worker/walks.js'],
  bundle: true,
  platform: 'browser',
  format: 'esm',
  target: 'es2022',
  outfile: '.build/worker.mjs',
})
const worker = await import('../.build/worker.mjs')
assert.equal(
  (await worker.default.fetch(new Request('https://anua-cove.jesf777.workers.dev/api/coast-walk'), {}))
    .status,
  404,
)
console.log(shipped.length, 'files verified. Static SHA-256', digest.digest('hex'))
