import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three'
import { swellTest } from './swell-fixture.mjs'
import { land } from '../src/coast.js'
import { rockSpray } from '../src/spray.js'
import { TidePool } from '../src/tide-pool.js'
import { sandBounds } from '../src/wave-layout.js'
import { projectorHistory } from '../src/caustics.js'
import { diveBubbles } from '../src/air-bubbles.js'
import { WakeInput } from '../src/wake-input.js'
import { Spring } from '../src/spring.js'
import { BranchFlow } from '../water/flow.js'

const rocks = { at: () => null }

test('two separated oblique and cross-shore impacts share a tick and leave the solved depth intact', () => {
  const pool = new TidePool(rocks, false)
  const { depth, u, v, w } = pool.model
  depth.fill(0.1)
  pool.previousDepth.set(depth)
  pool.weight.fill(1)
  pool.time = 1
  const a = pool.index(-7.66, -2.29),
    b = a + 11
  depth[a] = depth[b] = 0.12
  u[a - 1] = 0.45
  u[a + 1] = -0.45
  u[b - w - 1] = v[b - w - 1] = 0.35
  u[b + w + 1] = v[b + w + 1] = -0.35
  const before = depth.slice()
  pool.whitewater(1 / 30)
  assert.deepEqual(depth, before)
  assert.equal(pool.strikes.length, 2)
  assert.equal(pool.strikes[0].nx, 1)
  assert(Math.abs(pool.strikes[1].nx - Math.SQRT1_2) < 1e-6)
  assert(Math.abs(pool.strikes[1].nz - Math.SQRT1_2) < 1e-6)
  pool.time += 1 / 30
  depth[b] += 0.01
  depth[b + 1] = 0
  pool.whitewater(1 / 30)
  assert.equal(pool.strikes.length, 0)
  // One slow display interval spans both solver samples. A later impact
  // elsewhere in the basin must not replace either earlier strike.
  const c = a - 11
  pool.time += 1 / 30
  depth[c] = 0.12
  u[c - 1] = 0.4
  u[c + 1] = -0.4
  v[c - 1] = 0.14
  v[c + 1] = -0.14
  pool.whitewater(1 / 30)
  assert.equal(pool.strikes.length, 1)
  assert(Math.abs(pool.strikes[0].nz / pool.strikes[0].nx - 0.35) < 0.001)
  const spray = rockSpray(
    { pool, cells: [], rocks: { outlets: [] }, flow: { map: { image: { data: [] } } } },
    false,
  )
  const hits = []
  const observe = (t) =>
    spray.step(
      t,
      { x: -7, z: -2 },
      () => {},
      (hit) => hits.push(hit),
    )
  observe(0.99)
  observe(1.08)
  assert.equal(hits.length, 3)
  observe(1.11)
  assert.equal(hits.length, 3)
  pool.reset()
  assert.equal(pool.strikeHistory.length, 0)
  pool.dispose()
})

swellTest('drainage through the sand remains in the basin mass budget', () => {
  const pool = new TidePool(rocks, false, sandBounds)
  const initial = pool.model.volume()
  for (let i = 0; i < 61; i++) pool.advance(i / 30)
  const { infiltrated, exchange } = pool.stats
  assert(infiltrated > 0)
  assert(Math.abs(pool.model.volume() - initial - exchange + infiltrated) < 1e-6)
  assert(pool.permeability.some((x) => x === 0) && pool.permeability.some((x) => x === 1))
  assert(pool.model.depth.every((d) => d >= 0))
  pool.dispose()
})

test('caustic reuse requires a short interval, stable coverage and no active entry', () => {
  const state = projectorHistory()
  const view = { eye: new T.Frustum(), mirror: null }
  const u = {
    t: { value: 0 },
    causticCenter: { value: new T.Vector2() },
    eyeDepth: { value: -1 },
    causticQuality: { value: 2 },
    sun: { value: new T.Vector3(0, 1, 0) },
    events: { value: [] },
  }
  const frame = (t, w = 1280, stagger = false) => {
    u.t.value = t
    return state.reuse(u, view, w, stagger)
  }
  assert(!frame(0))
  assert(frame(0.016))
  assert(!frame(0.033))
  view.eye.planes[2].normal.set(0.2, 0.8, 0)
  assert(!frame(0.041))
  view.mirror = new T.Frustum()
  assert(!frame(0.05))
  assert(!frame(0.06, 640))
  u.causticCenter.value.x = 4
  assert(!frame(0.07, 640))
  u.sun.value.x = 0.1
  assert(!frame(0.08, 640))
  u.events.value.push(new T.Vector4(0, 0, 0.08, 1))
  assert(!frame(0.09, 640))
  assert(!frame(0.5, 640))
  assert(frame(0.51, 640))
  u.eyeDepth.value = 0.04
  assert(!frame(0.52, 640))
  u.eyeDepth.value = -1
  assert(!frame(0.53, 640))
  assert(!frame(0, 640))
  assert(frame(0.027, 640, true))
  assert(!frame(0.054, 640, true))
  assert(!frame(0.089, 640, true))
  view.eye.planes[1].constant += 0.02
  assert(!frame(0.116, 640, true))
  u.events.value.push(new T.Vector4(0, 0, 0.14, 1))
  assert(!frame(0.143, 640, true))
})

