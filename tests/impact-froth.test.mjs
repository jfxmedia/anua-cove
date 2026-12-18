import assert from 'node:assert/strict'
import test from 'node:test'
import { Scene } from 'three'
import { impactFroth } from '../src/impact-froth.js'
import { TidePool } from '../src/tide-pool.js'
import { sandBounds } from '../src/wave-layout.js'
import { rockSpray } from '../src/spray.js'

const hit = { x: 0, z: 0, y: 0.02, t: 2, power: 0.64, nx: 0, nz: 1, drift: 0.35, along: 0.1 }

test('small, uneven collisions carry froth with the dominant sheet and reject a dry or parallel flow', () => {
  const pool = new TidePool({ at: () => null }, false, sandBounds)
  const { w, v, depth } = pool.model
  const i = pool.index(-1, -0.38)
  const measure = (incoming, returning, backDepth) => {
    pool.reset()
    pool.time = 2
    depth.fill(0.06)
    depth[i + w] = backDepth
    pool.previousDepth.set(depth)
    pool.previousDepth[i] -= 0.008
    v[i - w] = incoming
    v[i + w] = returning
    pool.whitewater(1 / 30)
    return pool.strikes[0]
  }
  assert.equal(measure(0.52, 0.14, 0.06), undefined)
  assert.equal(measure(0.52, -0.14, 0.001), undefined)
  assert.equal(measure(0.04, -0.04, 0.06), undefined)
  const a = measure(0.52, -0.14, 0.06)
  assert(a.power > 0.4)
  assert(Math.abs(a.drift - 0.19) < 1e-6)
  assert(measure(0.52, -0.14, 0.025).drift > a.drift)
  assert(measure(0.14, -0.52, 0.06).drift < 0)
  pool.dispose()
})

test('eight moving foam folds share one draw with their beads and follow a sloped waterline', () => {
  const scene = new Scene()
  const froth = impactFroth(scene, {}, { level: (x, z, t) => 0.1 * x - 0.2 * z + 0.04 * t })
  const [mesh] = scene.children
  const { geometry: g } = mesh
  assert.equal(g.index.count / 3, 8 * (32 + 14 * 2))
  froth.begin(2)
  froth.burst(hit)
  froth.rock({ ...hit, x: 0.04, lift: 0.6, fade: 0.7, vx: 0, vz: 0.3 })
  froth.rock({ ...hit, x: 1, lift: 0.6, fade: 0.4, vx: 0, vz: 0.3 })
  froth.rock({ ...hit, x: 2, burst: true, fade: 0.7, vx: 0, vz: 0.3 })
  froth.begin(2.1)
  froth.draw(hit, { intersectsSphere: () => false })
  assert.equal(g.instanceCount, 0)
  froth.draw(hit)
  assert.equal(g.instanceCount, 2)
  const { origin, bed, impact } = g.attributes
  assert(Math.abs(origin.getX(0) + 0.01) < 1e-6)
  assert(Math.abs(origin.getZ(0) - 0.035) < 1e-6)
  assert(Math.abs(origin.getY(0) - 0.076) < 1e-6)
  assert(Math.abs(bed.getX(0) - 0.1) < 1e-6)
  assert(Math.abs(bed.getY(0) + 0.2) < 1e-6)
  assert(impact.getW(0) > 0 && impact.getW(1) < 0)
  froth.begin(2.46)
  froth.draw(hit)
  assert(!mesh.visible)
})

test('spray reads upstream momentum only through a wet, open neighbour', () => {
  const w = 16,
    n = w * 12,
    i = w * 5 + 8,
    j = i + w
  const data = new Uint8Array(4 * n),
    signal = new Uint8Array(4 * n)
  data.set([128, 255], 4 * i)
  signal[4 * i + 3] = 209
  signal[4 * j + 2] = 150
  const s = {
    w,
    pageSize: n,
    cells: [{ i, x: 0, z: 0, y: -0.14, fx: 1, fz: 0 }],
    rocks: { outlets: [] },
    flow: { map: { image: { data } }, distance: new Float32Array(n).fill(2) },
    advected: new Uint8Array(n).fill(1),
    velocityX: new Float32Array(n),
    velocityZ: new Float32Array(n),
    previousHeight: new Float32Array(n).fill(-0.2),
    surge: new Float32Array(n).fill(1),
    current: new Uint8Array(4 * n),
    contact: { signal },
    local: () => ({ index: () => i }),
    level: () => -0.045,
  }
  s.flow.distance[i] = 1
  s.velocityZ[i] = 0.12
  s.velocityZ[j] = -0.55
  const spray = rockSpray(s, false)
  const hits = []
  const tick = (t) =>
    spray.step(
      t,
      hit,
      () => {},
      (e) => hits.push(e),
    )
  tick(0)
  tick(0.1)
  assert.equal(hits.length, 0)
  s.previousHeight[j] = 0.04
  tick(0.2)
  assert.equal(hits.length, 1)
  assert(hits[0].wall)
  s.velocityZ[j] = 0.3
  tick(0.5)
  assert.equal(hits.length, 1)
})

test('froth is bounded, culled beyond the beach detail radius and cleared on rewind', () => {
  const scene = new Scene()
  const froth = impactFroth(scene, {}, { level: () => 0.05 })
  const g = scene.children[0].geometry
  froth.begin(2, hit)
  for (let i = 0; i < 24; i++) froth.burst({ ...hit, x: 8 + i })
  for (let i = 0; i < 55; i++) froth.burst({ ...hit, x: (i % 7) * 0.4, z: Math.floor(i / 7) * 0.4 })
  froth.draw(hit)
  assert.equal(g.instanceCount, 24)
  froth.draw({ x: 10, z: 0 })
  assert.equal(g.instanceCount, 0)
  froth.begin(1)
  froth.draw(hit)
  assert.equal(g.instanceCount, 0)
})

test('the last folds drain off newly exposed sand', () => {
  const scene = new Scene()
  const pool = { index: () => 0, model: { depth: [0] } }
  const froth = impactFroth(scene, {}, { level: () => 0, local: () => pool })
  froth.begin(2, hit)
  froth.burst(hit)
  froth.begin(2.25, hit)
  froth.draw(hit)
  assert(!scene.children[0].visible)
  pool.model.depth[0] = 0.01
  froth.draw(hit)
  assert(scene.children[0].visible)
})

test('the first fold leaves drifting patches inside wet cells without injecting more water', () => {
  const pool = new TidePool({ at: () => null }, false, sandBounds)
  const { w, v, c, depth } = pool.model
  const i = pool.index(-1, -0.38)
  pool.time = 1
  depth.fill(0.06)
  pool.previousDepth.set(depth)
  pool.previousDepth[i] -= 0.008
  v[i - w] = 0.41
  v[i + w] = -0.42
  c.fill(0.2)
  depth[i + 1] = 0
  const before = depth.slice()
  pool.whitewater(1 / 30)
  assert.deepEqual(depth, before)
  assert(pool.trails.live.length >= 2 && pool.trails.live.length <= 5)
  for (const a of pool.trails.live) assert(depth[Math.round(a.x) + w * Math.round(a.z)] > 0)
  const n = pool.trails.emitted
  v.fill(0)
  pool.whitewater(1 / 30)
  assert.equal(pool.trails.emitted, n)
  pool.reset()
  assert.equal(pool.trails.live.length, 0)
  pool.dispose()
})
