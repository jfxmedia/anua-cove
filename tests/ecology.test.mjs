import test from 'node:test'
import assert from 'node:assert/strict'
import { Scene, Vector2, Vector3 } from 'three'
import { BrushField } from '../src/brush.js'
import { Walker } from '../src/physics.js'
import { land, station } from '../src/coast.js'
import { leafDew } from '../src/dew.js'

const idle = { forward: 0, side: 0 }
test('ballistic jump clears the trail, cannot double-jump and settles smoothly', () => {
  for (const hz of [30, 60, 120]) {
    const p = new Walker([], () => {})
    assert(p.jump(0))
    let top = 0
    for (let i = 1; i <= hz; i++) {
      p.move(idle, 1 / hz, i / hz)
      top = Math.max(top, p.lift)
      if (i == 5) assert(!p.jump(0.1))
    }
    assert(Math.abs(top - 0.562) < 0.004)
    assert.equal(p.lift, 0)
    assert.equal(p.airborne, false)
    assert.equal(p.landing, 0)
    assert.equal(p.jumps, 1)
    assert(p.jump(1))
    p.reset()
    assert(!p.airborne && p.lift === 0)
  }
})
test('a jump in the sea has two impacts and no airborne footfalls', () => {
  const hits = [],
    p = new Walker([], (...p) => hits.push(p))
  p.x = -1
  p.z = -6
  p.y = land(p.x, p.z) + 1.62
  assert(p.jump(1.2))
  p.move({ forward: 1, side: 0 }, 0.25, 1.45)
  assert(p.lift > 0 && p.lift < 0.49)
  assert.equal(p.strideMetres, 0)
  p.move(idle, 0.62, 2.07)
  assert.equal(p.waterLandings, 1)
  assert.equal(p.splashes, 0)
  assert.equal(p.wetSteps, 0)
  assert.equal(hits.length, 2)
  assert(hits[1][3] > hits[0][3] && hits[1][1] < hits[0][1])
})
test('only intersecting blades part, hold their length and settle independently', () => {
  const a = new BrushField()
  const body = [{ a: new Vector3(0, 0.8, 0), b: new Vector3(0, 1.4, 0), radius: 0.17 }]
  function blade(x, y) {
    const id = a.register(x, y - 1, 0)
    a.sample(id, x, y, 0, 0.04)
    return a.hinges[id]
  }
  const left = blade(-0.09, 1.1),
    right = blade(0.09, 1.1)
  const high = blade(0.01, 2.3),
    far = blade(0.22, 1.1)
  for (let i = 0; i <= 18; i++) a.step(body, i / 60)
  assert.equal(a.active.size, 2)
  assert(left.angle.z > 0.1 && right.angle.z < -0.1)
  assert(high.rotation.w === 1 && far.rotation.w === 1)
  const tip = new Vector3(0, 1, 0).applyQuaternion(right.rotation).add(right.pivot)
  assert(Math.abs(tip.distanceTo(right.pivot) - 1) < 1e-7)
  a.step([], 19 / 60)
  assert(right.angle.z < -0.09)
  for (let i = 20; i < 151; i++) a.step([], i / 60)
  assert.equal(a.active.size, 0)
  assert.deepEqual(right.rotation.toArray(), [0, 0, 0, 1])
  a.dispose()
})
test('swept limbs brush thin leaves between frames at 30 and 60 Hz', () => {
  const sweep = (hz) => {
    const a = new BrushField()
    const id = a.register(0, 0, 0)
    a.sample(id, 0.015, 1, 0, 0.025)
    const hand = new Vector3()
    const rig = [{ a: hand, b: hand, radius: 0.047 }]
    for (let i = 0; i <= hz / 10; i++) {
      hand.set(0.045, 1, -0.45 + (9 * i) / hz)
      a.step(rig, i / hz)
    }
    const deflection = a.hinges[id].angle.length()
    a.reset()
    assert.equal(a.hinges[id].rotation.w, 1)
    a.dispose()
    return deflection
  }
  const slow = sweep(30),
    fast = sweep(60)
  assert(slow > 0.002 && fast > 0.002)
  assert(Math.abs(slow - fast) < 0.02)
})
test('contact shakes dew from flexible tips. Drops separate, fall and land', () => {
  const a = new BrushField(),
    p = new Walker([], () => {}),
    world = new Scene()
  const tips = Array.from({ length: 20 }, (_, i) => ({
    x: p.x + i * 0.006,
    z: p.z - 0.073,
    y: p.y - 0.12,
    flex: 0.46,
    h: 0.82,
    wind: 1,
  }))
  const body = [{ a: new Vector3(p.x, p.y - 0.3, p.z), b: new Vector3(p.x, p.y, p.z), radius: 0.15 }]
  for (const tip of tips) {
    tip.id = a.register(tip.x, tip.y - 1, tip.z)
    a.sample(tip.id, tip.x, tip.y, tip.z, 0.04)
  }
  const d = leafDew(world, {}, { value: new Vector2(720, 360) }, a, tips)
  for (let i = 0; i <= 66; i++) {
    a.step(body, i / 60)
    d.step(i / 60, 8.5)
    if (i === 13) assert(d.stats.shaken > 0 && d.stats.falling > 0)
  }
  assert(d.stats.landed > 1)
  d.reset()
  assert.equal(d.stats.landed, 0)
  a.dispose()
})
test('the authored walk line has no steps between survey stations', () => {
  let h = land(station(5), 5)
  for (let j = 1; j <= 1300; j++) {
    const z = 5 + j / 100,
      next = land(station(z), z)
    assert(Math.abs(next - h) < 0.012)
    h = next
  }
})
