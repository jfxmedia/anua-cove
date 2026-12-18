import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Scene } from 'three'
import { seaHaze } from '../src/sea-haze.js'
import { rockSpray } from '../src/spray.js'
import { FoamTrails } from '../src/foam-trails.js'
import { TidePool } from '../src/tide-pool.js'
import { sandBounds } from '../src/wave-layout.js'

test('a patch stretches along the current gradient and relaxes when the strain stops', () => {
  const trails = new FoamTrails(7, 7, 0.1, false)
  const model = {
    n: 49,
    depth: new Float32Array(49).fill(0.04),
    c: new Float32Array(49).fill(0.5),
    u: new Float32Array(49),
    v: new Float32Array(49),
  }
  const pool = { model, weight: new Float32Array(49) }
  const patch = { x: 3, z: 3, radius: 2, sx: 0, sz: 0, age: 0, life: 3 }
  trails.live.push(patch)
  model.u[23] = model.v[17] = -0.24
  model.u[25] = model.v[31] = 0.24
  trails.advance(pool, 1 / 60)
  assert.equal(patch.sx, 0) // Isotropic expansion has no preferred direction.
  model.v.fill(0)
  for (let j = 0; j < 20; j++) trails.advance(pool, 1 / 60)
  const bytes = new Uint8Array(4 * 21 * 28)
  trails.paint(bytes)
  const at = 4 * (21 * 17 + 10)
  assert(bytes[at + 8] > bytes[at + 8 * 21])
  model.u.fill(0)
  for (let j = 0; j < 60; j++) trails.advance(pool, 1 / 60)
  assert(patch.sx < 0.02 && patch.sz === 0)
  assert.equal(trails.live.length, 1)
})

test('foam drains and has opposing rim slopes without changing coverage, even on overlap', () => {
  const trails = new FoamTrails(7, 7, 0.1, false)
  const bytes = new Uint8Array(4 * 21 * 28)
  const cell = (x, z) => 4 * (21 * (17 + z) + 10 + x)
  const i = cell(0, 0)
  const raft = { x: 3, z: 3, radius: 2, age: 0, life: 2, strength: 0.8 }
  trails.live.push(raft)
  bytes[3] = 137
  trails.paint(bytes)
  assert.equal(bytes[i], 204)
  assert.equal(bytes[i + 1], 204)
  assert(bytes[cell(1, 0) + 2] > bytes[cell(-1, 0) + 2])
  assert(bytes[cell(0, 1) + 3] > bytes[cell(0, -1) + 3])
  raft.age = 1.2
  trails.paint(bytes)
  assert.equal(bytes[i], 204)
  assert.equal(bytes[i + 1], 0)
  for (let j = 0; j < 24; j++) trails.live.push({ ...raft, age: 0 })
  trails.paint(bytes)
  assert.equal(bytes[i], 255)
  assert.equal(bytes[i + 1], 51)
  for (let j = 4 * 21 * 7; j < bytes.length; j += 4)
    for (let k = 1; k <= 3; k++) assert(bytes[j + k] <= bytes[j])
  trails.reset()
  trails.paint(bytes)
  assert.equal(bytes[3], 137)
  assert(bytes.subarray(4 * 21 * 7).every((v) => v === 0))
})

test('returning foam loses its pattern at a breaking front and keeps its sideways motion', () => {
  const pool = new TidePool({ at: () => null }, false, sandBounds)
  const { model, w, dx, roller, trails } = pool
  const i = pool.index(-1, -0.4)
  const x = i % w,
    z = Math.floor(i / w)
  model.depth.fill(0.07)
  model.c.fill(0.8)
  model.u.fill(0.15)
  model.v.fill(-0.36)
  pool.solid.fill(0)
  pool.weight.fill(0) // Keep random background emitters out of this fixture.
  roller.air.fill(0.85)
  roller.v.fill(0.91)
  function run(age, hz, seconds) {
    const patch = { x, z, radius: 1.5, age, life: 3, sx: 0, sz: 0 }
    trails.live = [patch]
    for (let j = 0; j < Math.round(hz * seconds); j++) trails.advance(pool, 1 / hz)
    return patch
  }
  const draining = run(1, 60, 0.1)
  assert.equal(draining.strength, 1)
  assert(Math.abs(draining.z - (z - 0.036 / dx)) < 1e-6)
  pool.front.fill(0.9)
  const old = run(1, 60, 0.1)
  assert(old.strength < 0.12)
  assert(Math.abs(old.z - z) < 0.05)
  assert(Math.abs(old.x - draining.x) < 1e-6)
  assert(Math.abs(old.strength - run(1, 90, 0.1).strength) < 1e-6)
  const fresh = run(0, 60, 0.1)
  assert(fresh.z > z && fresh.strength === 1)
  model.v.fill(0.36)
  assert.equal(run(1, 60, 0.1).strength, 1)
  model.v.fill(-0.36)
  const spent = run(1, 60, 0.25)
  assert(!trails.live.includes(spent))
  assert(model.c.every((c) => Math.abs(c - 0.8) < 1e-6))
  pool.dispose()
})