test('a steady mirror can share the previous projection across a late 30 Hz frame', () => {
  const state = projectorHistory()
  const eye = new T.Frustum(), lens = new T.Frustum()
  const u = {
    t: { value: 0 },
    causticCenter: { value: new T.Vector2() },
    surfOrigin: { value: new T.Vector2() },
    bigWave: { value: new T.Vector2() },
    eyeDepth: { value: -1 },
    causticQuality: { value: 2 },
    sun: { value: new T.Vector3(0, 1, 0) },
    events: { value: [] },
  }
  const frame = (time, mirror, reserve = null, carry = true) => {
    u.t.value = time
    return state.reuse(u, { eye, mirror }, 896, carry, reserve)
  }
  assert(!frame(0, null))
  // A reservation alone cannot force work or expand the cached coverage.
  assert(frame(0.01, null, lens))
  assert(!frame(0.02, lens))
  state.invalidate()
  let projections = 0
  for (let i = 0; i < 240; i++) {
    const t = i / 30 + (i % 2) * 0.001
    if (!frame(t, i % 2 ? null : lens, i % 2 ? lens : null)) projections++
  }
  assert.equal(projections, 121)
  assert(frame(8, lens))
  assert(!frame(8.01, lens)) // Reuse never advances the projection clock.
  assert(!frame(8.04, lens, null, false))
  lens.planes[2].constant += 0.02
  assert(!frame(8.05, lens))
  u.surfOrigin.value.x += 1
  assert(!frame(8.06, lens))
  u.bigWave.value.x = 8.9
  assert(!frame(8.07, lens))
  u.bigWave.value.y = 0.15
  assert(frame(8.08, lens))
  state.invalidate()
  assert(!frame(8.09, lens))
})

test('a plume plunges, rises and leaves only air where large bubbles surface', () => {
  const world = new T.Scene()
  const level = land(-2, -2) + 0.34
  const shore = {
    rocks,
    level: () => level,
    w: 4,
    pages: 1,
    velocityX: new Float32Array(12).fill(0.18),
    velocityZ: new Float32Array(12),
    contact: { signal: new Uint8Array(48) },
  }
  const air = diveBubbles(world, {}, shore)
  const wake = new WakeInput()
  const p = { x: -2, z: -2, swimming: false, depth: 0, lift: 0 }
  wake.follow(p, 0)
  air.burst(-2, level, -2, 0, 1, 0, 0)
  const { geometry } = world.children[0]
  const at = (t) => {
    air.step(t, p, wake)
    return geometry.attributes.position.getY(0)
  }
  const first = at(0)
  const deep = at(0.08)
  assert(deep < first && !wake.returns.length)
  let count = 0
  for (let i = 6; i <= 180; i++) {
    at(i / 60)
    if (!wake.returns.length) continue
    count += wake.returns.length
    assert(wake.step(i / 60))
    assert(!wake.returns.length)
    assert(wake.bytes.some((v, j) => j % 4 === 3 && v > 0))
    assert(wake.bytes.every((v, j) => j % 4 === 3 || v === 128))
  }
  assert(count > 0 && count < air.impacts)
  assert(!world.children[0].visible)
  // A retreat exposing dry sand must not stamp the next run-up.
  air.burst(-2, level, -2, 4, 1, 0, 0)
  at(4)
  shore.level = () => level - 0.7
  at(4.1)
  assert.equal(wake.returns.length, 0)
})

