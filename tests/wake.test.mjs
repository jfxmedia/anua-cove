import test from 'node:test'
import assert from 'node:assert/strict'
import { Scene } from 'three'
import { rng } from '../src/coast.js'
import { Walker } from '../src/physics.js'
import { WakeInput } from '../src/wake-input.js'
import { entryProfile, stoneEntry, throwSpray } from '../src/stone-entry.js'

const pose = (z = 14, extra = {}) => ({
  x: 7,
  z,
  y: 1.2,
  depth: 0.4,
  lift: 0,
  swimming: false,
  waterY: 0.23,
  stroke: 0,
  strideMetres: 0,
  ...extra,
})
function move(extra, z = 13.97) {
  const field = new WakeInput()
  field.follow(pose(), 0)
  field.step(0)
  field.follow(pose(z, extra), 1 / 60)
  field.step(1 / 60)
  return field
}

test('wake strength comes from wet travel after collisions, surface swimming and depth', () => {
  for (const field of [
    move({}, 14),
    move({}, 12),
    move({ depth: 0.002 }),
    move({ lift: 0.6 }),
    move({ swimming: true, y: -0.35 }),
  ]) {
    assert(!field.active)
    assert.deepEqual(field.bytes, field.empty)
  }
  const gas = (f) => f.bytes.reduce((sum, b, i) => sum + (i % 4 === 3 ? b : 0), 0)
  assert(gas(move({})) > gas(move({ depth: 0.06 })))
  assert(gas(move({ swimming: true, y: 0.3 })) > 0)
})
test('a faster immersed object loads and aerates the incoming side, then releases it', () => {
  const w = new WakeInput()
  w.follow(pose(), 0)
  const bow = (speed, depth) => {
    w.moving('float', 7, 14, speed, 0, 0.16, depth, 0)
    w.step(0)
    let lift = 0,
      air = 0,
      net = 0
    for (let i = 0; i < w.n * w.n; i++) {
      const height = w.bytes[4 * i] - 128
      net += height
      if (i % w.n >= w.n / 2) {
        lift += height
        air += w.bytes[4 * i + 3]
      }
    }
    assert(Math.abs(net) <= 2)
    return { lift, air }
  }
  const slow = bow(0.35, 0.14)
  const fast = bow(1.3, 0.14)
  assert(slow.lift > 0 && fast.lift > slow.lift && fast.air > slow.air)
  assert(bow(-1.3, 0.14).lift < 0)
  assert.deepEqual(bow(1.3, 0), { lift: 0, air: 0 })
})

test('the two flanks shed opposite angular momentum and a bow wave', () => {
  const { bytes: b, n } = move({})
  const moment = [0, 0]
  let front = 0,
    back = 0
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const o = 4 * (j * n + i),
        x = i + 0.5 - n / 2,
        z = j + 0.5 - n / 2
      const side = x < 0 ? 0 : 1
      moment[side] += (x - (side ? 1 : -1) * 2.36) * (b[o + 2] - 128) - z * (b[o + 1] - 128)
      if (z < 0) front += b[o] - 128
      else back += b[o] - 128
    }
  assert(front > 0 && back < 0)
  assert(moment[0] < 0 && moment[1] > 0)
})
test('world-locked inputs survive a frame without a tick, scroll by whole cells and expire', () => {
  const f = move({})
  f.hit(7, 14, 1)
  f.follow(pose(13.95), 0.025)
  f.follow(pose(13.91), 2 / 60)
  f.step(2 / 60)
  assert.equal(f.pending.length, 0)
  assert.equal(f.dz, -1)
  const impulse = new WakeInput()
  impulse.follow(pose(), 0)
  impulse.hit(7.025, 14.025, 1)
  impulse.step(0)
  const samples = impulse.bytes.filter((_, i) => i % 4 === 0)
  const sum = samples.reduce((total, x) => total + x - 128, 0)
  assert(Math.min(...samples) < 50 && Math.max(...samples) > 140)
  assert(Math.abs(sum) < 18)
  impulse.follow(pose(), 0.1)
  impulse.step(0.1)
  assert.deepEqual(impulse.bytes, impulse.empty)
  impulse.step(5)
  assert(!impulse.active)
  impulse.reset()
  assert(!impulse.pose)
})
test('a thrown pebble transfers its actual downward and forward velocity', () => {
  let body
  const p = new Walker(
    [],
    (_x, _z, _t, _a, contact) => {
      body = contact
    },
    undefined,
    () => 0.23,
  )
  Object.assign(p, pose(15.45), { yaw: 0, pitch: -0.5 })
  p.drop()
  for (let i = 0; i < 120 && p.pebble; i++) p.move({ side: 0, forward: 0 }, 1 / 60, i / 60)
  assert.equal(p.splashes, 1)
  assert.equal(body.kind, 'stone')
  assert(body.vy < 0 && body.vz < 0 && body.depth > 0.1)
})
test('sheet and particles share direction, energy and one delayed return impulse', () => {
  const profile = entryProfile(3, -5, 0, 0.48)
  assert(entryProfile(3, -5, 0, 0.02).energy < profile.energy)
  const drops = []
  throwSpray(drops, rng(9), 0, 0.23, 0, 1, profile)
  assert(drops.length > 90)
  assert(drops.some((d) => d.t >= 1 + profile.delay))
  assert(drops.reduce((s, d) => s + d.vx, 0) / drops.length > 0.35)
  const scene = new Scene(),
    sheet = stoneEntry(scene, {}, { level: () => 0.23 }),
    hits = []
  const wake = new WakeInput()
  wake.hit = (...args) => hits.push(args)
  sheet.start(0, 0, 1, profile)
  for (const t of [1.05, 1.14, 1.2, 1.35]) {
    sheet.step(t, wake)
    assert(sheet.mesh.visible)
    assert(sheet.mesh.geometry.attributes.position.array.every(Number.isFinite))
  }
  assert(wake.props.get('stone').x > 0)
  assert.equal(hits.length, 1)
  assert(hits[0][0] > 0 && hits[0][2] < 0)
  sheet.step(1.7, wake)
  assert(!sheet.mesh.visible)
})

