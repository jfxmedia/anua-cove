import assert from 'node:assert/strict'
import test from 'node:test'
import { smooth } from '../src/coast.js'
import { sandCover } from '../src/sand-water.js'
import { TidePool } from '../src/tide-pool.js'
import { sandBounds, shoreWindow } from '../src/wave-layout.js'

// Compare the original full-grid calculation, including its accumulation order.
function checkDrainage(pool) {
  const { model, dt, dx, base, solid, weight, permeability } = pool
  const depth = model.depth
  for (let i = 0; i < depth.length; i++) depth[i] = i % 3 === 0 ? 0 : i % 3 === 1 ? 1e-7 : 0.032
  const expected = depth.slice()
  let total = 0
  for (let i = 0; i < depth.length; i++) {
    if (depth[i] <= 0 || solid[i] || base[i] <= 0) continue
    const rate = 0.002 + 0.006 * permeability[i]
    const seep = Math.min(depth[i], dt * rate * smooth(0, 0.07, base[i]) * weight[i])
    expected[i] -= seep
    total += seep
  }
  assert(total > 0)
  const volume = pool.stats.infiltrated + total * dx * dx
  pool.infiltrate()
  assert.deepEqual(depth, expected)
  assert.equal(pool.stats.infiltrated, volume)
}

test('sand drainage matches the full grid at both time steps and after editing the bed', () => {
  for (const compact of [false, true]) {
    const pool = new TidePool({ at: () => null }, compact, sandBounds)
    checkDrainage(pool)
    pool.base.fill(0.04)
    pool.solid.fill(1, 0, pool.w * 8)
    pool.permeability.fill(0.5)
    pool.indexDrains()
    checkDrainage(pool)
    pool.dispose()
  }
})

test('a moving shore updates drainage on overlapping cells and new strips', () => {
  const rocks = { at: (x, z) => (x > -42 && z < 18 ? [-1, 1] : null) }
  const pool = new TidePool(rocks, false, { ...shoreWindow, left: -45, south: 14 })
  pool.advance(2)
  checkDrainage(pool)
  for (const [left, south] of [[-45.5, 13.25], [-45, 14], [-4, 61]]) {
    assert(pool.move(left, south, 2))
    checkDrainage(pool)
  }
  pool.dispose()
})

test('a moving survey keeps pore pressure at the same spot until it falls outside the window', () => {
  const pool = new TidePool({ at: () => null }, false, { ...shoreWindow, left: -7, south: -3.5 })
  pool.advance(2)
  const sites = pool.sandVents.sites
  const site = sites.find(s => s.x > -5 && s.x < -2 && Math.abs(s.z) < 1.5)
  assert(site)
  const { key, x, z, i } = site
  site.charge = 0.002
  pool.ground.water[i] = 0.001
  const stored = pool.ground.volume(pool.dx)
  pool.move(-6.75, -3.5, 2)
  const moved = sites.find(s => s.key === key)
  assert.deepEqual([moved.x, moved.z, moved.charge, moved.i], [x, z, 0.002, i - 2])
  assert.equal(pool.ground.water[i - 2], 0.001)
  assert(Math.abs(pool.ground.volume(pool.dx) - stored - pool.stats.groundExchange) < 1e-12)
  pool.move(-4, 61, 2)
  assert(!sites.some(s => s.key === key))
  pool.move(-7, -3.5, 2)
  const back = sites.find(s => s.key === key)
  assert.deepEqual([back.x, back.z, back.charge, back.age], [x, z, 0, -1])
  assert.equal(pool.ground.volume(pool.dx), 0)
  pool.dispose()
})

test('a full bed retains a thin sheet without recharging air, then recovers while parked', () => {
  const pool = new TidePool({ at: () => null }, false, sandBounds)
  const { model, ground, sandVents } = pool
  const site = sandVents.sites.find(s => pool.base[s.i] > 0.08)
  const i = site.i
  model.depth.fill(0)
  model.depth[i] = 0.012
  const cover = sandCover(pool, i, 0.3)
  ground.water[i] = ground.capacity[i] - 0.25 * pool.drainLimits[i]
  pool.infiltrate()
  const charge = site.charge
  assert(Math.abs(charge - 0.25 * pool.drainLimits[i]) < 1e-11)
  const remaining = model.depth[i]
  pool.infiltrate()
  assert.equal(model.depth[i], remaining)
  assert.equal(site.charge, charge)
  assert(sandCover(pool, i, 0.3) > cover)
  assert.equal(sandCover(pool, i, 0), 0)
  assert.equal(sandCover(pool, i, 1), 1)
  pool.time = 0
  pool.stepTo(60, 0)
  assert(ground.water[i] > 0 && ground.water[i] < 0.1 * ground.capacity[i])
  assert.equal(model.depth[i], remaining)
  assert.equal(sandCover(pool, i, 0.3), cover)
  pool.infiltrate()
  assert.equal(model.depth[i], remaining - pool.drainLimits[i])
  pool.reset()
  assert.equal(ground.volume(pool.dx), 0)
  assert.equal(pool.stats.percolated, 0)
  pool.dispose()
})

