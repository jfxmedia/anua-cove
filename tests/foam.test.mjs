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

function collision(returning = 0.4) {
  const trails = new FoamTrails(11, 11, 0.1, true)
  const field = (value = 0) => new Float32Array(121).fill(value)
  const pool = {
    bounds: { left: 0, south: 0 },
    model: { n: 121, depth: field(0.04), c: field(0.8), u: field(), v: field() },
    roller: { air: field() },
    solid: field(),
    weight: field(),
  }
  trails.fizz = () => 0.5
  trails.strike(pool, { x: 0.55, z: 0.55, nx: 0, nz: -1, power: 1, incoming: 0.4, returning })
  return { trails, pool }
}

test('a spinning current turns an elongated raft without opening holes or adding stretch', () => {
  for (const turn of [-1, 1]) {
    const { trails, pool } = collision()
    const { u, v } = pool.model
    // Rigid rotation at 3 radians/s around the stationary centre.
    for (let i = 0; i < 121; i++) {
      u[i] = -0.3 * turn * (Math.floor(i / 11) - 5)
      v[i] = 0.3 * turn * ((i % 11) - 5)
    }
    const p = { x: 5, z: 5, age: 0, life: 2, sx: 0.3, sz: 0, packed: 1 }
    trails.live = [p]
    for (let j = 0; j < 12; j++) trails.advance(pool, 1 / 60)
    assert(Math.abs(0.5 * Math.atan2(p.sz, p.sx) - 0.6 * turn) < 0.001)
    assert(Math.abs(Math.hypot(p.sx, p.sz) - 0.3 * Math.exp(-0.2 / 0.32)) < 1e-6)
    assert.equal(p.packed, 1)
  }
})

test('spreading opens the web without erasing its coverage or refilling holes on reversal', () => {
  for (const hz of [45, 60]) {
    const { trails, pool } = collision()
    const { u, v, c } = pool.model
    const p = { x: 5, z: 5, age: 0, life: 2, radius: 2, sx: 0, sz: 0, packed: 1 }
    trails.live = [p]
    const tracer = c.slice()
    for (const sign of [1, -1]) {
      u[61] = v[71] = 0.1 * sign
      u[59] = v[49] = -0.1 * sign
      for (let j = 0; j < hz / 5; j++) trails.advance(pool, 1 / hz)
      assert(Math.abs(p.packed - Math.exp(-0.4)) < 1e-6)
      assert.equal(p.sx, 0)
      assert.equal(p.sz, 0)
    }
    const bytes = new Uint8Array(4 * 33 * 44)
    const at = 4 * (27 * 33 + 16)
    trails.paint(bytes)
    const [cover, dense] = bytes.slice(at, at + 2)
    p.packed = 1
    trails.paint(bytes)
    assert(cover > 0 && bytes[at] === cover)
    assert(dense > 0 && dense < bytes[at + 1])
    assert.deepEqual(c, tracer)
  }
})

test('dry and solid neighbours cannot turn or drain a translating patch', () => {
  const { trails, pool } = collision()
  const { u, v, depth } = pool.model
  u.fill(0.2)
  v.fill(-0.15)
  depth[59] = 0
  pool.solid[71] = 1
  u[59] = v[59] = u[71] = v[71] = 0
  const p = { x: 5, z: 5, age: 0, life: 2, sx: 0, sz: 0, packed: 1 }
  trails.live = [p]
  trails.advance(pool, 1 / 60)
  assert(p.strength > 0 && p.sx === 0 && p.sz === 0 && p.packed === 1)
})

test('only opposed sheets bind rafts, which stretch in diverging flow and tear irreversibly', () => {
  const { trails, pool } = collision()
  const weak = collision(0).trails.live
  assert(weak.every((p) => !p.prev))
  assert.equal(trails.live.filter((p) => p.prev).length, 4)
  const p = trails.live[2]
  const q = p.prev
  const tracer = pool.model.c.slice()
  assert(p.life > weak[2].life)
  for (let i = 0; i < 121; i++) pool.model.u[i] = 0.7 * ((i % 11) - 5)
  for (let j = 0; j < 5; j++) trails.advance(pool, 1 / 60)
  assert.equal(p.prev, q)
  assert(p.x - q.x > 1.6 * p.rest)
  for (let j = 0; j < 6; j++) trails.advance(pool, 1 / 60)
  assert.equal(p.prev, null)
  pool.model.u.fill(0)
  q.x = p.x - p.rest
  trails.advance(pool, 1 / 60)
  assert.equal(p.prev, null)
  assert.deepEqual(pool.model.c, tracer)
})

