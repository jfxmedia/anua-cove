// Exercise the actual cove's scans and swell without a renderer or any spray input.
import { rockSpray } from '../src/spray.js'

import * as T from 'three'
import sharp from 'sharp'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import assert from 'node:assert/strict'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { assets, geology, scenery } from '../src/geometry.js'
import { setSwellField } from '../src/surf.js'
import { Swash } from '../src/swash.js'
import { placements, land } from '../src/coast.js'
setSwellField(await sharp('public/assets/swell.png').raw().toBuffer())
T.TextureLoader.prototype.loadAsync = async () => new T.Texture()
GLTFLoader.prototype.loadAsync = async function (path) {
  if (path.endsWith('traveler.glb')) return { scene: null }
  const b = await readFile('public/' + path)
  return this.parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), '')
}
const loaded = await assets(() => {})
await mkdir('docs/swim', { recursive: true })

for (const mobile of [false]) {
  const s = new Swash(mobile)
  const env = scenery(new T.Scene(), { multisample: { value: !mobile } }, loaded, s, [], mobile)
  const rocks = placements().rocks
  geology(env, rocks)
  s.flow.bake()
  s.installPool(mobile)
  const b = s.sand,
    m = b.model
  const spray = rockSpray(s, mobile),
    p = { x: -1, z: -1 }
  const cells = [
    [-1.69, 0.69],
    [-0.61, 0.33],
    [-2.73, 0.11],
    [-1.69, 0.23],
    [-1.69, -1.4],
  ]
  const probes = cells.map(([x, z]) => ({
    x,
    z,
    bed: land(x, z),
    j: b.index(x, z),
    i: Math.floor(((z + 12) * s.w) / 48) * s.w + Math.floor(((x + 24) * s.w) / 48),
  }))
  const ledger = [],
    sites = []
  for (let z = -6; z < 0; z += 0.0625)
    for (let x = -10; x < 9; x += 0.0625) {
      const rock = s.rocks.at(x, z)
      if (!rock || rock[1] < 0.115 || rock[1] > 0.31) continue
      sites.push({ x, z, top: rock[1], normal: 0, set: 0 })
    }
  let prev = 0,
    drained = 0
  for (let j = 0; j <= 32 * 30; j++) {
    const t = j / 30
    s.update(t)
    spray.step(t, p, () => {})
    if (j % 3) continue
    const q = {
      t,
      contacts: spray.contacts - prev,
      runoff: spray.drips - drained,
      ledge: s.level(-8.85, -2.45, t) - s.rocks.at(-8.85, -2.45)[1],
      volume: m.volume(),
      heights: probes.map(({ x, z, bed, i, j }) => [
        s.level(x, z, t) - bed,
        s.wet[i],
        s.film[i],
        j < 0 ? 0 : m.u[j],
        j < 0 ? 0 : m.v[j],
        j < 0 ? 0 : m.c[j],
      ]),
    }
    prev = spray.contacts
    drained = spray.drips
    if (t < 12 || (t > 14 && t < 24)) {
      let over = 0
      for (const a of sites)
        if (s.level(a.x, a.z, t) > a.top + 0.005) {
          a[t < 12 ? 'normal' : 'set']++
          over++
        }
      q.over = over
    }
    if (j % 15 === 0)
      console.log(t.toFixed(1), ...q.heights.map((z) => (z[0] * 100).toFixed(1)), q.over ?? '', spray.contacts)
    ledger.push(q)
  }
  const few = sites.filter((a) => !a.normal && a.set > 1)
  const interval = (a, c) => {
    const l = ledger.filter((e) => e.t > a && e.t <= c)
    return {
      start: a,
      end: c,
      contacts: l.reduce((s, k) => s + k.contacts, 0),
      runoff: l.reduce((s, k) => s + k.runoff, 0),
      peakLedgeDepth: Math.max(...l.map((k) => k.ledge)),
      peakSampleCount: Math.max(...l.map((k) => k.over || 0)),
    }
  }
  const calm = interval(2, 7),
    energetic = interval(17, 22)
  const report = {
    calm,
    energetic,
    cells,
    probes,
    ledger,
    raisedRockSamples: sites.length,
    onlyOvertoppedInSet: few.length,
    example: few[Math.floor(0.46 * few.length)],
    solve: b.stats,
    foamPatches: b.trails.emitted,
    channels: spray.ledges.length,
    slab: spray.ledges.filter((a) => Math.hypot(a.x + 9.27, a.z + 2.84) < 1.7).length,
  }
  console.log({
    calm,
    energetic,
    count: sites.length,
    special: few.length,
    example: report.example,
    solve: b.stats,
    foamPatches: b.trails.emitted,
    channels: spray.ledges.length,
    slab: spray.ledges.filter((a) => Math.hypot(a.x + 9.27, a.z + 2.84) < 1.7).length,
  })
  await writeFile(process.env.SWASH_REPORT || 'docs/swim/swash.json', JSON.stringify(report))
  assert(few.length > 0 && energetic.contacts > calm.contacts && energetic.runoff > 0)
  assert(b.stats.skipped === 0 && b.stats.infiltrated > 0 && b.trails.emitted > 0)
  assert(ledger.some((r) => r.heights[0][0] > 0.018 && r.heights[3][0] < 0.003))
  assert(ledger.some((r) => r.heights[2][0] < 0.001 && r.heights[2][1] > 0.65))
}
