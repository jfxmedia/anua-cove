import assert from 'node:assert/strict'
import test from 'node:test'
import { Scene } from 'three'
import { TidePool } from '../src/tide-pool.js'
import { sandBounds } from '../src/wave-layout.js'
import { breakingFront } from '../src/breaking-front.js'
import { bankCapacity } from '../src/foam-bank.js'
import { smooth } from '../src/coast.js'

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

test('separating flow draws a connected, narrowing web from a wet wall and tears it on retreat', () => {
  const { pool, model, i } = channel()
  const { trails, drift, w } = pool
  const front = breakingFront(new Scene(), { sand: pool }, {})
  drift.lip.fill(0)
  drift.lip[i] = 0.8
  pool.solid[i - 1] = 1
  model.depth[i - 1] = 0
  model.depth[i + 1] = 0.055
  model.u[i] = 0.26
  model.u[i + 1] = 0.85
  const before = model.c.slice()
  drift.bank(pool, dt)
  assert.equal(trails.live.length, 4)
  const [root, mid, , tip] = trails.live
  assert(mid.prev === root && root.grip > 0 && !tip.grip)
  const start = tip.x - root.x
  for (let k = 0; k < 3; k++) trails.advance(pool, dt)
  assert(tip.x - root.x > start)
  pool.waterline.set(model.depth)
  trails.paint(pool.bytes)
  front.step(1, { x: 0, z: 0 })
  front.cull()
  const { foam, parcel } = front.mesh.geometry.attributes
  const widths = [], covers = []
  for (let j = 0; j < front.mesh.geometry.instanceCount; j++)
    if (foam.getW(j) === -2) {
      widths.push(parcel.getW(j))
      covers.push(foam.getX(j))
    }
  // The middle is pulled hardest. The tip has entered slower water.
  assert.equal(widths.length, 3)
  assert(widths[1] < widths[0] && widths[1] < widths[2])
  // A thinning bridge must also withdraw from the raised geometry.
  const previous = tip.bridge
  tip.bridge = 0.25 * previous
  front.step(2, { x: 0, z: 0 })
  front.cull()
  const thinned = []
  for (let j = 0; j < front.mesh.geometry.instanceCount; j++)
    if (foam.getW(j) === -2) {
      const scale = thinned.length === 2 ? 0.5 : 1
      assert.equal(foam.getX(j), scale * covers[thinned.length])
      thinned.push(parcel.getW(j))
    }
  assert.deepEqual(thinned.slice(0, 2), widths.slice(0, 2))
  assert.equal(thinned[2], 0.5 * widths[2])
  tip.bridge = previous
  // The last link fails while both ends still float. Recompression
  // cannot repair a broken wall.
  assert(tip.prev)
  tip.x = tip.prev.x + 3.3 * tip.rest
  model.u.fill(0)
  trails.advance(pool, dt)
  assert.equal(tip.prev, null)
  assert(tip.vx < 0)
  tip.x = mid.x
  trails.advance(pool, dt)
  assert.equal(tip.prev, null)
  assert.deepEqual(model.c, before)
  assert(root.x > i % w - 0.5)
  pool.setParticles(false)
  assert(!trails.peeling.some(Boolean) && !trails.live.length)
  pool.dispose()
})

test('a still bank, dry exit or disabled particles cannot draw new links', () => {
  for (const mode of ['still', 'dry', 'disabled']) {
    const { pool, model, i } = channel()
    pool.drift.lip.fill(0)
    pool.drift.lip[i] = 0.85
    pool.solid[i - 1] = 1
    model.depth[i + 1] = mode === 'dry' ? 0 : 0.07
    if (mode !== 'still') {
      model.u[i] = 0.31
      model.u[i + 1] = 0.88
    }
    if (mode === 'disabled') pool.setParticles(false)
    pool.drift.bank(pool, dt)
    assert.equal(pool.trails.live.length, 0, mode)
    pool.dispose()
  }
})

