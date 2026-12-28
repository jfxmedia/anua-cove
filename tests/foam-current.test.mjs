import assert from 'node:assert/strict'
import test from 'node:test'
import { TidePool } from '../src/tide-pool.js'
import { poolBounds, sandBounds, shoreWindow } from '../src/wave-layout.js'

const dt = 1 / 30
const coasts = [poolBounds, sandBounds, { ...shoreWindow, left: 38, south: 16 }]

// Sample an identical local current with each grid's real cell spacing.
// A velocity difference in cells would inflate curl on the coarser coast.
function measure(bounds, { depth, ledge = false, turn = 0, closing = 0, rise = 0, speed = 0.72 }) {
  const basin = new TidePool({ at: () => null }, false, bounds)
  basin.setParticles(false)
  const { w, h, dx, model, solid, weight, previousDepth } = basin
  const i = Math.floor(h / 2) * w + Math.floor(w / 2)
  const { u, c } = model
  model.depth.fill(depth)
  model.bed.fill(0)
  basin.base.fill(0)
  solid.fill(0)
  weight.fill(1)
  if (ledge) solid[i - w] = 1
  previousDepth.fill(depth - rise * dt)
  u.fill(speed)
  u[i - w] += dx * turn
  u[i + w] -= dx * turn
  u[i - 1] += dx * closing
  u[i + 1] -= dx * closing
  const velocity = u.slice()
  basin.whitewater(dt)
  assert.deepEqual(u, velocity)
  assert.equal(model.depth[i], depth)
  const air = c[i]
  assert.equal(basin.front[i], 0, 'no collapsing lip')
  u.fill(0)
  for (let j = 0; j < 30; j++) basin.whitewater(dt)
  assert(Math.abs(c[i] - air * Math.exp(-0.81)) < 1e-7, 'stale shear cannot refill a quiet cell')
  basin.dispose()
  return air
}

test('rock pool, fixed beach and roaming shore entrain the same air under the same forcing', () => {
  for (const forcing of [
    { depth: 0.035, ledge: true, turn: 3 },
    { depth: 0.11, turn: 3 },
    { depth: 0.06, rise: 0.10, closing: 2 },
  ]) {
    const values = coasts.map((bounds) => measure(bounds, forcing))
    assert(values[0] > 0.01)
    for (const air of values) assert(Math.abs(air - values[0]) < 1e-6)
  }
})

test('uniform motion, slack water, spreading backwash and dry ledges supply no new foam', () => {
  for (const bounds of coasts) {
    for (const forcing of [
      { depth: 0.035, ledge: true },
      { depth: 0.09, rise: 0.2 },
      { depth: 0.09, speed: 0 },
      { depth: 0.035, closing: -2, rise: -0.1 },
      { depth: 0.001, turn: 4, ledge: true },
    ]) assert.equal(measure(bounds, forcing), 0)
  }
})
