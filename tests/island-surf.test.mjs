import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { swellTest } from './swell-fixture.mjs'
import { clearWave, sendWave } from '../src/sets.js'
import { land } from '../src/coast.js'
import { coefficients, seaLevel } from '../src/surf.js'
import { Swash } from '../src/swash.js'
import { poolWeight } from '../src/tide-pool.js'
import { shoreSensors, sampleBand } from '../src/sound-field.js'
import { nearbySources, pageIndex, surveyIndex, layered, uploadPage } from '../src/shore-pages.js'
import { drawSamples } from '../src/startup.js'
import { tileIndex } from '../src/visibility.js'

// Trace the first sea-level crossing from offshore. Only the existing cove
// has a separate measured path with reflections from the pool and stream.
swellTest('outer surf arrives from sea to land at the exposed shores of the cove', () => {
  let checked = 0
  for (let i = 0; i < 360; i += 0.5) {
    const a = (i * Math.PI) / 180
    const dx = Math.sin(a),
      dz = Math.cos(a)
    // A ray starting on the mountain never crosses from sea to land.
    let r = 86
    if (land(dx * r, 19 + dz * r) > 0) continue
    for (; r > 0; r -= 0.15) if (land(dx * r, 19 + dz * r) > 0) break
    assert.ok(r > 0)
    const x = dx * r,
      z = 19 + dz * r
    // Leave room for the gradient probes inside the local 128 m atlas.
    if (Math.abs(x) > 62 || z > 81 || z < -42) continue
    const c = coefficients(x, z)
    assert.ok(c[11] > 0.8, 'missing breaker at angle ' + i)
    if (Math.abs(x) < 14 && z > -9 && z < 10) continue
    const fx = land(x + 0.6, z) - land(x - 0.6, z),
      fz = land(x, z + 0.6) - land(x, z - 0.6)
    const d = Math.hypot(fx, fz)
    const arrival = (l) => coefficients(x + (l * fx) / d, z + (l * fz) / d)[10]
    assert.ok(arrival(0.6) > arrival(-0.6) + 0.08, 'wave traveling away from beach at angle ' + i)
    checked++
  }
  assert.ok(checked > 400)
})
const stations = [
  [0, 64.83, 0, -1],
  [45, -17.9, 0, 1],
  [-41.41, 20, 1, 0],
  [30, -21.73, 0, 1],
  [-29, -25.68, 0, 1],
  [18, -12.91, 0, 1],
  [-18, -8.94, 0, 1],
]
swellTest(
  'irregular small rollers, a manual swell and different arrival times at seven outer shores',
  (ctx) => {
    ctx.after(clearWave)
    const peaks = new Set()
    for (const [x, z, dx, dz] of stations) {
      const c = coefficients(x, z)
      assert.ok(Math.abs(land(x, z)) < 0.02)
      assert.ok(c[10] > coefficients(x - 2 * dx, z - 2 * dz)[10])
      assert.ok(c[10] < coefficients(x + 2 * dx, z + 2 * dz)[10])
      let high = -1,
        low = 1,
        up = false
      const info = {},
        crests = []
      for (let i = 0; i < 2400; i++) {
        const y = seaLevel(c, i / 20, info)
        if (y > high) {
          high = y
        }
        low = Math.min(low, y)
        if (info.swell > 0.02 && !up) {
          crests.push(i)
          up = true
        }
        if (info.swell < 0.005) up = false
      }
      assert.ok(high > 0.08 && high < 0.19 && low < -0.05)
      // Sample player waves at different phases of the background swell.
      let surge = 0
      for (let launch = 4; launch < 120; launch += 13) {
        assert(sendWave(launch))
        for (let i = 0; i < 240; i++) surge = Math.max(surge, seaLevel(c, launch + i / 20))
      }
      clearWave()
      assert.ok(surge > 0.19)
      assert.ok(crests.length > 12)
      assert.ok(new Set(crests.slice(1).map((t, i) => t - crests[i])).size > 6)
      peaks.add(crests.join(','))
    }
    assert.equal(peaks.size, stations.length)
  },
)
function makeShore(fast) {
  const s = new Swash(true, true)
  s.flow.bake()
  s.contact.active.fill(1)
  s.installPool(true, fast)
  return s
}