test('a strand cannot span a dry, depleted or solid corner, or a retired marker', () => {
  for (const cause of ['dry', 'clear', 'rock', 'expired']) {
    const { trails, pool } = collision()
    const p = trails.live[2]
    p.prev.z = 4
    const corner = 4 + 5 * 11
    if (cause === 'dry') pool.model.depth[corner] = 0
    if (cause === 'clear') pool.model.c[corner] = 0
    if (cause === 'rock') pool.solid[corner] = 1
    if (cause === 'expired') p.prev.life = 0
    trails.advance(pool, 1 / 60)
    assert.equal(p.prev, null, cause)
    assert(p.strength > 0)
  }
})

test('a sloping link redistributes liquid downhill at fixed total after local drainage', () => {
  const { trails, pool } = collision()
  const [low, high] = trails.live
  trails.live = [low, high]
  Object.assign(low, { x: 4, radius: 1.1, liquid: 0.6 })
  Object.assign(high, { x: 5, radius: 1.8, liquid: 0.6, rest: 1 })
  const { model } = pool
  model.bed = new Float32Array(model.n)
  model.bed[60] = 0.02
  model.depth.fill(0.06)
  const tracer = model.c.slice()
  const dt = 1 / 30
  trails.advance(pool, dt)
  const drained = 0.6 / (1 + 0.88 * dt * 0.6)
  assert(high.prev === low && high.liquid < drained && low.liquid > drained)
  const budget = (low.liquid - drained) * low.radius ** 2 + (high.liquid - drained) * high.radius ** 2
  assert(Math.abs(budget) < 1e-12)
  assert.deepEqual(model.c, tracer)
  // A wet pool cannot reseal the ruptured film or inflate the same cap.
  high.liquid = 0.008
  trails.advance(pool, dt)
  assert.equal(high.prev, null)
  assert.equal(high.cap, 0)
  high.liquid = 0.9
  trails.advance(pool, dt)
  assert.equal(high.prev, null)
  assert.equal(high.cap, 0)
})

test('a connected patch puts its coverage between moving endpoints in the existing atlas', () => {
  const { trails, pool } = collision()
  const p = trails.live[2]
  const q = p.prev
  trails.live = [q, p]
  q.prev = null
  q.x = 4
  p.x = 5
  q.radius = p.radius = 0.9
  trails.advance(pool, 0.1)
  const bytes = new Uint8Array(4 * 33 * 44)
  const middle = 4 * (27 * 33 + 14)
  trails.paint(bytes)
  // The narrow strand is filtered across a texel, with reduced density.
  assert(bytes[middle] > 70 && bytes[middle] < 110)
  assert(bytes[middle + 1] < bytes[middle])
  p.prev = null
  trails.paint(bytes)
  assert(bytes[middle] < 10)
})

test('a stretched link drains into separate surviving ends without a jump at rupture', () => {
  const { trails, pool } = collision()
  const p = trails.live[2], q = p.prev
  trails.live = [q, p]
  q.prev = null
  q.x = 4
  p.x = 5
  p.rest = 1
  q.radius = p.radius = 0.9
  const bytes = new Uint8Array(4 * 33 * 44)
  const at = x => bytes[4 * (27 * 33 + x)]
  const samples = []
  for (const packing of [1, 0.3, 0.22, 0.13, 0.08]) {
    p.packed = packing
    trails.advance(pool, samples.length ? 1 / 120 : 0.1)
    trails.paint(bytes)
    samples.push([at(13), at(14), at(16), p.bridge])
    assert.equal(p.prev, packing > 0.08 ? q : null)
  }
  for (let i = 1; i < samples.length; i++) {
    const [root, middle, end, span] = samples[i]
    assert(root > 200 && end >= samples[i - 1][2])
    assert(middle < samples[i - 1][1] && span < samples[i - 1][3])
  }
  assert(samples[0][1] > 80 && samples.at(-2)[1] < 10)
  assert(Math.abs(samples.at(-2)[1] - samples.at(-1)[1]) <= 2)
  const reserve = p.liquid
  q.liquid = 0.1
  p.packed = 1
  trails.advance(pool, 1 / 60)
  assert.equal(p.prev, null)
  assert(p.liquid > 0.95 * reserve && q.liquid < 0.11)
  assert(p.spent !== q.spent)
})

