import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { land } from '../src/coast.js'
import { creekStones } from '../src/creek-banks.js'
import { creekRows, creekWater } from '../src/creek-water.js'
import { creekAt, falls, fallsView, pool } from '../src/jungle-creek.js'
import { rockRafts, raftCapacity } from '../src/rock-rafts.js'

// Match the real creekStones registration in geometry.js, including the
// normalized GLB transforms and the lower-detail contact meshes.
const colliders = [], meshes = {}, loader = new GLTFLoader()
for (const name of ['tor', 'granite', 'shard', 'reef', 'pebble']) {
  for (const id of [name, name + '-lo']) {
    const bytes = await readFile('public/assets/' + id + '.glb')
    const { scene } = await loader.parseAsync(Uint8Array.from(bytes).buffer, '')
    const g = scene.children[0].geometry
    g.computeBoundingBox()
    const center = g.boundingBox.getCenter(new Vector3())
    const size = g.boundingBox.getSize(new Vector3())
    const scale = 1 / Math.max(size.x, size.z)
    g.translate(-center.x, -g.boundingBox.min.y, -center.z).scale(scale, scale, scale)
    meshes[id] = g
  }
}
creekStones({ meshes, colliders, material: id => id, batch() {},
  add: geometry => ({ geometry, userData: {} }) })
const player = { x: fallsView[0], z: fallsView[1], colliders }
const rocks = colliders.filter(o => o.creek && o.shape)

function touches(a) {
  // Sample the conservative 85% footprint in 12 directions. Require an
  // actual ray hit at the moving pool's waterline, not its anchor or bbox.
  for (let i = 0; i < 12; i++) {
    const theta = a.angle + i * Math.PI / 6
    const dx = Math.cos(theta), dz = Math.sin(theta)
    const reach = .85 * a.radius / Math.sqrt(Math.cos(theta - a.angle) ** 2 / a.aspect +
      Math.sin(theta - a.angle) ** 2 * a.aspect)
    for (const o of rocks) {
      const { min, max } = o.shape.bounds
      if (a.x + reach < min.x || a.x - reach > max.x || a.z + reach < min.z || a.z - reach > max.z) continue
      if (o.shape.face(a.x, a.z, dx, dz, a.y, reach) <= reach) return true
    }
  }
  return false
}

function realCreek() {
  const image = { width: 516, height: creekRows, data: new Uint8Array(516 * creekRows * 4) }
  return creekWater({ image, userData: { updateRects: new Map() } }, 413993)
}

test('falls and ribbon entry points yield connected bubble groups against real boulder triangles', ctx => {
  const creek = realCreek()
  const rafts = rockRafts(creek)
  rafts.prepare(colliders)
  const summaries = []
  for (const start of [8.2, 150]) {
    let count = 0, touchFrames = 0, area = 0, maxTravel = 0, peak = 0, sustained = 0
    let earlier = new Map(), contact = new Map(), moves = 0
    const timings = []
    for (let frame = 0; frame < 7 * 60; frame++) {
      const t = start + frame / 60
      creek.advance(t, player)
      const before = performance.now()
      const active = rafts.step(t, player)
      timings.push(performance.now() - before)
      const next = new Map(), touched = new Map()
      assert(active.length <= raftCapacity)
      peak = Math.max(peak, active.length)
      for (const a of active) {
        assert(a.alpha > 0 && a.alpha <= 1 && a.air > 0 && a.air <= 1)
        assert(a.radius > 0 && a.radius <= .13 + .001)
        assert(a.y > land(a.x, a.z) && Math.abs(a.y - creek.level(a.x, a.z, falls.y)) < 1e-7)
        assert(!rocks.some(o => o.shape.height(a.x, a.z) >= a.y))
        assert(a.x < falls.x && creekAt(a.x, a.z).level === falls.y)
        assert(a.seed >= 0 && a.seed <= 1)
        const prior = earlier.get(a.seed)
        if (prior) {
          const travel = Math.hypot(a.x - prior.x, a.z - prior.z)
          maxTravel = Math.max(maxTravel, travel)
          if (travel > .0004) moves++
        }
        const onStone = touches(a)
        if (onStone) {
          const hold = 1 + (contact.get(a.seed) ?? 0)
          touchFrames++
          touched.set(a.seed, hold)
          sustained = Math.max(sustained, hold)
        }
        next.set(a.seed, { x: a.x, z: a.z })
        area += a.area
        count++
      }
      earlier = next
      contact = touched
    }
    timings.sort((a, b) => a - b)
    const summary = { ...rafts.stats, peak, maxTravel, moves, sustainedSeconds: sustained / 60,
      contacts: touchFrames, samples: count, contactFraction: touchFrames / count, area,
      p95Ms: timings[Math.floor(.95 * timings.length)] }
    ctx.diagnostic(JSON.stringify(summary))
    assert(rafts.stats.sites >= 4)
    assert(touchFrames > count * .12 && sustained / 60 > .35)
    assert(maxTravel < .045, 'no teleport when a parcel splits, drifts or joins')
    assert(moves > 300 && rafts.stats.released > 0)
    summaries.push(summary)
  }
  assert(summaries[0].split > 0 && summaries[0].merged > 0)
  assert(summaries[0].area > summaries[1].area * 1.5)
})

test('geometry selection, repeated calls, remote sleeping and resetting are deterministic', () => {
  const creek = realCreek(), rafts = rockRafts(creek)
  const snap = arr => arr.map(a => [a.x, a.y, a.z, a.alpha, a.radius, a.air])
  assert.deepEqual(rafts.step(8.2, { ...player, colliders: [] }), [])
  rafts.prepare(colliders)
  assert(rafts.stats.sites >= 4)
  const a = snap(rafts.step(8.2, player))
  assert(a.length > 0)
  rafts.prepare(colliders)
  assert.deepEqual(snap(rafts.step(8.2, player)), a)
  assert.deepEqual(snap(rafts.step(8.2, player)), a)
  assert.deepEqual(rafts.step(8.3, { ...player, x: pool.x - 18 }), [])
  rafts.reset()
  assert.deepEqual(snap(rafts.step(8.2, player)), a)
  const b = rockRafts(creek)
  for (let f = 1; f <= 120; f++) {
    const t = 8.2 + f / 60
    const fast = rafts.step(t, player)
    if (!(f % 2)) assert.deepEqual(snap(fast), snap(b.step(t, player)))
    if (f === 1) b.step(8.2, player)
  }
})

test('only nearby entries shear trapped foam, without spawning more', () => {
  const creek = realCreek(), rafts = rockRafts(creek)
  const [a] = rafts.step(8.2, player)
  const before = { ...rafts.stats }
  rafts.splash(a.x - 1, a.z, 1)
  assert.deepEqual(rafts.stats, before)
  rafts.splash(a.x - .03, a.z, 1)
  assert(rafts.stats.released > 0)
  assert.equal(rafts.stats.emitted, before.emitted)
  const next = rafts.step(8.3, player).find(b => b.seed === a.seed)
  assert(next?.released)
})