test('moving props share the local solver and expire without leaving a permanent source', () => {
  const field = move({}, 14)
  field.moving('test', 6.3, 14, 1, 0, 0.2, 0.14, 0.1)
  field.moving('test', 6.31, 14, 1, 0, 0.2, 0.14, 0.11)
  assert.equal(field.props.size, 1)
  field.step(0.11)
  assert(field.active)
  assert.notDeepEqual(field.bytes, field.empty)
  field.step(0.19)
  assert.equal(field.props.size, 0)
  assert.deepEqual(field.bytes, field.empty)
})
test('the wake follows a turn, keeps eddies at the old path, then settles', () => {
  const field = new WakeInput()
  for (let i = 0; i <= 60; i++) {
    const x = 7 + Math.max(0, i - 30) * 0.035
    field.follow(pose(14 - Math.min(30, i) * 0.035, { x, strideMetres: i * 0.035 }), i / 60)
    field.step(i / 60)
  }
  assert(field.eddies.length >= 7 && field.eddies.some((e) => e.x < 7.2 && e.z > 13.3))
  const still = pose(12.95, { x: 8.05, strideMetres: 2.1 })
  field.follow(still, 1.02)
  field.step(1.02)
  assert.equal(field.pose.strength, 0)
  assert.notDeepEqual(field.bytes, field.empty)
  field.step(2.45)
  assert.deepEqual(field.bytes, field.empty)
  assert.equal(field.eddies.length, 0)
})

test('bubble returns stay bounded, expire after one tick and cannot evict impacts', () => {
  const wake = new WakeInput()
  wake.follow(pose(), 0)
  for (let i = 0; i < 600; i++) wake.surface(7, 14, 0.006)
  wake.hit(6, 14, 1)
  assert.equal(wake.returns.length, 24)
  assert(wake.step(0))
  assert.equal(wake.returns.length, 0)
  assert(wake.bytes.some((v, i) => i % 4 === 0 && v !== 128))
  wake.step(1 / 60)
  assert.deepEqual(wake.bytes, wake.empty)
  wake.surface(7, 14, 0.005)
  wake.reset()
  assert.equal(wake.returns.length, 0)
  wake.follow(pose(), 0)
  wake.surface(21, 14, 0.005)
  assert(!wake.step(0))
})

test('trapped air surfaces in delayed, drifting pulses without adding a pressure impulse', () => {
  const field = new WakeInput()
  field.follow(pose(), 0)
  field.aerate(7, 14, 0, 1, 3, 0)
  const pulses = []
  for (let i = 0; i < 40; i++) {
    field.step(i / 60)
    let air = 0,
      moment = 0
    const { bytes, n } = field
    for (let j = 0; j < bytes.length; j += 4) {
      assert(bytes[j] === 128 && bytes[j + 1] === 128 && bytes[j + 2] === 128)
      air += bytes[j + 3]
      moment += bytes[j + 3] * ((j / 4) % n)
    }
    if (air > 0) pulses.push({ i, air, x: moment / air })
  }
  assert.equal(pulses.length, 4)
  assert(pulses[0].i >= 3)
  for (let i = 1; i < pulses.length; i++) {
    assert(pulses[i].air < pulses[i - 1].air && pulses[i].x > pulses[i - 1].x)
  }
  assert.equal(field.plumes.length, 0)
  assert(!field.step(3))
  field.aerate(20, 14, 3, 1, 1, 0)
  field.aerate(7, 14, 3, 0.05, 1, 0)
  assert(!field.step(3.1))
  assert.equal(field.plumes.length, 0)
  for (let i = 0; i < 40; i++) field.aerate(7, 14, 3.2, 1, 0, 1)
  assert.equal(field.plumes.length, 24)
  field.reset()
  assert.equal(field.plumes.length, 0)
})
