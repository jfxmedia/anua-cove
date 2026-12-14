import test from 'node:test'
import assert from 'node:assert/strict'
import { Scene, Vector2 } from 'three'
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
test('the brush parts on both sides, holds while standing and recovers after passage', () => {
  const a = new BrushField(),
    p = new Walker([], () => {})
  const left = p.x - 0.29,
    right = p.x + 0.29,
    z = p.z
  for (let i = 0; i <= 18; i++) a.step(p, i / 60)
  const A = a.read(left, z, []),
    B = a.read(right, z, [])
  assert(A[0] < -0.58 && B[0] > 0.58 && B[2] > 0.59)
  assert.deepEqual(a.read(2, z, []), [0, 0, 0])
  p.z -= 2
  a.step(p, 19 / 60)
  assert(a.read(right, z, [])[0] > 0.4)
  for (let i = 20; i < 151; i++) a.step(p, i / 60)
  assert.deepEqual(a.read(right, z, []), [0, 0, 0])
  a.reset()
  assert.equal(a.active.size, 0)
  a.dispose()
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
  const d = leafDew(world, {}, { value: new Vector2(720, 360) }, a, tips)
  for (let i = 0; i <= 66; i++) {
    a.step(p, i / 60)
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
