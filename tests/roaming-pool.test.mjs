import assert from 'node:assert/strict'
import { TidePool } from '../src/tide-pool.js'
import { shoreWindowMotion } from '../src/shore-window.js'
import { Vector2 } from 'three'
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
  const a = grid(436.25, -198)
  const b = grid(436.25, -198, true)
  for (const p of [a, b]) {
    assert(p.mouth.length > 0)
    p.advance(2)
    const { depth } = p.model
    const wet = () => depth.filter((h) => h > 0.001).length
    // On the surviving southern beach the first sheet is still arriving.
    // Follow its high point, the retreat, and the next arrival.
    for (let i = 1; i <= 45; i++) p.advance(2 + i / 30)
    const start = wet()
    for (let i = 46; i <= 108; i++) p.advance(2 + i / 30)
    const retreat = wet()
    for (let i = 109; i <= 126; i++) p.advance(2 + i / 30)
    assert(depth.every((h) => Number.isFinite(h) && h >= 0))
    assert(retreat < start && wet() > retreat)
  }
  assert.deepEqual(a.model.depth, b.model.depth)
  a.dispose()
  b.dispose()
})

swellTest('wet sand and stranded air stay on the same bed cells through scrolling and dry independently', () => {
  for (const compact of [false, true]) {
    const p = grid(436.25, -198, compact)
    p.advance(2)
    const sand = p.sandHistory
    const x = 440, z = -194, i = p.index(x, z)
    p.model.depth[i] = 0.02
    p.waterline[i] = 0.08
    p.model.c[i] = 0.5
    sand.update(p, 1)
    const start = sand.fields.map(a => a[i])
    assert(start[0] === 1 && start[1] === 1 && start[2] > 0.07 && start[3] >= 0.5)
    p.move(436.75, -198.5, 2)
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

swellTest('a short shoreline reversal remembers departed wet sand and decays foam without reviving water mass', () => {
  for (const compact of [false, true]) {
    const p = grid(436.25, -198, compact)
    p.advance(2)
    const sand = p.sandHistory
    // Use a real non-solid bed cell on the strip that will scroll out.
    const i = p.w * 24 + 2
    const { left, south } = p.bounds
    const x = left + 2.5 * p.dx, z = south + 24.5 * p.dx
    assert.equal(p.solid[i], 0)
    p.model.depth[i] = .02
    p.waterline[i] = .08
    p.model.c[i] = .5
    sand.update(p, 1)
    assert.equal(sand.wet[i], 1)
    assert(sand.foam[i] > .4)
    const original = sand.fields.map(a => a[i])
    p.move(left + .5, south, 2)
    assert.equal(p.index(x, z), -1)
    // Advance history time without visiting the departed cells.
    p.time += .5
    sand.update(p, 1)
    p.move(left, south, 2.5)
    const j = p.index(x, z)
    assert.equal(j, i)
    assert(Math.abs(sand.wet[j] - original[0] * Math.exp(-.5 / 16.5)) < 1e-6)
    assert(Math.abs(sand.film[j] - original[1] * Math.exp(-.5 * 1.24)) < 1e-6)
    assert(Math.abs(sand.foam[j] - original[3] * Math.exp(-.5 / 1.17)) < 1e-6)
    assert(Math.abs(sand.high[j] - (original[2] - .0075)) < 1e-6)
    assert.equal(p.model.c[j], 0, 'optical residue must not reintroduce transported air')
    assert(sand.recent.size <= sand.capacity)
    p.move(-4, 61, 3)
    assert.equal(sand.recent.size, 0, 'teleport clears recent history')
    p.dispose()
  }
})

swellTest('a real outer beach sleeps and wakes with its recent optical history, but never stale fluid', () => {
  const pool = grid(436.25, -198)
  const s = { w: 0, h: 0, cells: [], pages: 0, roaming: pool, surfOrigin: new Vector2(10000,10000) }
  const motion = shoreWindowMotion(s)
  const beach = { x: 440, z: -194 }
  assert(motion.advance(beach, 2))
  const sand = pool.sandHistory
  const i = pool.base.findIndex((y,j)=>y>.16 && y<.32 && !pool.solid[j] && pool.weight[j]===1)
  assert(i>=0)
  const { left, south } = pool.bounds
  const x = left + (i % pool.w + .5)*pool.dx
  const z = south + (Math.floor(i/pool.w) + .5)*pool.dx
  pool.model.depth[i] = 0
  sand.update(pool, 1)
  sand.wet[i] = .9
  sand.film[i] = .7
  sand.high[i] = .18
  sand.foam[i] = .5
  const at = sand.time
  assert(!motion.advance({ x: 458, z: 160 }, 2.5))
  assert(!s.windowActive && sand.recent.size>0)
  assert(sand.fields.every(field=>field.every(value=>value===0)))
  assert(motion.advance(beach, 5))
  const j = pool.index(x,z)
  assert(j>=0)
  const dt = 5-at
  assert(Math.abs(sand.wet[j]-.9*Math.exp(-dt/16.5))<1e-6)
  assert(Math.abs(sand.film[j]-.7*Math.exp(-dt*1.24))<1e-6)
  assert(Math.abs(sand.foam[j]-.5*Math.exp(-dt/1.17))<1e-6)
  assert(pool.model.c[j]===0)
  assert(!motion.advance({ x: 458, z: 160 }, 5.1))
  motion.reset()
  assert.equal(sand.recent.size,0)
  pool.dispose()
})

swellTest('walking between bank ticks does not release foam from wet rock', () => {
  for (const compact of [false, true]) {
    const p = grid(-45, 14, compact)
    const { drift, model, w, dt } = p
    p.setParticles(false)
    p.advance(2)
    const x = -42.4375, z = 15.4375
    const i = p.index(x, z)
    assert(p.solid[i - w] && !p.solid[i])
    model.bed[i] = 0
    model.depth[i] = 0.02
    model.u[i] = 0.18
    model.v[i] = 0
    drift.lip[i] = drift.film[i] = 0.25
    drift.bank(p, 1 / 30)
    const [site, grip] = drift.contacts
    assert.equal(site, i)
    assert(grip > 0 && grip < 1)
    // One site leaves the left edge; a flat offset alone would wrap it
    // onto the preceding row. A second one leaves through the top.
    drift.contacts.push(3 * w + 1, 0.3, w + 12, 0.25)
    p.move(-44.5, 14.25, 2)
    const j = p.index(x, z)
    assert.deepEqual(drift.contacts, [j, grip])
    for (const path of drift.fields) path.fill(0)
    p.time += dt
    drift.advance(p)
    for (const phase of [0, 2]) {
      assert(Math.abs(drift.fields[phase][j] - 0.18 * dt * (1 - grip)) < 1e-8)
    }
    p.move(-4, 61, p.time)
    assert.deepEqual(drift.contacts, [])
    p.dispose()
  }
})