test('a strong collision lifts part of the bank, then gravity returns it to the moving surface', () => {
  for (const mode of ['parallel', 'opposing', 'wall', 'submerged']) {
    const { pool, model, bank, i } = channel()
    const wall = mode === 'wall' || mode === 'submerged'
    if (wall) {
      pool.solid[i + 1] = 1
      model.bed[i + 1] = mode === 'wall' ? 0.15 : 0.012
    }
    model.u[i] = 1.2
    const before = model.depth.slice()
    bank.feed(pool, i, 0.6, 5, 0.9, 0.83, dt, mode === 'opposing' ? 1 : 0)
    const lifted = bank.live.filter(p => p.y !== null)
    assert(lifted.length < bank.live.length)
    assert.equal(!!lifted.length, mode === 'opposing' || mode === 'wall')
    if (lifted.length) {
      const drop = lifted[0], up = drop.up
      bank.advance(pool, dt)
      assert(drop.y > model.depth[i] && drop.up < up)
      for (let k = 0; k < 12; k++) bank.advance(pool, dt)
      assert(!bank.live.some(p => p.y !== null))
      assert(bank.live.includes(drop) && drop.height > 0)
    }
    assert.deepEqual(model.depth, before)
    pool.dispose()
  }
})

test('translation keeps a bank round, while separating neighbours pull it into an oval', () => {
  const { bank, feed, model, pool } = channel()
  model.u.fill(0.55)
  feed()
  const [a, b] = bank.live
  bank.live.length = 2
  a.x = b.x = 0
  a.z = 0
  b.z = 0.03
  bank.advance(pool, dt)
  assert.equal(a.bendX, 0)
  assert.equal(a.bendZ, 0)
  a.v = -0.25
  b.v = 0.25
  bank.advance(pool, dt)
  assert(a.bendX < 0 && a.bendX >= -0.19)
  assert.equal(a.bendX, b.bendX)
  const stretched = a.bendX
  bank.live.length = 1
  bank.advance(pool, dt)
  assert(a.bendX > stretched && a.bendX < 0)
})

test('a wet root slides tangentially but repeated outward pull peels it loose for good', () => {
  const { pool, model, i } = channel()
  const { trails, drift, w } = pool
  pool.solid[i - 1] = 1
  model.depth[i - 1] = 0
  model.depth[i + 1] = 0.055
  model.u[i] = 0.26
  model.u[i + 1] = 0.85
  drift.bank(pool, dt)
  const root = trails.live.find(p => p.grip && Math.round(p.x) + w * Math.round(p.z) === i)
  assert(root)
  const start = root.z
  model.u.fill(0)
  model.v.fill(0.4)
  trails.live = [root]
  trails.advance(pool, dt)
  assert(root.z > start && root.grip && root.peelWork === 0)
  model.v.fill(0)
  model.u.fill(0.7)
  trails.advance(pool, dt)
  assert(root.grip > 0 && root.peelWork > 0)
  for (let k = 0; k < 8; k++) trails.advance(pool, dt)
  assert(trails.live.includes(root) && !root.grip)
  model.u.fill(0)
  trails.advance(pool, dt)
  assert.equal(root.grip, 0)
})