test('a connected mound seeps through a retreating sheet without adding momentum or foam', () => {
  for (const compact of [false, true]) {
    const pool = new TidePool({ at: () => null }, compact, sandBounds)
    const { model, ground, stats, w, dx } = pool
    const { depth, u, v, c } = model
    const i = 8 * w + 8
    for (const step of [-1, 1, w, -w]) {
      pool.reset()
      depth.fill(0)
      pool.solid.fill(1)
      pool.weight.fill(1)
      pool.permeability.fill(1)
      const low = i + step, sealed = i - 2 * step
      pool.solid[i] = pool.solid[low] = pool.solid[sealed] = 0
      pool.base[i] = 0.15
      pool.base[low] = pool.base[sealed] = 0.025
      pool.indexDrains()
      ground.water[i] = ground.capacity[i]
      ground.water[low] = ground.capacity[low]
      const stored = ground.volume(dx)
      // An arriving sheet keeps the pressure below the surface.
      depth[low] = 0.02
      for (let t = 0; t < pool.stride; t++) pool.infiltrate()
      assert.equal(stats.exfiltrated, 0)
      assert(ground.water[low] > ground.capacity[low])
      depth[low] = 0.001
      u[low] = 0.6
      v[low] = -0.25
      c[low] = 0.4
      pool.infiltrate()
      assert(depth[low] > 0.001 && depth[low] <= 0.001 + 0.012 * pool.dt)
      assert(Math.abs(u[low] * depth[low] - 0.0006) < 1e-12)
      assert(Math.abs(v[low] * depth[low] + 0.00025) < 1e-12)
      assert(Math.abs(c[low] * depth[low] - 0.0004) < 1e-12)
      assert.equal(ground.water[sealed], 0)
      assert.equal(ground.intake[low], 0)
      assert(Math.abs(stats.exfiltrated - (depth[low] - 0.001) * dx * dx) < 1e-12)
      assert(Math.abs(ground.volume(dx) + stats.percolated + stats.exfiltrated - stored) < 1e-12)
    }
    pool.dispose()
  }
})

test('only soaked sand vents, once per exposure, with a bounded stream following runoff', () => {
  for (const compact of [false, true]) {
    const pool = new TidePool({ at: () => null }, compact, sandBounds)
    const { sandVents, model, dt } = pool
    const s = sandVents.sites.find(s => pool.base[s.i] > 0.08 && pool.permeability[s.i] > 0.8)
    assert(s)
    const { i } = s
    model.depth.fill(0)
    model.v[i] = -0.65
    pool.waterline.fill(-1)
    const tick = (d, time) => {
      for (let j = 0; j < Math.round(time / dt); j++) {
        model.depth[i] = d
        pool.infiltrate()
      }
    }
    const draw = (limit = 100) => {
      const points = []
      const field = { setXYZW() {} }
      const parcel = { setXYZW: (j, x, y, z, r) => points.push({ x, y, z, r }) }
      const count = sandVents.draw(pool, { parcel, left: field, right: field, roll: field, foam: field }, 0, limit)
      assert.equal(count, points.length)
      return points
    }
    tick(0.012, 0.03)
    tick(0, 0.3)
    assert.equal(draw().length, 0)
    tick(0.012, 0.6)
    assert(s.charge > 0 && s.charge <= 0.004)
    assert.equal(draw().length, 0)
    tick(0, 0.31)
    const beads = draw()
    assert(beads.length >= 4 && beads.every(p => p.z < s.z && p.r > 0))
    assert.deepEqual(beads, draw())
    assert.equal(draw(2).length, 2)
    assert.equal(s.charge, 0)
    assert.equal(model.volume(), 0)
    tick(0.012, 0.5)
    assert.equal(draw().length, 0)
    tick(0, 0.2)
    assert(draw().length > 0)
    tick(0, 1.5)
    assert.equal(draw().length, 0)
    tick(0.012, 0.5)
    pool.reset()
    assert(s.charge === 0 && s.age < 0)
    pool.solid[i] = 1
    pool.indexDrains()
    assert(!sandVents.sites.some(p => p.i === i))
    pool.dispose()
  }
})