swellTest('an observer on the new headland sees the break, run-up and draining sheet', () => {
  const s = makeShore(true)
  const player = { x: 45, z: -14.6 }
  const { model } = s.roaming
  let incoming = 0,
    outgoing = 0,
    foam = 0,
    runup = 0
  for (let frame = 0; frame < 150; frame++) {
    s.update(frame / 30, 12, player)
    const edge = s.roaming.index(player.x, -17.9)
    const sand = s.roaming.index(player.x, -17.3)
    assert.equal(s.roaming.weight[edge], 1)
    if (model.depth[edge] > 0.01) {
      incoming = Math.max(incoming, model.v[edge])
      outgoing = Math.max(outgoing, -model.v[edge])
      foam = Math.max(foam, model.c[edge])
    }
    runup = Math.max(runup, model.depth[sand])
  }
  assert(incoming > 0.3 && outgoing > 0.1)
  assert(foam > 0.1 && runup > 0.01)
})

swellTest('desktop roaming links high global site IDs and both surveys at a headland', () => {
  const s = new Swash(false, true)
  s.flow.bake()
  s.installPool(false)
  const pool = s.roaming
  let time = 5
  for (const [x, z] of [[0, 64.83], [-18, -4]]) {
    s.update(time += 0.05, 12, { x, z })
    assert(s.windowActive)
    let high = false, home = false, outer = false
    for (const [id, c] of s.cells.entries()) {
      if (c.basin && c.basin !== pool) continue
      const weight = poolWeight(c.x, c.z, pool.bounds)
      assert.equal(c.basin === pool, weight > 0)
      if (!weight) continue
      assert.equal(c.poolIndex, pool.index(c.x, c.z))
      if (id > 65535) high = true
      if (c.i < s.pageSize) home = true
      else outer = true
    }
    assert(x === 0 ? high : home && outer)
  }
})

swellTest('moving the active coast preserves buffer parity, surface height and offshore wetting', () => {
  const s = makeShore(true),
    ref = makeShore(false)
  assert.ok(s.kernel)
  const sensors = shoreSensors(s)
  for (const [x, z, dx, dz] of stations.slice(0, 3)) {
    const band = sensors.outer.find((b) => Math.hypot(b.x - x, b.z - z) < 4)
    assert.ok(band && band.fx * dx + band.fz * dz > 0.85)
  }
  let t = 19.7
  for (const [x, z] of [
    [0, 1],
    [0, 64.83],
    [0, 64.83],
    [45, -17.9],
    [45.5, -17.9],
    [45, -17.9],
    [18, -12.91],
    [-41.41, 20],
    [0, 1],
  ]) {
    t += 1 / 15
    const before = s.pool.stats.steps
    for (const m of [s, ref]) {
      m.bubbles(x, z, 0.73)
      m.update(t, 9.7, { x, z })
    }
    for (const [a, b] of [
      [s.data, ref.data],
      [s.current, ref.current],
      [s.contact.signal, ref.contact.signal],
      [s.contact.bytes, ref.contact.bytes],
    ])
      assert.equal(Buffer.compare(a, b), 0, 'native coast and JS fallback diverged at ' + x + ', ' + z)
    if (!s.sectors.cove) {
      assert.equal(s.pool.stats.steps, before)
      assert.ok(s.sectors.count < s.sectors.firstOuter / 2 && s.sectors.count > 0)
    }
    if (pageIndex(x, z)) {
      const i = surveyIndex(x, z, s.w, s.pages)
      const c = s.cells.find((c) => c.i === i)
      assert.ok(c)
      assert.equal(s.previousHeight[i], Math.fround(s.level(c.x, c.z, t)))
    }
  }
  const x = 0,
    z = 64.83,
    p = { x, z }
  const band = sensors.outer.find((b) => Math.hypot(b.x - x, b.z - z) < 4)
  const patch = s.cells.filter((c) => Math.abs(c.x) < 2 && c.z > 60 && c.y > 0.106 && c.y < 0.21)
  assert.ok(patch.length > 3)
  const start = patch.map((c) => s.wet[c.i])
  let broken = 0,
    retreat = 0,
    film = 0
  // Let the high part of the beach drain after a train of small rollers.
  // A receding film must expose sand while its pore water is still visible.
  for (let i = 0; i < 161; i++) {
    s.update(20.4 + i / 20, 9.7, p)
    sampleBand(band, s)
    broken = Math.max(broken, band.power)
    retreat = Math.max(retreat, band.wash)
    film = Math.max(film, ...patch.map((c) => s.film[c.i]))
  }
  assert.ok(broken > 0.1 && retreat > 0.045)
  assert.ok(patch.some((c, i) => s.wet[c.i] > start[i] && s.film[c.i] < film * 0.6))
})

