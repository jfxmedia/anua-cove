import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { ledgeWall, sprayHitsRock } from '../src/falls-rock.js'
import { land } from '../src/coast.js'
import { creekStones } from '../src/creek-banks.js'
import { creekRows, creekWater } from '../src/creek-water.js'
import { creekAt, falls, fallsView, pool } from '../src/jungle-creek.js'
import { rockRafts, raftCapacity } from '../src/rock-rafts.js'

// Match the real creekStones registration in geometry.js, including the
// normalized GLB transforms and the lower-detail contact meshes.
const colliders = [],
  meshes = {},
  loader = new GLTFLoader()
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
creekStones({
  meshes,
  colliders,
  material: (id) => id,
  batch() {},
  add: (geometry) => ({ geometry, userData: {} }),
})
const player = { x: fallsView[0], z: fallsView[1], colliders }
const rocks = colliders.filter((o) => o.creek && o.shape)

const toe = rocks.filter((o) => o.cascade)
const banks = rocks.filter((o) => !o.cascade)

function touches(a, targets) {
  // Sample the conservative 85% footprint in 12 directions. Require an
  // actual ray hit at the moving pool's waterline, not its anchor or bbox.
  for (let i = 0; i < 12; i++) {
    const theta = (i * Math.PI) / 6
    const dx = Math.cos(theta),
      dz = Math.sin(theta)
    const reach = 0.85 * a.radius
    for (const o of targets) {
      const { min, max } = o.shape.bounds
      if (a.x + reach < min.x || a.x - reach > max.x || a.z + reach < min.z || a.z - reach > max.z)
        continue
      if (o.shape.face(a.x, a.z, dx, dz, a.y, reach) <= reach) return true
    }
  }
  return false
}

function realCreek() {
  const image = { width: 516, height: creekRows, data: new Uint8Array(516 * creekRows * 4) }
  return creekWater({ image, userData: { updateRects: new Map() } }, 413993)
}

test('falls and ribbon entry points yield connected bubble groups against the waterfall ledge only, never the outer boulders', (ctx) => {
  const creek = realCreek()
  const rafts = rockRafts(creek)
  rafts.prepare(colliders)
  const summaries = []
  for (const start of [8.2, 150]) {
    let count = 0,
      touchFrames = 0,
      triangleChecks = 0,
      area = 0,
      maxTravel = 0,
      peak = 0,
      sustained = 0
    let earlier = new Map(),
      contact = new Map(),
      moves = 0
    const timings = []
    for (let frame = 0; frame < 7 * 60; frame++) {
      const t = start + frame / 60
      creek.advance(t, player)
      const before = performance.now()
      const active = rafts.step(t, player)
      timings.push(performance.now() - before)
      const next = new Map(),
        touched = new Map()
      assert(active.length <= raftCapacity)
      peak = Math.max(peak, active.length)
      for (const a of active) {
        assert(a.alpha > 0 && a.alpha <= 1 && a.pack >= 0 && a.pack <= 1)
        assert(a.radius > 0 && a.radius <= 0.0092)
        assert(a.y > land(a.x, a.z) && Math.abs(a.y - creek.level(a.x, a.z, falls.y)) < 1e-7)
        // An overhead lip may be higher than the bubble without
        // enclosing it. Check the actual cross section at bubble height.
        assert(!sprayHitsRock(a.x, a.y, a.z))
        assert(!banks.some((o) => o.shape.height(a.x, a.z) >= a.y))
        assert(!touches(a, banks), 'no contact with the other pool boulders')
        const support = {}
        const gap = ledgeWall(1, a.y, a.z, support) - a.x
        assert(support.block && gap >= 0 && gap <= 0.32)
        if (!a.released) assert(gap < 0.055, 'held cap must stay at the waterfall toe')
        assert(a.x < falls.x && creekAt(a.x, a.z).level === falls.y)
        assert(a.seed >= 0 && a.seed <= 1)
        const prior = earlier.get(a.seed)
        if (prior) {
          const travel = Math.hypot(a.x - prior.x, a.z - prior.z)
          maxTravel = Math.max(maxTravel, travel)
          if (travel > 0.0004) moves++
        }
        const onStone = !a.released && gap <= 0.85 * a.radius
        // Independently cross-check the analytic face against the large
        // triangle mesh without casting twelve expensive rays for every cap.
        if (onStone && count % 173 === 0 && touches(a, toe)) triangleChecks++
        if (onStone) {
          const hold = 1 + (contact.get(a.seed) ?? 0)
          touchFrames++
          touched.set(a.seed, hold)
          sustained = Math.max(sustained, hold)
        }
        next.set(a.seed, { x: a.x, z: a.z })
        area += a.radius ** 2
        count++
      }
      earlier = next
      contact = touched
    }
    timings.sort((a, b) => a - b)
    const summary = {
      ...rafts.stats,
      peak,
      maxTravel,
      moves,
      sustainedSeconds: sustained / 60,
      triangleChecks,
      contacts: touchFrames,
      samples: count,
      contactFraction: touchFrames / count,
      area,
      p95Ms: timings[Math.floor(0.95 * timings.length)],
    }
    ctx.diagnostic(JSON.stringify(summary))
    assert(rafts.stats.sites >= 4)
    assert(triangleChecks > 8)
    assert(touchFrames > count * 0.12 && sustained / 60 > 0.35)
    assert(maxTravel < 0.045, 'no teleport when a parcel splits, drifts or joins')
    assert(moves > 300 && rafts.stats.released > 0)
    summaries.push(summary)
  }
  assert(summaries[0].paired > 0 && summaries[0].burst > 0)
  assert(summaries[0].area > summaries[1].area * 1.5)
})

