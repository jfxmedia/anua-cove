import assert from 'node:assert/strict'
import test from 'node:test'
import { Scene } from 'three'
import { TidePool } from '../src/tide-pool.js'
import { sandBounds } from '../src/wave-layout.js'
import { breakingFront } from '../src/breaking-front.js'
import { bankCapacity } from '../src/foam-bank.js'

const dt = 1 / 30
function channel(roaming = false) {
  const pool = new TidePool({ at: () => null }, false, {
    ...sandBounds,
    left: -1.5,
    south: -1.5,
    width: 3,
    span: 3,
    roaming,
  })
  const { model, bank } = pool
  const i = pool.index(0, 0)
  model.bed.fill(0)
  model.depth.fill(0.04)
  model.c.fill(0.63)
  pool.solid.fill(0)
  pool.weight.fill(1)
  pool.drift.lip.fill(0.85)
  const feed = (rise = 0.24) => bank.feed(pool, i, rise, 4, 0.74, 0.24, dt)
  return { pool, bank, model, i, feed }
}

test('foam needs moving air-bearing water, with no renewal from a static or falling patch', () => {
  const { pool, bank, model, i, feed } = channel()
  feed(0)
  feed(-0.45)
  model.c.fill(0)
  feed()
  model.depth[i] = 0.001
  model.c[i] = 0.7
  feed()
  assert.equal(bank.live.length, 0)
  model.depth[i] = 0.04
  const air = model.c.slice(),
    water = model.depth.slice()
  feed()
  bank.advance(pool, dt)
  assert(bank.live.length > 1)
  const fresh = bank.live[0]
  const liquid = fresh.liquid
  for (let j = 0; j < 15; j++) bank.advance(pool, dt)
  assert(fresh.liquid < liquid)
  for (let j = 0; j < 180; j++) bank.advance(pool, dt)
  assert.equal(bank.live.length, 0)
  assert.deepEqual(model.c, air)
  assert.deepEqual(model.depth, water)
})

test('a squeezed pair thickens, sheds liquid downhill and conserves pair momentum', () => {
  const { bank, feed } = channel()
  feed()
  const [p, q] = bank.live
  Object.assign(p, { x: 0, z: 0, level: 0.012 })
  Object.assign(q, { x: 0.015, z: 0, level: 0.005 })
  for (const a of [p, q])
    Object.assign(a, {
      ax: 0,
      az: 0,
      volume: a.liquid + a.air,
      height: 0,
      shade: 0,
      slopeX: 0,
      slopeZ: 0,
    })
  const before = p.liquid + q.liquid
  const high = p.liquid
  bank.join(p, q, dt)
  assert(p.ax < 0 && q.ax > 0)
  assert(p.slopeX > 0 && q.slopeX < 0 && !p.slopeZ && !q.slopeZ)
  assert(Math.abs(p.volume * p.ax + q.volume * q.ax) < 1e-12)
  assert(p.height > 0 && q.height > 0 && q.shade > 0)
  assert(p.liquid < high && Math.abs(p.liquid + q.liquid - before) < 1e-14)
  p.ax = q.ax = 0
  q.x = 0.045
  bank.join(p, q, dt)
  assert(p.ax > 0 && q.ax < 0)
  p.ax = q.ax = 0
  q.x = 0.09
  bank.join(p, q, dt)
  assert.equal(p.ax, 0)
})

test('a dry wall banks the moving film and reversing flow collects the surviving parcels', () => {
  const { pool, bank, model, i, feed } = channel()
  model.u.fill(0.58)
  for (let j = (i % pool.w) + 1; j < model.n; j += pool.w) {
    pool.solid[j] = 1
    model.depth[j] = 0
  }
  feed()
  bank.advance(pool, dt)
  const p = bank.live[0]
  const fresh = p.height
  for (let j = 0; j < 9; j++) {
    feed()
    bank.advance(pool, dt)
  }
  assert(bank.live.every((q) => q.x < pool.dx))
  assert(p.height > fresh)
  const atWall = p.x
  model.u.fill(-0.54)
  for (let j = 0; j < 9; j++) bank.advance(pool, dt)
  assert(bank.live.includes(p) && p.x < atWall - 0.05)
})

test('the rolling window keeps world positions and turning off particles clears both stored and visible foam', () => {
  const { pool, bank, feed } = channel(true)
  const shore = { roaming: pool, windowActive: true }
  const front = breakingFront(new Scene(), shore, {})
  feed()
  bank.advance(pool, dt)
  const p = bank.live[0]
  const before = [p.x, p.z]
  pool.time = 1
  pool.move(pool.bounds.left + pool.dx, pool.bounds.south, 1)
  assert.deepEqual([p.x, p.z], before)
  pool.resolve()
  front.step(1, { x: 0, z: 0 })
  front.cull()
  const geometry = front.mesh.geometry
  assert(geometry.instanceCount > 0)
  const { parcel, foam } = geometry.attributes
  assert.equal(foam.getW(0), -3)
  assert(foam.getY(0) > 0 && parcel.getY(0) > 0.04)
  shore.windowActive = false
  front.step(1, { x: 0, z: 0 })
  front.cull()
  assert.equal(geometry.instanceCount, 0)
  pool.setParticles(false)
  assert.equal(bank.live.length, 0)
  assert(bank.credit.every((v) => v === 0))
  pool.setParticles(true)
  assert.equal(bank.live.length, 0)
  pool.dispose()
})

test('saturated sources cannot exceed the geometry allocation or leak volume into the next reset', () => {
  const { pool, bank, feed } = channel()
  for (let j = 0; j < bankCapacity; j++) feed()
  assert.equal(bank.live.length, bankCapacity)
  const original = { ...bank.live[0] }
  pool.reset()
  assert.equal(bank.live.length, 0)
  pool.model.depth.fill(0.04)
  pool.model.c.fill(0.63)
  pool.drift.lip.fill(0.85)
  feed()
  assert.deepEqual(bank.live[0], original)
})