test('a returning thread thins at the tip and the rising face covers each end locally', () => {
  for (const roaming of [false, true]) {
    const { pool, model, i } = channel(roaming)
    const { trails, drift } = pool
    pool.solid[i - 1] = 1
    model.depth[i - 1] = 0
    model.depth[i + 1] = 0.055
    model.u[i] = 0.26
    model.u[i + 1] = 0.85
    drift.bank(pool, dt)
    const [root, , , tip] = trails.live
    assert(root.grip && !tip.grip)
    trails.live = [root, tip]
    tip.prev = null
    model.u.fill(0)
    model.depth.fill(0.04)
    model.depth[i - 1] = 0
    const step = 2 * pool.dt
    for (let j = 0; j < 6; j++) trails.advance(pool, step)
    const before = tip.strength
    tip.packed = 0.23
    trails.advance(pool, step)
    assert(tip.strength < before * 0.4)
    assert.equal(root.coherence, 1)
    model.depth[i + 1] = 0.17
    model.head.set(model.depth)
    trails.advance(pool, step)
    assert.equal(tip.coherence, 1, 'depth alone cannot bury a floating end')
    model.head[i + 1] -= 0.4 * pool.dt
    trails.advance(pool, step)
    assert(tip.coherence < 1 && tip.coherence > 0)
    assert.equal(root.coherence, 1)
    const faded = tip.coherence
    model.head[i + 1] = 0.18
    model.depth[i] = 0.17
    trails.advance(pool, step)
    assert.equal(tip.coherence, faded, 'falling water cannot restore lost foam')
    assert(root.coherence < 1)
    pool.dispose()
  }
})

test('a narrowing neck loses tension and a tear adds no pull across open water', () => {
  function pull(length, bridge) {
    const { pool, model, i } = channel()
    const { trails } = pool
    model.depth[i + 1] = 0.055
    model.u[i] = 0.3
    trails.peel(pool, i, 0.1, 0, 1, 0)
    model.u.fill(0)
    const [a, b] = trails.live
    trails.live.length = 2
    b.rest = 0.4
    b.x = a.x + length
    b.z = a.z
    b.bridge = bridge
    trails.advance(pool, dt)
    assert(a.strength && b.strength)
    assert.equal(a.vx + b.vx, 0)
    assert.equal(!!b.prev, length < 1.2)
    pool.dispose()
    return a.vx
  }
  const full = pull(0.5, 1), thin = pull(0.5, 0.2)
  assert(full > thin && thin > 0)
  assert.equal(pull(1.3, 1), 0)
})

test('an old root lets go as its rock floods and cannot latch on again', () => {
  const { pool, model, i } = channel()
  pool.solid[i - 1] = 1
  model.depth[i - 1] = 0
  model.depth[i + 1] = 0.055
  model.u[i] = 0.3
  pool.trails.peel(pool, i, 0.1, 1, 1, 0)
  const [root] = pool.trails.live
  model.u.fill(0)
  const grip = (cover) => {
    model.depth[i - 1] = cover
    pool.trails.advance(pool, dt)
    assert(pool.trails.live.includes(root))
    return root.grip
  }
  const dry = grip(0), thin = grip(0.007)
  assert(dry > thin && thin > 0)
  assert.equal(grip(0.007), thin)
  assert.equal(grip(0.013), 0)
  assert.equal(grip(0), 0)
  pool.dispose()
})

test('a rising lip overtakes slower strands without dragging sideways or erasing a sheltered root', () => {
  function overrun(speed, rise, hz = 60, crest = 0.8, age = 0.5) {
    const { pool, model, i } = channel()
    const { trails, roller } = pool
    model.u[i] = 0.3
    model.depth[i + 1] = 0.055
    trails.peel(pool, i, 0.1, 1, 1, 0)
    const [root, , , tip] = trails.live
    trails.live = [root, tip]
    tip.prev = null
    root.age = tip.age = age
    model.depth.fill(0.04)
    model.head.fill(0.04 - rise * pool.dt)
    model.u.fill(speed)
    model.v.fill(0.08)
    const z = tip.z
    for (let j = 0; j < model.n; j++) if (j % pool.w > i % pool.w) {
      pool.front[j] = 0.9
      roller.air[j] = 0.85
      roller.u[j] = crest
    }
    for (let k = 0; k < hz / 30; k++) trails.advance(pool, 1 / hz)
    assert.equal(root.coherence, 1)
    assert(Math.abs(tip.z - z - 0.08 / (30 * pool.dx)) < 1e-6)
    assert(model.c.every(c => Math.abs(c - 0.63) < 1e-6))
    pool.dispose()
    return tip.coherence
  }
  const still = overrun(0, 0.35), slow = overrun(0.3, 0.35)
  assert(still > 0 && still < slow && slow < 1)
  assert(Math.abs(slow - overrun(0.3, 0.35, 90)) < 1e-6)
  assert.equal(overrun(0.3, 0.35, 60, 0.8, 0), 1)
  assert.equal(overrun(0.9, 0.35), 1)
  assert.equal(overrun(0.1, -0.35), 1)
  assert.equal(overrun(0, 0.35, 60, 0), 1)
})