test('geometry selection, repeated calls, remote sleeping and resetting are deterministic', () => {
  const creek = realCreek(),
    rafts = rockRafts(creek)
  creek.advance(8.2, player)
  const snap = (arr) => arr.map((a) => [a.x, a.y, a.z, a.alpha, a.radius, a.pack, a.pop])
  assert.deepEqual(rafts.step(8.2, { ...player, colliders: [] }), [])
  const withoutFalls = { ...player, colliders: player.colliders.filter((o) => !o.cascade) }
  assert.deepEqual(rafts.step(8.2, withoutFalls), [])
  assert.equal(rafts.stats.sites, 0)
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

test('a trapped cap tears open over one tick while neighbouring bubbles survive', () => {
  const creek = realCreek()
  creek.advance(8.2, player)
  const rafts = rockRafts({ ...creek, level: () => falls.y, jetDrift: () => false })
  rafts.step(8.2, player)
  for (let i = 1; i <= 100; i++) {
    const t = 8.2 + i / 20
    const opening = rafts.step(t + 1 / 60, player).find(a => !a.released && a.pop > 0)
    if (!opening) continue
    const seed = opening.seed
    assert(Math.abs(opening.pop - 1 / 3) < 1e-6)
    const torn = rafts.step(t + 2 / 60, player).find(a => a.seed === seed)
    assert(Math.abs(torn.pop - 2 / 3) < 1e-6)
    const next = rafts.step(t + 1 / 20, player)
    assert(!next.some(a => a.seed === seed))
    assert(next.some(a => !a.released && a.pop === 0))
    return
  }
  assert.fail('expected a rupture on the sheltered wall')
})

test('flow against the same rock drains exposed films faster without creating bubbles', () => {
  const creek = realCreek()
  creek.advance(8.2, player)
  function pulse(speed) {
    const rafts = rockRafts({
      ...creek,
      level: () => falls.y,
      jetDrift(x, z, out) {
        out.x = speed
        out.z = 0
        return true
      },
    })
    for (let i = 0; i <= 15; i++) rafts.step(8.2 + i / 20, player)
    return rafts.stats
  }
  const quiet = pulse(0), flowing = pulse(0.21)
  assert.equal(flowing.emitted, quiet.emitted)
  assert(flowing.burst > quiet.burst)
})

test('only nearby entries shear trapped foam, without spawning more', () => {
  const creek = realCreek(),
    rafts = rockRafts(creek)
  creek.advance(8.2, player)
  const a = rafts.step(8.2, player).find((b) => !b.released)
  const before = { ...rafts.stats }
  rafts.splash(a.x - 1, a.z, 1)
  assert.deepEqual(rafts.stats, before)
  rafts.splash(a.x - 0.03, a.z, 1)
  assert(rafts.stats.released > 0)
  assert.equal(rafts.stats.emitted, before.emitted)
  const next = rafts.step(8.3, player).find((b) => b.seed === a.seed)
  assert(next?.released)
})

test('no jet, no foam, and neighboring caps deform rather than spin as a textured unit', () => {
  const creek = realCreek()
  creek.advance(8.2, player)
  const remote = rockRafts({
    ...creek,
    cascade: { strikes: creek.cascade.strikes.map((e) => ({ ...e, x: pool.x })) },
  })
  assert.equal(remote.step(8.2, player).length, 0)
  const absent = rockRafts({ ...creek, cascade: { strikes: [] } })
  assert.equal(absent.step(8.2, player).length, 0)
  assert.equal(absent.step(8.35, player).length, 0)
  const rafts = rockRafts(creek)
  const a = rafts.step(8.2, player).map((q) => ({ ...q }))
  const nearPairs = []
  const distance = (p, q) => Math.hypot(p.x - q.x, p.z - q.z)
  for (let i = 0; i < a.length; i++) {
    const p = a[i]
    for (let j = 0; j < i; j++) {
      const q = a[j],
        d = distance(p, q)
      if (d < 0.014) nearPairs.push([p.seed, q.seed, d])
    }
  }
  for (let i = 1; i <= 6; i++) rafts.step(8.2 + i * 0.05, player)
  const later = new Map(rafts.step(8.5, player).map((q) => [q.seed, q]))
  let compared = 0,
    changed = 0
  for (const [i, j, d] of nearPairs) {
    const p = later.get(i),
      q = later.get(j)
    if (!p || !q) continue
    compared++
    if (Math.abs(distance(p, q) - d) > 0.001) changed++
  }
  assert(compared > 25 && changed > compared * 0.3)
  for (let i = 1; i <= 160; i++) rafts.step(8.5 + i * 0.05, player)
  assert.equal(rafts.stats.live, 0, 'no perpetual bubble loop after supply stops')
})

test('moving a plunge strike changes the receiving face; projecting rock screens the recess', () => {
  const creek = realCreek()
  creek.advance(8.2, player)
  function at(x, z) {
    const strike = { x, z, i: 492, stage: 2, speed: 3, rough: 0.3, volume: 0.01 }
    assert(!sprayHitsRock(x, falls.y, z))
    const rafts = rockRafts({ ...creek, cascade: { strikes: [strike] } })
    const active = rafts.step(8.2, player)
    assert(active.length > 20)
    for (const p of active) {
      const wall = (offset) => ledgeWall(1, falls.y, p.z + offset)
      const slope = (wall(0.004) - wall(-0.004)) / 0.008
      assert(wall(0) - x + slope * (z - p.z) > 0, 'new bubble was born on a back-facing wall')
      for (let k = 1; k < 10; k++) {
        assert(
          !sprayHitsRock(p.x + ((x - p.x) * k) / 10, falls.y, p.z + ((z - p.z) * k) / 10),
          'a ridge blocked this path',
        )
      }
    }
    return active
  }
  assert(at(13.64, 21.75).every((p) => p.z < falls.z))
  assert(at(13.64, 22.25).every((p) => p.z > falls.z))
  assert(at(14.36, 22.35).every((p) => p.z > 22.29 && p.z < 22.41))
})