test('rising counterflows make a short visible fold at rest without adding mass, shear or tracer', () => {
  const pool = new TidePool({ at: () => null }, false)
  const { w, v, depth, c } = pool.model
  const i = pool.index(-7.66, -2.29)
  const alpha = 4 * (Math.floor(i / w) * 3 * w + (i % w)) + 3
  const dt = 1 / 30
  depth.fill(0.1)
  v[i - w] = 0.4
  v[i + w] = -0.4
  pool.previousDepth.set(depth)
  pool.whitewater(dt)
  assert.equal(pool.front[i], 0)
  assert.equal(pool.breaker.power, 0)
  pool.time = 1
  depth[i] = 0.12
  const level = depth[i]
  pool.whitewater(dt)
  pool.resolve()
  assert(pool.front[i] > 0.64)
  assert.equal(pool.bytes[alpha], Math.round(0.65 * 255))
  assert.equal(depth[i], level)
  assert.equal(v[i], 0)
  assert.equal(c[i], 0)
  assert.equal(pool.shear[i], 0)
  assert.equal(pool.index(pool.breaker.x, pool.breaker.z), i)
  assert.equal(pool.breaker.power, 1)
  pool.time += dt
  for (let j = 0; j < 3; j++) pool.whitewater(dt)
  assert.equal(pool.breaker.time, 1)
  assert(Math.abs(pool.front[i] - 0.65 / Math.E) < 1e-6)
  depth[i] = 0
  pool.whitewater(dt)
  assert.equal(pool.front[i], 0)
  depth[i] = 0.2
  pool.whitewater(dt)
  assert.equal(pool.front[i], 0)
  depth[i + w] = 0
  depth[i] = 0.25
  pool.whitewater(dt)
  assert.equal(pool.front[i], 0)
  depth[i + w] = 0.1
  v[i + w] = 0.3
  depth[i] = 0.3
  pool.whitewater(dt)
  assert.equal(pool.front[i], 0)
  pool.reset()
  assert(pool.front.every((v) => v === 0))
  assert.equal(pool.breaker.time, -Infinity)
  pool.dispose()
})

test('sand entrains a fresh burst only as opposing sheets meet in shallow water', () => {
  const pool = new TidePool({ at: () => null }, false, sandBounds)
  const { w, v, depth, c } = pool.model
  const i = pool.index(-1, -0.38)
  const dt = 1 / 30
  const meet = (d, rise) => {
    pool.reset()
    pool.time = 1
    depth.fill(d)
    v[i - w] = 0.45
    v[i + w] = -0.45
    pool.previousDepth.fill(d)
    pool.previousDepth[i] -= rise * dt
    pool.whitewater(dt)
    assert.equal(depth[i], d)
    assert.equal(v[i], 0)
  }
  meet(0.28, 0.3)
  assert.equal(pool.front[i] + c[i] + pool.breaker.power, 0)
  meet(0.06, -0.2)
  assert.equal(pool.front[i] + c[i] + pool.breaker.power, 0)
  meet(0.06, 0.3)
  assert(pool.front[i] > 0.95 && c[i] > 0.35 && pool.breaker.power > 0.95)
  const peak = c[i]
  v.fill(0)
  for (let j = 0; j < 12; j++) pool.whitewater(dt)
  assert(pool.front[i] < 0.02 && c[i] > 0 && c[i] < peak)
  assert.equal(pool.strikes.length, 0)
  pool.dispose()
})

test('a rising fold emits a short two-sided splash once, without replaying old or dry samples', () => {
  const pool = new TidePool({ at: () => null }, false)
  const p = { x: -7.66, z: -2.29 }
  const i = pool.index(p.x, p.z)
  const spray = rockSpray(
    { pool, cells: [], rocks: { outlets: [] }, flow: { map: { image: { data: [] } } } },
    false,
  )
  const drops = []
  let events = 0
  const tick = (t) => spray.step(t, p, (d) => drops.push(d), () => events++)
  pool.model.depth[i] = 0.09
  Object.assign(pool.breaker, p, { time: 1, power: 1 })
  pool.time = 1
  tick(0.98)
  tick(1)
  assert.equal(events, 1)
  assert(drops.some((d) => d.vz < 0) && drops.some((d) => d.vz > 0))
  assert(drops.every((d) => d.vy > 0 && d.vy < 2 && d.t >= 1 && d.t < 1.04))
  pool.breaker.time = 1.04
  tick(1.05)
  tick(1.5)
  pool.breaker.time = 1.52
  pool.model.depth[i] = 0
  tick(1.53)
  assert.equal(events, 1)
  spray.reset()
  pool.model.depth[i] = 0.08
  tick(1.5)
  tick(1.53)
  assert.equal(events, 2)
  pool.dispose()
})

test('mist is brief, coalesced and limited to the heaviest above-water impacts', () => {
  const params = { seaMist: { value: true }, eyeDepth: { value: -1 } }
  const scene = new Scene()
  const haze = seaHaze(scene, params, false)
  haze.step(0)
  haze.burst(0, 0, 0, 0, 0.52)
  assert.equal(haze.count, 0)
  haze.burst(0, 0, 0, 0, 1)
  haze.burst(0.2, 0, 0.05, 0.03, 1)
  haze.step(0.1)
  assert.equal(haze.count, 1)
  assert(scene.children[0].visible)
  assert.equal(scene.children[0].material.depthTest, true, 'the near swell occludes mist behind it')
  assert.equal(scene.children[0].material.depthWrite, false)
  haze.step(0.5)
  assert.equal(haze.count, 0)
  assert(!scene.children[0].visible)
  params.eyeDepth.value = 0.01
  haze.burst(0, 0, 0, 0.6, 1)
  params.eyeDepth.value = -1
  params.seaMist.value = false
  haze.burst(0, 0, 0, 0.7, 1)
  assert.equal(haze.total, 1)
  haze.reset()
  assert.equal(haze.total, 0)
})
