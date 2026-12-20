import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three'
import { swellTest } from './swell-fixture.mjs'
import { spillingCrests } from '../src/spilling.js'
import { cachedSample, tide } from '../src/surf.js'
import { clearWave, sendWave } from '../src/sets.js'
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

swellTest('a rising wet contour forms a returning lip, collapses once, and leaves no dry sheet', () => {
  const scene = new T.Scene()
  const shore = {
    rocks,
    w: 4,
    pageSize: 16,
    cells: [],
    level() {
      return this.previousHeight[0]
    },
    previousHeight: new Float32Array(16),
    velocityX: new Float32Array(16),
    velocityZ: new Float32Array(16).fill(0.85),
    foam: new Float32Array(16).fill(0.7),
    current: new Uint8Array(64),
    contact: { signal: new Uint8Array(64) },
  }
  for (const i of [0, 2, 8, 10]) {
    const x = 0.095 + (i % 4) * 0.094,
      z = 0.03 + Math.floor(i / 4) * 0.094
    shore.cells.push({ i, x, z, y: -0.13, fx: 0, fz: 1, blend: 1, wave: cachedSample(x, z) })
    shore.previousHeight[i] = 0.1
    shore.current[4 * i + 2] = 255
    shore.contact.signal[4 * i + 3] = i < 8 ? 128 : 252
  }
  const lips = spillingCrests(scene, {}, shore)
  const hits = [],
    releases = []
  const tick = (t) =>
    lips.step(
      t,
      { x: 0, z: 0 },
      (...hit) => hits.push(hit),
      (...patch) => releases.push(patch),
    )
  tick(0)
  assert.equal(lips.count, 1)
  const mesh = scene.children[0],
    p = mesh.geometry.attributes.position
  // Trace one rib in order. The forward tip drops, the underside
  // returns over open air, and both roots meet the underlying water.
  const last = mesh.geometry.drawRange.count / 6
  const rib = Array.from({ length: last + 1 }, (_, i) => ({ y: p.getY(i), z: p.getZ(i) }))
  const top = rib.reduce((a, b) => (b.y > a.y ? b : a))
  const nose = rib.reduce((a, b) => (b.z > a.z ? b : a))
  assert(mesh.visible && rib[0].y < 0.1 && rib[last].y < 0.1)
  assert(top.y > 0.14 && nose.z > top.z + 0.035 && top.y > nose.y + 0.04)
  const underside = rib.slice(rib.indexOf(nose) + 1)
  assert(underside.some((v) => v.z < nose.z - 0.05 && v.y > nose.y + 0.02 && v.y > 0.12))
  // Replay the same surface. Clearing the tracer lowers only the froth.
  const k = rib.indexOf(nose)
  shore.foam.fill(0)
  tick(0)
  assert(p.getY(rib.indexOf(top)) < top.y)
  assert.equal(p.getZ(k), nose.z)
  assert(Math.abs(releases[0][6] - nose.y) < 1e-6)
  assert(Math.abs(releases[0][7] - 0.85) < 1e-6)
  assert(Math.abs(hits[0][5] - releases[0][7]) < 1e-6)
  // The stalled section curls later. At the same instant it has a shorter
  // reach and has yet to release the falling particles.
  const emitted = releases.length
  shore.velocityX.fill(0.85)
  shore.velocityZ.fill(-0.25)
  tick(0)
  assert(p.getZ(k) < nose.z - 0.04)
  assert(p.getY(k) > nose.y)
  assert.equal(releases.length, emitted)
  tick(0.01)
  assert.equal(hits.length, 1)
  assert(hits[0][1] > 0.03)
  shore.previousHeight.fill(-0.16)
  tick(0.12)
  assert(!mesh.visible && mesh.geometry.drawRange.count === 0)
  shore.previousHeight.fill(0.1)
  shore.contact.signal.fill(128)
  tick(1)
  assert(!mesh.visible)
  // Now put a trough below the advancing tip. The wake must wait for
  // contact, then inherit the horizontal travel even if the face vanishes.
  lips.reset()
  shore.velocityZ.fill(0.85)
  shore.velocityX.fill(0)
  shore.level = () => -0.08
  for (const i of [8, 10]) shore.contact.signal[4 * i + 3] = 252
  const before = releases.length
  tick(0)
  assert.equal(releases.length, before + 1)
  const launch = releases.at(-1)
  assert(launch[6] > shore.level() + 0.003)
  assert.equal(hits.length, 1)
  shore.contact.signal.fill(128)
  tick(0.14)
  assert.equal(hits.length, 2)
  assert(hits[1][1] > launch[1])
  tick(0.2)
  assert.equal(hits.length, 2)
})

