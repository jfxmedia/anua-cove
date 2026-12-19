import assert from 'node:assert/strict'
import test from 'node:test'
import { smooth } from '../src/coast.js'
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