swellTest(
  'every outer beach drives the same surf grid from the sea and packs its solved surface',
  (ctx) => {
    const s = makeShore(true)
    const b = s.roaming
    const { data, width } = s.atlas.image
    ctx.after(clearWave)
    for (let j = 0; j < stations.length; j++) {
      const [x, z, dx, dz] = stations[j]
      const t = 8 + j / 10
      if (j === 2) sendWave(t - 2)
      s.update(t, 12, { x, z })
      assert.ok(s.local(x, z) === b, `no surf grid at ${x},${z}`)
      const levels = b.bulkHeights(t).slice(0, b.mouth.length)
      const batch = b.bulkWaves(t)
      for (let k = 0; k < levels.length; k++) {
        const info = {}
        const height = seaLevel(b.mouth[k].coeff, t, info)
        assert.equal(levels[k], batch[3 * k])
        assert.equal(levels[k], height)
        assert.equal(batch[3 * k + 1], info.rate)
        assert.equal(batch[3 * k + 2], info.swell)
      }
      assert(b.mouth.some((a) => a.nx * dx + a.nz * dz > 0.8))
      assert(b.mouth.every((a) => b.weight[a.i] < 1 && b.model.bed[a.i] < -0.04))
      const i = b.index(x - dx, z - dz)
      assert.equal(b.weight[i], 1)
      const px = b.bounds.left + ((i % b.w) + 0.5) * b.dx
      const pz = b.bounds.south + (Math.floor(i / b.w) + 0.5) * b.dx
      const at = 4 * ((4 * s.pool.h + Math.floor(i / b.w)) * width + (i % b.w))
      const packed = (256 * data[at] + data[at + 1]) / 32768 - 1
      assert(Math.abs(packed - s.level(px, pz, t)) < 0.00002)
      assert(Math.abs(data[at + 4 * b.w] / 510 - b.crest[i]) < 0.001)
      assert.equal(data[at + 4 * b.w + 2], Math.round(255 * b.breaking[i]))
    }
    s.update(9, 12, { x: 0, z: 0 })
    assert.equal(s.windowActive, false)
    assert(!s.cells.some((c) => c.basin === b))
  },
)

test('first texture upload includes both shores and later uploads only include active layers', () => {
  const texture = layered(new Uint8Array(64), 2, 8, 4)
  uploadPage(texture, { cove: true, outer: false }, 2)
  assert.equal(texture.layerUpdates.size, 0)
  texture.onUpdate()
  uploadPage(texture, { cove: false, outer: true }, 2)
  assert.deepEqual([...texture.layerUpdates], [1, 3])
  texture.clearLayerUpdates()
  uploadPage(texture, { cove: true, outer: false }, 2)
  assert.deepEqual([...texture.layerUpdates], [0, 2])
})

test('resident index spans and the portable fallback select exactly the same triangles', () => {
  for (const bits of [16, 32]) {
    const g = new T.PlaneGeometry(10, 8, 35, 24).rotateX(-Math.PI / 2).rotateZ(0.21)
    if (bits === 32) g.setIndex(new T.BufferAttribute(new Uint32Array(g.index.array), 1))
    const fallback = tileIndex(g.clone(), 0.7)
    const mesh = new T.Mesh(g)
    const resident = tileIndex(g, 0.7, undefined, mesh)
    const left = { intersectsBox: (b) => b.max.x < 0 }
    const back = { intersectsBox: (b) => b.max.z < 0 }
    const none = { intersectsBox: () => false }
    for (const args of [[null], [none], [left, 2], [left, 1, back], [back], [left]]) {
      const expected = fallback.select(...args)
      resident.select(...args)
      const actual = []
      for (let j = 0; j < mesh._multiDrawCount; j++) {
        const start = mesh._multiDrawStarts[j] / g.index.array.BYTES_PER_ELEMENT
        actual.push(...g.index.array.subarray(start, start + mesh._multiDrawCounts[j]))
      }
      assert.deepEqual(actual, Array.from(expected.index.array.subarray(0, expected.drawRange.count)))
      const state = () => [
        mesh._multiDrawCount,
        mesh._multiDrawStarts[0],
        mesh._multiDrawCounts[0],
        g.drawRange.count,
      ]
      const initial = state()
      assert.throws(
        () =>
          drawSamples(
            {
              setRenderTarget() {},
              render() {
                assert.deepEqual(state(), [1, 0, 3, 3])
                throw Error('test interrupted')
              },
            },
            mesh,
            new T.Camera(),
            null,
          ),
        /test interrupted/,
      )
      assert.deepEqual(state(), initial)
    }
  }
})

