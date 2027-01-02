// Check the byte-for-byte asset copies and bundle the private endpoint outside dist.
import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { bundleWorker } from './bundle-worker.mjs'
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
  if (!a.beach) assert(assets.includes('assets/' + (a.model || name) + '.glb'))
  for (const path of [(a.material || name) + '-runoff.png', (a.material || name) + '.webp'])
    assert(assets.includes('assets/' + path), path)
}
for (const name of [
  'marisol.glb',
  'marisol.webp',
  'marisol-n.webp',
  'traveler.glb',
  'strokes.glb',
  'swell.png',
  'light.png',
  'island-light.png',
  'leaf-shelter.png',
  'leaf-water.png',
  'capillary.png',
  'foam.png',
  'moss-roots.bin',
  'shore-bubbles.webp',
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
const styles = extra.filter((f) => f.startsWith('assets/index-') && f.endsWith('.css'))
assert.equal(styles.length, 1)
assert(page.includes('/' + styles[0]))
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
const gpu = await readFile('dist/gpu/index.html', 'utf8')
const gpuEntry = gpu.match(/src="\/(gpu\/app-[a-f0-9]{16}\.js)"/)?.[1]
assert(gpuEntry && extra.includes(gpuEntry) && gpu.includes('<base href="/">'))
const gpuBundle = await readFile('dist/' + gpuEntry)
assert(gpuBundle.includes('Drop branch'))
assert(!gpuBundle.includes('THREE.WebGLRenderer: Error creating WebGL context'))
assert(!gpuBundle.includes('webglcontextlost'))
const shaderEntry = gpuBundle.toString().match(/\/(gpu\/island-[a-f0-9]{16}\.json)/)?.[1]
assert(shaderEntry && extra.includes(shaderEntry))
const shaders = await readFile('dist/' + shaderEntry)
assert(shaderEntry.includes(createHash('sha256').update(shaders).digest('hex').slice(0, 16)))
assert(!inlet.includes(gpuEntry))
const { modules, programs, required } = JSON.parse(shaders)
const all = Object.values(programs)
const diagnosticEntry = gpuBundle.toString().match(/\/(gpu\/island-diag-[a-f0-9]{16}\.json)/)?.[1]
assert(diagnosticEntry && extra.includes(diagnosticEntry))
const diagnosticBytes = await readFile('dist/' + diagnosticEntry)
assert(diagnosticEntry.includes(createHash('sha256').update(diagnosticBytes).digest('hex').slice(0,16)))
const diagnostic = JSON.parse(diagnosticBytes)
assert(shaderEntry.includes(diagnostic.baseHash))
assert.equal(diagnostic.baseModules, modules.length)
assert.equal(Object.keys(diagnostic.programs).length,8)
assert(Object.keys(diagnostic.programs).every(key => !Object.hasOwn(programs,key)))
const diagnosticModules = modules.concat(diagnostic.modules)
const diagnosticPrograms = Object.values(diagnostic.programs)
assert.equal(diagnosticPrograms.filter(p=>p.separateSea).length,4)
const diagnosticRequired = textureRequirements(diagnosticPrograms)
for (const [key,maximum] of Object.entries(diagnosticRequired)) assert(maximum <= required[key])
for (const p of diagnosticPrograms)
  assert(diagnosticModules[p.vertex].includes('@vertex') && diagnosticModules[p.fragment].includes('@fragment'))
assert.deepEqual(required, textureRequirements(all))
// Both full ocean layouts carry one optional daylight pipeline in the
// same fragment module. Diagnostics always use their unmodified shaders.
const daylight = all.filter(p => p.daylightVariant)
assert.equal(daylight.length, 2)
assert.equal(daylight.filter(p => p.separateSea).length, 1)
for (const p of daylight) {
  assert.match(modules[p.fragment], /@id\(1\) override daylightSea: bool = false;/)
  assert(!modules[p.vertex].includes('daylightSea'))
}
assert(diagnosticPrograms.every(p => !p.daylightVariant && !diagnosticModules[p.fragment].includes('daylightSea')))
// The mirror fallback must leave both fragment layouts at their original
// texture budget. The island probe is already resident for wet ground.
for (const p of [...daylight, ...diagnosticPrograms]) {
  const sky = p.textures.find(t => t.name === 'islandSky')
  assert.equal(sky.visibility, 1)
  assert.equal(sky.samplerVisibility, 1)
  assert.equal(diagnosticModules[p.vertex].match(/textureSampleLevel\(img_islandSky,/g)?.length, 1)
}
// Only the fallback has to fit the guaranteed WebGPU defaults.
const portable = textureRequirements(all.filter((p) => !p.separateSea))
assert(portable.maxSampledTexturesPerShaderStage <= 16 && portable.maxSamplersPerShaderStage <= 16)
assert(all.some((p) => p.separateSea && p.textures.some((t) => t.name === 'chopMap')))
// The clear falls use a single lighting texel only after validating all
// four depth neighbors. Keep that distinct from the sea and scenery gathers.
const litPrograms = all.filter((p) => p.textures.some((t) => t.name === 'extraLight'))
// The submerged resolve also uses grit to break up the air volume.
// Identify the falling sheet by its scene lookup in both layouts.
const folds = litPrograms.filter((p) => /^fn fallScene\w*\(/m.test(modules[p.fragment]))
assert.equal(folds.length, 2)
assert.equal(folds.filter((p) => p.separateSea).length, 1)
for (const p of folds) {
  assert(p.textures.some((t) => t.name === 'grit'))
  const fragment = modules[p.fragment]
  const scene = fragment.match(/^fn fallScene\w*\(.*?^}/ms)?.[0]
  assert(scene)
  assert.equal(scene.match(/textureGather\(0, img_depth,/g)?.length, 1)
  for (const name of ['lightField', 'under', 'extraLight'])
    assert.equal(scene.split('textureSampleLevel(img_' + name + ',').length - 1, 1)
  assert(!fragment.includes('textureGather(0, img_extraLight,'))
}
// Each upper channel layout uses the existing bed resolve and moving
// pressure grid. Neither needs the volume of air below the waterfall.
const upper = litPrograms.filter(p => p.attributes.includes('stream') && p.attributes.includes('section'))
assert.equal(upper.length, 2)
assert.equal(upper.filter(p => p.separateSea).length, 1)
for (const p of upper) {
  assert(p.attributes.includes('channel'))
  for (const fn of ['riverHit', 'riverBeam', 'riverFocus', 'riverLens', 'riverTrace'])
    assert.match(modules[p.fragment], new RegExp(`^fn ${fn}\\w*\\(`, 'm'))
  for (const name of ['wavelets', 'under', 'depth', 'lightField', 'mirror'])
    assert(p.textures.some(t => t.name === name))
  assert.match(modules[p.vertex], /^fn wakeMotion\w*\(/m)
  assert.match(modules[p.fragment], /^fn waterByte\w*\(/m)
}
// Check both sea layouts and the scenery resolve independently.
const contactPrograms = litPrograms.filter((p) => !folds.includes(p) && !upper.includes(p))
assert.equal(contactPrograms.length, 3)
assert(contactPrograms.some((p) => p.separateSea))
assert(contactPrograms.some((p) => !p.separateSea))
for (const p of contactPrograms) {
  const fragment = modules[p.fragment]
  assert.match(fragment, /^fn throughPlunge\w*\(/m)
  // These are alternative branches in one compiled module. The handheld
  // path must return before the original four gathers and nine-tap loop.
  const phone = fragment.match(/^fn gatherPhone\w*\(.*?^}/ms)?.[0]
  const local = fragment.match(/^fn gatherLocal\w*\(.*?^}/ms)?.[0]
  assert(phone && local)
  const gathers = /textureGather\(0, img_extraLight, smp_extraLight,/g
  assert.equal(phone.match(gathers)?.length, 1)
  assert.equal(phone.match(/textureSampleLevel\(img_lightField,/g)?.length, 4)
  assert.equal(local.match(gathers)?.length, 4)
  assert.match(local.slice(0, local.search(gathers)), /phoneEffects.*?gatherPhone\w*\(.*?return /s)
  assert(!fragment.includes('textureSampleLevel(img_extraLight,'))
}
for (const p of all) {
  assert(modules[p.vertex].includes('@vertex') && modules[p.fragment].includes('@fragment'))
}
const pc = await readFile('dist/pc/index.html', 'utf8')
for (const entry of [page, pc, water, gpu]) {
  assert.deepEqual(
    [...entry.matchAll(/<script[^>]* src="([^"]+)"/g)].map((m) => m[1]),
    ['/' + gpuEntry],
  )
  assert.equal(entry.includes('data-pc'), entry === pc)
  assert.equal(entry.includes('data-study'), entry === water || entry === gpu)
  assert.equal(entry.includes('<base href="/">'), entry !== page)
}
for (const entry of [page, inlet, water, gpu, pc]) {
  assert.deepEqual(
    [...entry.matchAll(/id="(?:loading-)?version">([^<]+)</g)].map((m) => m[1]),
    [buildVersion, buildVersion],
  )
}
for (const ext of ['js', 'wasm']) {
  const name = extra.find((f) => f.startsWith('assets/basis_transcoder-') && f.endsWith('.' + ext))
  assert(name && gpuBundle.includes('/' + name))
  const src = await readFile('node_modules/three/examples/jsm/libs/basis/basis_transcoder.' + ext)
  assert(src.equals(await readFile('dist/' + name)), name)
}
assert.equal(extra.length, 12, 'unexpected public files')
const digest = createHash('sha256')
for (const f of shipped)
  digest.update(f + '\0').update(
    createHash('sha256')
      .update(await readFile('dist/' + f))
      .digest(),
  )
await bundleWorker()
const worker = await import('../.build/worker.mjs')
assert.equal(
  (await worker.default.fetch(new Request('https://anua-cove.jesf777.workers.dev/api/coast-walk'), {}))
    .status,
  404,
)
console.log(shipped.length, 'files verified. Static SHA-256', digest.digest('hex'))
