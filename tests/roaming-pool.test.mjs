import assert from 'node:assert/strict'
import { TidePool } from '../src/tide-pool.js'
import { shoreWindow } from '../src/wave-layout.js'
import { swellTest } from './swell-fixture.mjs'

function grid(left, south, compact = false) {
  const profile = {
    visits: 0,
    at(x, z) {
      this.visits++
      return Math.abs(x + 42.5) < 0.45 && Math.abs(z - 15) < 0.32 ? [-1, 0.6] : null
    },
  }
  return new TidePool(profile, compact, { ...shoreWindow, left, south })
}

swellTest('a moving beach keeps the overlapping currents, foamy water, rocks and rafts in place', () => {
  const p = grid(-45, 14)
  const { model, mouth, trails, dx } = p
  const { depth, u, v, c, bed } = model
  const initial = model.volume()
  p.advance(2)
  const i = p.index(-42.4375, 16.8125)
  c[i] = 0.71
  u[i] = 0.55
  v[i] = -0.24
  p.roller.air[i] = 0.46
  p.roller.ridge[i] = 0.018
  p.drift.film[i] = 0.33
  p.drift.lip[i] = 0.51
  p.drift.drawn[i] = 0.27
  p.drift.peaks[i] = 0.032
  p.roller.u[i] = -0.31
  p.roller.v[i] = 0.63
  const raft = {
    x: i % p.w,
    z: Math.floor(i / p.w),
    age: 0.2,
    life: 1,
    radius: 1.6,
    strength: 0.8,
  }
  trails.live.push(raft)
  const at = (i) => [
    bed[i],
    depth[i],
    u[i],
    v[i],
    c[i],
    p.previousDepth[i],
    p.mean[i],
    p.waterline[i],
    p.roller.air[i],
    p.drift.film[i],
    p.drift.lip[i],
    p.drift.drawn[i],
    p.drift.peaks[i],
    p.roller.u[i],
    p.roller.ridge[i],
    p.roller.v[i],
  ]
  const original = at(i)
  const edge = mouth.find(({ x, z }) => x === -44.9375 && z === 14.0625)
  for (const [x, z] of [
    [-45.5, 13.25],
    [-45, 14],
    [-44.5, 13.25],
    [-45, 14],
  ]) {
    const scans = p.profile.visits
    assert(p.move(x, z, 2))
    assert.equal(p.profile.visits - scans, 60 * 60 - 56 * 54)
    assert.equal(p.model, model)
    assert.equal(p.mouth, mouth)
    assert.equal(p.model.depth, depth)
    assert(p.advance(2))
    assert.equal(model.stats.steps, 1)
    assert.deepEqual(at(p.index(-42.4375, 16.8125)), original)
    assert(trails.live.includes(raft))
    assert.equal(x + (raft.x + 0.5) * dx, -42.4375)
    assert.equal(z + (raft.z + 0.5) * dx, 16.8125)
    assert(Math.abs(model.volume() - initial - p.stats.exchange + p.stats.infiltrated) < 1e-10)
    for (const cell of mouth) assert.equal(p.index(cell.x, cell.z), cell.i)
    if (x === -45.5) {
      assert.equal(mouth.find((a) => a.x === edge.x && a.z === edge.z).coeff, edge.coeff)
      const fresh = grid(x, z)
      assert.deepEqual(p.model.bed, fresh.model.bed)
      assert.deepEqual(p.permeability, fresh.permeability)
      assert.deepEqual(p.rock, fresh.rock)
      assert.deepEqual(mouth, fresh.mouth)
      assert(depth[0] > 0 && c[0] === 0 && Math.fround(depth[0]) === p.previousDepth[0])
      fresh.dispose()
    }
  }
  assert(!p.move(-45, 14, 2))
  assert(!p.advance(2))
  p.dispose()
})

swellTest('a moving window cuts only the strand that lost its endpoint', () => {
  const p = grid(-45, 14)
  p.advance(2)
  const edge = { x: 1.75, z: 10 }
  const middle = { x: 2.5, z: 10, prev: edge }
  const end = { x: 3.25, z: 10, prev: middle }
  p.trails.live.push(edge, middle, end)
  p.move(-45 + p.dx, 14, 2)
  assert(!p.trails.live.includes(edge))
  assert.equal(middle.prev, null)
  assert.equal(end.prev, middle)
  p.dispose()
})

swellTest(
  'teleport, rewind and reset restart the roaming grid at the new beach on both profiles',
  () => {
    const p = grid(-45, 14, true)
    const fresh = grid(-4, 61)
    assert.equal(p.w, 60)
    assert.equal(p.h, 60)
    assert.equal(p.dt, 1 / 120)
    assert.equal(p.dx, 0.125)
    p.advance(4)
    p.model.c.fill(1)
    p.trails.live.push({ x: 3, z: 4 })
    p.move(-4, 61, 5)
    p.advance(5)
    assert.equal(p.trails.live.length, 0)
    fresh.advance(5)
    assert.deepEqual(p.model.depth, fresh.model.depth)
    p.move(-4, 61, 1)
    p.advance(1)
    fresh.advance(1)
    assert.deepEqual(p.model.v, fresh.model.v)
    assert.deepEqual(p.bytes, fresh.bytes)
    p.reset()
    p.move(-4, 61, 1)
    assert(p.advance(1))
    assert.deepEqual(p.bytes, fresh.bytes)
    p.dispose()
    fresh.dispose()
  },
)

swellTest('the mountain shore outside the wave chart floods and drains on both profiles', () => {
  const a = grid(596.25, -223.25)
  const b = grid(596.25, -223.25, true)
  for (const p of [a, b]) {
    assert(p.mouth.length > 0)
    p.advance(2)
    const { depth } = p.model
    const wet = () => depth.filter((h) => h > 0.001).length
    const start = wet()
    // Follow the retreat through the next run-up. The initial 200 ms
    // only contain the outgoing sheet on this section of shore.
    for (let i = 1; i <= 72; i++) p.advance(2 + i / 30)
    const retreat = wet()
    for (let i = 73; i <= 90; i++) p.advance(2 + i / 30)
    assert(depth.every((h) => Number.isFinite(h) && h >= 0))
    assert(retreat < start && wet() > retreat)
  }
  assert.deepEqual(a.model.depth, b.model.depth)
  a.dispose()
  b.dispose()
})

swellTest('wet sand and stranded air stay on the same bed cells through scrolling and dry independently', () => {
  for (const compact of [false, true]) {
    const p = grid(596.25, -223.25, compact)
    p.advance(2)
    const sand = p.sandHistory
    const x = 600, z = -219.276, i = p.index(x, z)
    p.model.depth[i] = 0.02
    p.waterline[i] = 0.08
    p.model.c[i] = 0.5
    sand.update(p, 1)
    const start = sand.fields.map(a => a[i])
    assert(start[0] === 1 && start[1] === 1 && start[2] > 0.07 && start[3] >= 0.5)
    p.move(596.75, -223.75, 2)
    const j = p.index(x, z)
    assert.notEqual(j, i)
    assert.deepEqual(sand.fields.map(a => a[j]), start)
    assert(sand.fields.every(a => a[p.w - 1] === 0))
    p.model.depth[j] = 0
    p.time += 1
    sand.update(p, 1)
    assert(sand.wet[j] > sand.film[j] && sand.wet[j] < 1)
    assert(sand.foam[j] > 0 && sand.foam[j] < start[3])
    assert.equal(p.model.depth[j], 0)
    p.move(-4, 61, 4)
    assert(sand.fields.every(a => a.every(value => value === 0)))
    p.dispose()
  }
})