test('the velocity gradient stretches the linked footprint across the strand', () => {
  const { trails, pool } = collision()
  const p = trails.live[2], q = p.prev
  trails.live = [q, p]
  q.prev = null
  q.x = 4
  p.x = 5
  p.rest = 1
  q.radius = 0.6
  p.radius = 2.2
  q.sx = p.sx = 0
  const bytes = new Uint8Array(4 * 33 * 44)
  const section = () => {
    trails.paint(bytes)
    return bytes[4 * (28 * 33 + 14)] // One texel off the centreline.
  }
  trails.advance(pool, 0.1)
  const still = section()
  for (let i = 0; i < 121; i++) pool.model.v[i] = 0.65 * (Math.floor(i / 11) - 5)
  for (let i = 0; i < 6; i++) trails.advance(pool, 1 / 60)
  assert.equal(p.prev, q)
  assert.equal(p.bridge, 1)
  assert(p.sx < -0.2 && section() > 1.4 * still)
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

test('draining aerated sand carries a thinning web without renewing the tracer', () => {
  const pool = new TidePool({ at: () => null }, false, sandBounds)
  const { depth, c, u } = pool.model
  const i = pool.index(-1, -0.38)
  const dt = 1 / 30
  const film = pool.drift.film
  pool.time = 1
  depth.fill(0.02)
  pool.previousDepth.set(depth)
  pool.previousDepth[i] += 0.002
  pool.whitewater(dt)
  assert.equal(film[i], 0, 'clear water')
  c[i] = 0.1
  pool.whitewater(dt)
  assert.equal(film[i], 0, 'no drainage')
  pool.previousDepth[i] += 0.002
  const before = c[i]
  pool.whitewater(dt)
  assert(c[i] < before && pool.surfaceAir(i) > before)
  const exposed = film[i]
  c.fill(0)
  u.fill(-0.1)
  for (let j = 0; j < 45; j++) pool.drift.bank(pool, dt)
  const left = film.reduce((sum, x) => sum + x, 0)
  assert(left > 0.5 * exposed && left < exposed)
  assert(film[i - 1] > 0 && c.every((x) => x === 0))
  depth.fill(0)
  pool.drift.bank(pool, dt)
  assert(!film.some(Boolean))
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

test('a rising fold signals once without emitting droplets or replaying old or dry samples', () => {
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
  assert.equal(drops.length, 0)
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

test('a patch fades through a clear cell and cannot relight in the next air pocket', () => {
  const { pool, trails } = collision()
  const p = trails.live[2]
  for (let j = 0; j < 10; j++) trails.advance(pool, 1 / 60)
  const peak = p.strength
  pool.model.c.fill(0)
  for (let j = 0; j < 6; j++) trails.advance(pool, 1 / 60)
  assert(p.strength > 0 && p.strength < peak / 2)
  const faded = p.strength
  pool.model.c.fill(1)
  trails.advance(pool, 1 / 60)
  assert(p.strength <= faded)
})

test('the same collision drains early on exposed sand and outlasts its initial reserve afloat', () => {
  function run(depth) {
    const { pool, trails } = collision()
    const p = trails.live[2]
    pool.model.depth.fill(depth)
    pool.permeability = new Float32Array(121).fill(1)
    for (let j = 0; j < 90; j++) trails.advance(pool, 1 / 60)
    assert(p.age >= p.life || !trails.live.includes(p))
    const strength = p.strength
    for (let j = 0; j < 120; j++) trails.advance(pool, 1 / 60)
    assert(!trails.live.includes(p))
    return strength
  }
  assert.equal(run(0.008), 0)
  assert(run(0.06) > 0.5)
})

test('a raft slides along the last wet face and loses only the part swept into the bank', () => {
  for (const barrier of ['rock', 'sand']) {
    const { pool, trails } = collision()
    const p = trails.live[2]
    p.prev = null
    p.x = 5.48
    p.z = 5
    trails.live = [p]
    const { model } = pool
    model.u.fill(0.48)
    model.v.fill(0.12)
    if (barrier === 'rock') pool.solid[61] = 1
    else model.depth[61] = 0
    trails.advance(pool, 1 / 60)
    assert.equal(p.x, 5.48)
    assert(p.z > 5 && p.strength > 0)
    assert(p.coherence > 0.6 && p.coherence < 1)
    model.u.fill(-0.3)
    trails.advance(pool, 1 / 60)
    assert(p.x < 5.48)
    model.depth.fill(0)
    trails.advance(pool, 1 / 60)
    assert.equal(trails.live.length, 0)
  }
})

test('the two wet shoulders carry foam independently of velocity inside the rock', () => {
  for (const axis of [1, 11]) {
    const { pool, trails } = collision()
    const along = axis === 1 ? pool.model.v : pool.model.u
    const patches = []
    for (const side of [-1, 1]) {
      const speed = side < 0 ? 0.21 : 0.42
      for (let j = -2; j <= 2; j++) {
        const face = 60 + j * (axis === 1 ? 11 : 1)
        pool.solid[face] = 1
        along[face] = -1
        along[face + side * axis] = speed
      }
      const offset = side * 0.61
      patches.push({ x: 5 + (axis === 1 ? offset : 0), z: 5 + (axis === 11 ? offset : 0),
        age: 0.4, life: 2, sx: 0, sz: 0, radius: 1 })
    }
    trails.live = patches
    trails.advance(pool, 1 / 60)
    assert.equal(patches.length, 2)
    for (const [k, p] of patches.entries()) {
      const travel = (axis === 1 ? p.z : p.x) - 5
      assert(Math.abs(travel - (k + 1) * 0.035) < 1e-6)
    }
  }
})

test('a retreating wall film sees the same extension as the open sheet', () => {
  for (const side of [-1, 1]) {
    const { pool, trails } = collision()
    const p = { x: 5, z: 5, age: 0.4, life: 2, sx: 0, sz: 0, radius: 1, packed: 1 }
    trails.live = [p]
    pool.solid[60 - side] = 1
    pool.model.u[60 + side] = side * 0.3
    trails.advance(pool, 1 / 60)
    assert(Math.abs(p.sx - 0.025) < 1e-6)
    assert(Math.abs(p.packed - Math.exp(-0.05)) < 1e-6)
  }
})

test('a floating patch cannot cut diagonally between two blocked faces', () => {
  const { pool, trails } = collision()
  const p = { x: 5.47, z: 5.47, age: 0.4, life: 2, sx: 0, sz: 0, radius: 1 }
  trails.live = [p]
  pool.solid[61] = pool.solid[71] = 1
  pool.model.u.fill(0.4)
  pool.model.v.fill(0.4)
  trails.advance(pool, 1 / 60)
  assert.equal(p.x, 5.47)
  assert.equal(p.z, 5.47)
  assert(p.strength > 0 && p.coherence < 1)
})

test('a diagonal current can round the open side of a corner but must slide at the closed side', () => {
  for (const rock of [61, 71]) {
    const { pool, trails } = collision()
    const p = { x: 5.48, z: 5.46, age: 0.4, life: 2, sx: 0, sz: 0, radius: 1 }
    trails.live = [p]
    pool.solid[rock] = 1
    pool.model.u.fill(0.4)
    pool.model.v.fill(0.4)
    trails.advance(pool, 1 / 60)
    assert(p.z > 5.5)
    // The segment meets the X face first.
    if (rock === 61) assert.equal(p.x, 5.48)
    else assert(p.x > 5.5)
  }
})
