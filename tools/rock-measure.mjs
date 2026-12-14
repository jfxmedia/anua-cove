// Exercise the actual cove's scans and swell without a renderer or any spray input.
import * as T from 'three'
import sharp from 'sharp'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import assert from 'node:assert/strict'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { assets, geology, scenery } from '../src/geometry.js'
import { setSwellField } from '../src/surf.js'
import { Swash } from '../src/swash.js'
import { placements } from '../src/coast.js'
setSwellField(await sharp('public/assets/swell.png').raw().toBuffer())
T.TextureLoader.prototype.loadAsync = async () => new T.Texture()
GLTFLoader.prototype.loadAsync = async function (path) {
  if (path.endsWith('traveler.glb')) return { scene: null }
  const b = await readFile('public/' + path)
  return this.parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), '')
}
const loaded = await assets(() => {})
await mkdir('docs/wavelets', { recursive: true })
const reports = []
for (const mobile of [true, false]) {
  const s = new Swash(mobile)
  const env = scenery(new T.Scene(), { multisample: { value: !mobile } }, loaded, s, [], mobile)
  const rocks = placements().rocks
  geology(env, rocks)
  s.flow.bake()
  const { w, h, dose, active } = s.contact
  const candidates = s.cells.filter(
    ({ x, z, i }) => x >= -9 && x < -4.5 && z > -4 && z < -0.7 && active[i] && s.flow.distance[i] <= 1,
  )
  assert(candidates.length > 0)
  // Track cells at the 25 cm band on the two rocks visible at start=wash.
  const samples = candidates.map(({ x, z, i }) => ({
    x,
    z,
    i,
    k: 2 * (i + 2 * w * h),
    crests: 0,
    coated: false,
    firstPore: 0,
    lastPore: 0,
    exposed: 0,
    series: [],
  }))
  for (let j = 0; j <= 320; j++) {
    const t = j / 20
    s.update(t, 9.8)
    for (const a of samples) {
      const pore = dose[a.k],
        film = dose[a.k + 1]
      assert(Number.isFinite(pore) && pore >= 0 && pore <= 1 && film >= 0 && film <= 1)
      if (film > 0.62 && !a.coated) {
        a.crests++
        a.coated = true
        if (a.crests === 1) a.firstPore = pore
        a.lastPore = pore
      }
      if (film < 0.18) {
        a.coated = false
        if (pore > 0.5) a.exposed++
      }
      if (j % 5 === 0) a.series.push([t, +pore.toFixed(4), +film.toFixed(4)])
    }
  }
  const repeated = samples.filter((a) => a.crests >= 2)
  const exposed = repeated.filter((a) => a.exposed > 0)
  assert(exposed.length > 0)
  // Use the middle of the exposed group in scanline order.
  const sample = exposed[Math.floor(exposed.length / 2)]
  const report = {
    quality: mobile ? 'Mobile' : 'High',
    seconds: 16,
    heightMetres: 0.25,
    contactCells: samples.length,
    coatedAtLeastTwice: repeated.length,
    retainedAfterFilmDrained: exposed.length,
    sample: {
      x: sample.x,
      z: sample.z,
      coatings: sample.crests,
      firstPore: sample.firstPore,
      lastPore: sample.lastPore,
      fields: ['seconds', 'saturation', 'film'],
      series: sample.series,
    },
  }
  console.log(
    report.quality,
    report.contactCells,
    report.coatedAtLeastTwice,
    report.retainedAfterFilmDrained,
    sample.x,
    sample.z,
    sample.crests,
    sample.firstPore,
    sample.lastPore,
  )
  reports.push(report)
}
await writeFile('docs/wavelets/soaking.json', JSON.stringify(reports, null, 2) + '\n')
await writeFile(
  'docs/wavelets/trace.js',
  'const absorption = ' + JSON.stringify(reports[1].sample.series) + '\n',
)