test('a tongue of new water opens the old web locally and leaves two floating groups', () => {
  const { pool, model, i } = channel()
  const { trails, roller, w } = pool
  model.u[i] = 0.3
  model.depth[i + 1] = 0.055
  trails.peel(pool, i, 0.1, 0, 1, 0)
  model.u.fill(0)
  model.depth.fill(0.04)
  model.head.set(model.depth)
  trails.live.length = 3
  const [left, middle, right] = trails.live
  const x = i % w, z = Math.floor(i / w)
  for (const [k, p] of trails.live.entries()) {
    p.x = x + k - 1
    p.z = z
    p.age = 0.4
    p.rest = 1
  }
  roller.v[i] = 0.8
  roller.air[i] = pool.front[i] = 0.9
  model.head[i] -= 0.35 * pool.dt
  for (let k = 0; k < 6; k++) trails.advance(pool, 1 / 60)
  assert(middle.strength > 0 && middle.strength < 0.1)
  assert.equal(middle.prev, null)
  assert.equal(right.prev, null)
  assert(left.strength > 0.5 && right.strength > 0.4)
  trails.paint(pool.bytes)
  const at = col => pool.bytes[4 * (3 * col + 1 + (3 * z + 1 + pool.h) * 3 * w)]
  assert(at(x) < 0.15 * Math.min(at(x - 1), at(x + 1)))
  pool.front[i] = roller.air[i] = 0
  trails.advance(pool, 1 / 60)
  assert.equal(right.prev, null)
  pool.dispose()
})


test('parcel drag and mobility are cached only for the current solved cell and step', () => {
  const { pool, bank, model, feed } = channel()
  bank.advance(pool, dt)
  assert.equal(bank.cellStamp, null)
  feed()
  assert(bank.live.length > 1)
  for (const [timeStep, depth, peak] of [[dt, .04, 0], [dt / 2, .018, .024], [dt * 1.4, .008, .017]]) {
    model.depth.fill(depth)
    pool.drift.peaks.fill(peak)
    bank.advance(pool, timeStep)
    const ground = bank.live.filter(p => p.y === null)
    assert(ground.length > 0)
    for (const p of ground) {
      const i = p.cell
      const grip = smooth(0, .01, pool.drift.peaks[i] - model.depth[i])
      assert.equal(bank.cellStamp[i], bank.cellEpoch)
      assert.equal(bank.cellDrag[i], 1 - Math.exp(-timeStep * (15 + 22 * grip)))
      assert.equal(bank.cellMobility[i], (1 - .82 * grip) * smooth(.001, .011, model.depth[i]))
    }
  }
  bank.cellEpoch = 0xffffffff
  bank.advance(pool, dt)
  assert.equal(bank.cellEpoch, 1)
  for (const p of bank.live) if (p.y === null) assert.equal(bank.cellStamp[p.cell], 1)
})

test('recycled parcels rejoin the flow with the same motion and forces as fresh ones', () => {
  const used = channel()
  used.feed()
  used.bank.advance(used.pool, dt)
  const old = new Set(used.bank.live)
  used.model.depth.fill(0)
  used.bank.advance(used.pool, dt)
  assert.equal(used.bank.live.length, 0)
  used.bank.reset()
  const fresh = channel()
  for (const { model, feed, bank, pool } of [used, fresh]) {
    model.depth.fill(.04)
    model.u.fill(.26)
    feed()
    bank.advance(pool, dt)
  }
  assert(used.bank.live.some(p => old.has(p)))
  assert.deepEqual(used.bank.live, fresh.bank.live)
})