test('impact bubbles rise and sand travels with the water, then clears without a persistent source', () => {
  const world = new T.Scene()
  const y = land(-2, -2) + 0.16
  const shore = {
    rocks,
    level: () => y,
    w: 4,
    pages: 1,
    velocityX: new Float32Array(12).fill(1),
    velocityZ: new Float32Array(12),
    contact: { signal: new Uint8Array(48) },
  }
  const air = diveBubbles(world, {}, shore)
  const p = { swimming: false }
  air.burst(-2, y, -2, 1, 1, 0, 0, 0)
  air.step(1, p)
  const mesh = world.children[0]
  assert(mesh.visible && air.impacts > 0 && air.plumes[0].z > 0)
  const radii = mesh.geometry.attributes.radius.array.slice(0, mesh.geometry.drawRange.count)
  assert(radii.some((r) => r < 0) && radii.some((r) => r > 0))
  air.step(1.1, p)
  assert(air.plumes[0].x > -2)
  air.step(6, p)
  assert(!mesh.visible && air.plumes[0].z === 0)
  air.burst(-2, y + 1, -2, 6, 1, 0, 0, 1)
  assert.equal(air.plumes[1].z, 0)
  air.reset()
  assert.equal(air.impacts, 0)
})

swellTest('the raised branch leaves no pressure source and the wet flank sheds a finite wake', () => {
  const spring = new Spring()
  const flow = new BranchFlow(spring)
  const field = new WakeInput()
  spring.model.v.fill(-0.6)
  spring.model.depth.fill(0.22)
  spring.waterline.fill(0.22)
  const p = { x: 7, z: 12, depth: 0, lift: 0 }
  field.follow(p, 0)
  flow.displace(field, 0)
  assert.equal(field.props.size, 0)
  flow.fall = 1
  for (let i = 1; i <= 25; i++) {
    const t = i / 60
    field.follow(p, t)
    flow.displace(field, t)
    field.step(t)
  }
  assert(field.props.size >= 2 && field.props.size <= 6)
  assert(field.eddies.length > 0 && field.eddies.length <= 24)
  assert.notDeepEqual(field.bytes, field.empty)
  flow.fall = 0
  flow.displace(field, 1)
  field.step(1)
  assert.equal(field.props.size, 0)
  field.step(2)
  assert.deepEqual(field.bytes, field.empty)
})

test('a waterfall burst retries only births blocked by bubbles reaching the surface in this draw', () => {
  const launch = { x: .5, z: -2, y: land(.5, -2) + .35 }
  const oldY = land(-2, -2) + .35
  const player = { swimming: false }
  const make = () => {
    let drain = false, dry = false
    const shore = {
      rocks,
      level: (x) => (x < -1 ? oldY - Number(drain) : launch.y) - Number(dry),
      w: 4, pages: 1,
      velocityX: new Float32Array(12), velocityZ: new Float32Array(12),
      contact: { signal: new Uint8Array(48) },
    }
    const air = diveBubbles(new T.Scene(), {}, shore)
    for (let i = 0; i < 8; i++) air.burst(-2, oldY, -2, 0, 1, 0, 0)
    air.step(0, player)
    assert.equal(air.impacts, 128)
    return { air, drain: () => drain = true, dry: () => dry = true }
  }
  const direct = make(), delayed = make()
  for (const s of [direct, delayed]) s.drain()
  const emit = (air) => air.waterfallBurst(launch.x, launch.y, launch.z, .03, 1, .6, -.3)
  emit(delayed.air)
  assert.equal(delayed.air.impacts, 128)
  delayed.air.step(.18, player)
  direct.air.step(.18, player)
  emit(direct.air)
  direct.air.step(.18, player)
  assert.equal(delayed.air.impacts, 146)
  assert.equal(delayed.air.impacts, direct.air.impacts)
  const positions = air => {
    const g = air.particles.geometry
    assert(air.particles.visible)
    assert(g.drawRange.count > 0 && g.drawRange.count <= 18)
    return g.attributes.position.array.slice(0, 3 * g.drawRange.count)
  }
  // The burst keeps its original world position, momentum and age rather
  // than starting again at the stalled draw's time or the old bubble site.
  assert.deepEqual(positions(delayed.air), positions(direct.air))
  assert(positions(delayed.air).filter((_, i) => i % 3 === 0).every(x => Math.abs(x - launch.x) < .15))

  for (const mode of ['full', 'reset', 'rewind', 'expired', 'dry']) {
    const s = make()
    for (let i = 0; i < 512; i++) emit(s.air)
    assert.equal(s.air.impacts, 128)
    if (mode === 'reset') s.air.reset()
    if (mode === 'expired') s.drain()
    if (mode === 'dry') s.dry()
    s.air.step(mode === 'rewind' ? -.01 : mode === 'expired' ? 5 : .04, player)
    const n = s.air.impacts
    assert.equal(n, mode === 'dry' ? 256 : mode === 'full' || mode === 'expired' ? 128 : 0)
    s.drain()
    s.air.step(5.2, player)
    assert.equal(s.air.impacts, n)
    assert.equal(s.air.particles.visible, false)
  }
})