test('only nearby spray sources are visited and ledge storage clears on leaving', () => {
  const sites = [
    { x: -17, z: 3 },
    { x: 1, z: 1 },
    { x: 11, z: 4 },
    { x: 18, z: 3 },
    { x: 41, z: 5 },
  ]
  const gone = []
  const find = nearbySources(sites, 10, (site) => gone.push(site))
  for (const p of [
    { x: 0, z: 0 },
    { x: 3.9, z: 2 },
    { x: 8, z: 3 },
    { x: 41, z: 4 },
    { x: -19, z: 1 },
  ]) {
    const near = (s) => Math.abs(s.x - p.x) <= 10 && Math.abs(s.z - p.z) <= 10
    assert.deepEqual(find(p).filter(near), sites.filter(near))
  }
  assert.ok(gone.includes(sites[2]))
})

swellTest('sleeping shores retain the latest foam across odd and even buffer swaps', () => {
  const home = { x: -2.68, z: 0.85 }
  const lee = { x: 0, z: 64.83 }
  for (const fast of [true, false]) {
    const s = makeShore(fast)
    if (fast) {
      assert.equal(s.cells.find((c) => c.blend !== 1).wave.buffer, s.foam.buffer)
      assert.notEqual(s.cells.find((c) => c.blend === 1).wave.buffer, s.foam.buffer)
    }
    function visit(extra) {
      s.reset()
      for (let i = 0; i <= 20; i++) s.update(18 + 0.05 * i, 12, home)
      const foam = s.foam.slice(0, s.pageSize)
      assert(foam.some((x) => x > 0))
      s.update(19.01, 12, lee)
      if (extra) s.update(19.05, 12, lee)
      s.update(19.1, 12, lee)
      assert(s.foam.subarray(0, s.pageSize).every((x, i) => x === foam[i]))
      s.update(19.15, 12, home)
      return s.data.slice(0, 4 * s.pageSize).filter((_, i) => i % 4 === 1)
    }
    assert.equal(Buffer.compare(visit(true), visit(false)), 0)
  }
})

swellTest('only missed survey intervals drain sleeping cove and outer foam before transport', () => {
  const s = makeShore(true)
  s.setParticles(false)
  const both = { x: 31.9, z: -14 }
  const west = { x: -5, z: 0 }
  const east = { x: 32.2, z: -14 }
  const home = surveyIndex(-5.67, -2.02, s.w, 2)
  const outer = surveyIndex(45, -17.9, s.w, 2)
  const at = (time, player) => s.update(time, 8.5, player)
  const drain = (x, dt) => Math.fround(x * Math.exp(-dt / 1.17))
  assert(s.advected[home] && s.advected[outer])
  for (const [sleep, idle, live] of [[east, home, outer], [west, outer, home]]) {
    s.reset()
    at(1, both)
    s.foam[idle] = 0.75
    at(1.05, sleep)
    at(2, sleep)
    assert.equal(s.foam[idle], 0.75)
    s.foam[live] = 0.5
    // The resumed solve itself already charges 3 s. Its source buffer
    // (now nextFoam) owes only the first second of the absence.
    at(5, both)
    assert.equal(s.nextFoam[idle], drain(0.75, 1))
    assert.equal(s.nextFoam[live], 0.5)
    s.foam[idle] = 0.75
    at(5.05, sleep)
    at(20, sleep)
    s.depositFoam(idle, 1)
    const old = drain(0.75, 15)
    const mixed = Math.fround(old + (1 - old) * 0.39)
    assert.equal(s.foam[idle], mixed)
    at(20, sleep)
    at(20.25, sleep)
    at(20.30, both)
    assert.equal(s.nextFoam[idle], drain(mixed, 0.25))
  }
  // The first splash after a seek must not inherit the old block clock.
  s.reset()
  s.depositFoam(home, 1)
  at(1, both)
  assert.equal(s.nextFoam[home], Math.fround(0.39))
  // A drop can also precede the first survey of a distant shore.
  // Its clock starts with the world, even when that shore starts asleep.
  s.reset()
  s.depositFoam(outer, 1)
  at(12, west)
  at(15, west)
  at(15.05, both)
  assert.equal(s.nextFoam[outer], drain(Math.fround(0.39), 3))
})