swellTest('a large advancing set releases over the shelf before the sand takes over', (ctx) => {
  clearWave()
  ctx.after(clearWave)
  sendWave(1.3)
  // One western shelf tile. The contour moves beyond it before the
  // falling tip meets the rising face. No level or rate is scripted.
  const x = -1.65,
    z = -4.24
  const shore = {
    rocks,
    w: 4,
    pageSize: 16,
    level: tide,
    cells: [0, 2, 8, 10].map((i) => {
      const u = x + 0.09375 * (i % 4),
        v = z + 0.09375 * Math.floor(i / 4)
      return { i, x: u, z: v, y: -0.3, fx: 0, fz: 1, wave: cachedSample(u, v) }
    }),
    velocityX: new Float32Array(16),
    velocityZ: new Float32Array(16).fill(1.29),
    foam: new Float32Array(16).fill(0.71),
    current: new Uint8Array(64).fill(255),
    previousHeight: new Float32Array(16),
  }
  const lips = spillingCrests(new T.Scene(), {}, shore)
  const impacts = [],
    releases = []
  for (let i = 94; i <= 116; i++) {
    const t = 1.3 + i / 60
    lips.step(
      t,
      { x, z },
      (...hit) => impacts.push(hit),
      (u, v, h, dx, dz, fold, y, speed) => releases.push({ t, v, vz: dz * speed, gap: y - tide(u, v, t) }),
    )
  }
  assert(releases.length > 0 && releases[0].gap > 0.04)
  assert.equal(impacts.length, 1)
  const [u, landing, t, , , , level] = impacts[0]
  // Follow the detached tip. Later particles leave a moving contour
  // that can overtake that first parcel of water while it is falling.
  const tip = releases[0]
  assert(t > releases.at(-1).t && landing > tip.v)
  assert(Math.abs(landing - tip.v - tip.vz * (t - tip.t)) < 1e-6)
  assert.equal(level, tide(u, landing, t))
})

test('a fresh sand bore carries its lip and falling particles between current map updates', () => {
  const scene = new T.Scene()
  const field = (v) => new Float32Array(4).fill(v)
  const sand = {
    base: field(-0.12),
    waterline: field(0.08),
    rise: Float32Array.of(0, 0, 0.37, 0.37),
    crest: field(0.095),
    breaking: field(0.65),
    model: { depth: field(0.2), u: field(0.45), v: field(0.83), c: field(0.63) },
  }
  // The coarse survey still sees a quiet, dry shore.
  const shore = {
    rocks,
    sand,
    w: 4,
    pageSize: 16,
    level: () => sand.waterline[0],
    cells: [0, 2, 8, 10].map((i, poolIndex) => ({
      i,
      poolIndex,
      basin: sand,
      wave: {},
      blend: 1,
      fx: 0,
      fz: 1,
      x: (i % 4) * 0.094,
      z: Math.floor(i / 4) * 0.094,
      y: -0.12,
    })),
    velocityX: new Float32Array(16),
    velocityZ: new Float32Array(16),
    foam: new Float32Array(16),
    current: new Uint8Array(64),
    previousHeight: new Float32Array(16).fill(-0.16),
  }
  const lip = spillingCrests(scene, {}, shore)
  const patches = []
  const tick = (t) => lip.step(t, { x: 0, z: 0 }, null, (...args) => patches.push(args))
  tick(0)
  assert.equal(lip.count, 1)
  const [, , h, dx, dz, fold, y, carry] = patches[0]
  assert(dx > 0.1 && dz > 0.8 && fold > 0.56 && carry > 0.8)
  assert(h > 0.026 && h < 0.095 && y < 0.08)
  sand.model.u.fill(-0.45)
  sand.waterline.fill(0.1)
  sand.crest.fill(0.25)
  tick(1 / 60)
  assert(patches[1][3] < -0.1 && patches[1][2] > h)
  sand.rise.fill(-0.3)
  tick(2 / 60)
  assert.equal(lip.count, 0)
  sand.rise.set([0, 0, 0.37, 0.37])
  sand.breaking.fill(0)
  shore.current.fill(255)
  tick(3 / 60)
  assert.equal(lip.count, 0)
  // An equally steep uprush on the exposed beach stays a foamy bore.
  sand.breaking.fill(0.65)
  sand.base.fill(0.09)
  sand.waterline.fill(0.29)
  for (const c of shore.cells) c.y = 0.09
  tick(4 / 60)
  assert.equal(lip.count, 0)
  assert.equal(patches.length, 2)
})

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
  const c = a + 22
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
  const frame = (t, w = 1280) => {
    u.t.value = t
    return state.reuse(u, view, w)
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
