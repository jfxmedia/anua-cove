import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bubbleLayer, FoamDrift } from '../src/foam-drift.js'
import { ShallowWater } from '../src/shallow-water.js'

const i = 12, w = 5, dt = 1 / 30
function sheet(d) {
  const model = new ShallowWater(w, w, 0.1)
  model.depth.fill(d)
  const field = () => new Float32Array(model.n)
  return {
    w, model, dx: model.dx, drift: new FoamDrift(model.n),
    front: field(), shear: field(), solid: field(), weight: field().fill(1),
  }
}

test('a passing lip releases a bounded share of submerged air after the compression', () => {
  function released(d, shear = 0) {
    const pool = sheet(d)
    const { drift, model, front } = pool
    model.c[i] = 0.6
    pool.shear[i] = shear
    front[i] = 1
    drift.spread(pool, dt)
    assert.equal(drift.film[i], 0)
    assert.equal(model.c[i], 0.6)
    front[i] = 0
    for (let tick = 0; tick < 6; tick++) {
      drift.spread(pool, dt)
      assert(model.c[i] >= 0 && model.c[i] <= 0.6)
      assert(Math.abs(d * model.c[i] + bubbleLayer * drift.film[i] - d * 0.6) < 1e-9)
      assert.equal(model.depth[i], d)
    }
    return drift.film[i]
  }
  const shallow = released(0.02)
  assert(shallow > released(0.02, 1))
  assert(shallow > released(0.06))
  assert(released(0.0025) > 0)
  assert.equal(released(0.002), 0)
  assert.equal(released(0.12), 0)
})

test('strain tears thin films faster than dense ones, while rigid spin leaves them intact', () => {
  function retained(cover, spin, dry = false) {
    const pool = sheet(0.02)
    const { drift, model } = pool
    drift.film[i] = cover
    model.v[i + 1] = model.u[i + w] = 0.4
    model.v[i - 1] = model.u[i - w] = -0.4
    if (spin) {
      model.u[i + w] *= -1
      model.u[i - w] *= -1
    }
    if (dry) model.depth[i + w] = 0
    drift.bank(pool, dt)
    assert(!model.c.some(Boolean))
    return drift.film[i] / cover
  }
  const spin = retained(0.04, true)
  assert(Math.abs(spin - Math.exp(-0.4 * dt)) < 1e-6)
  assert.equal(retained(0.04, false, true), spin)
  assert(retained(0.04, false) < retained(0.5, false))
  assert(retained(0.5, false) < spin)
})

test('a moving lip needs rising aerated water entering a thinner sheet', () => {
  const pool = sheet(0.018)
  const { model, drift } = pool
  model.depth[i + w] = 0.004
  model.depth[i - w] = 0.035
  model.v[i] = 0.4
  const feed = (rise) => drift.packLip(pool, i, rise, dt)
  feed(0.08)
  assert.equal(drift.lip[i], 0, 'clear water')
  model.c[i] = 0.4
  feed(-0.06)
  model.v[i] = -0.4
  feed(0.08)
  model.v[i] = 0
  model.u[i] = 0.8
  feed(0.08)
  assert.equal(drift.lip[i], 0, 'retreat, deepening water and flow along the edge')
  model.v[i] = 0.4
  const before = structuredClone(model)
  for (let j = 0; j < 6; j++) feed(0.08)
  assert(drift.lip[i] > 0.85 && drift.lip[i] <= 1)
  assert.deepEqual(structuredClone(model), before)
  drift.reset()
  assert(!drift.lip.some(Boolean))
})

test('a stalled lip survives reversal, moves faster with the return and clears at a new front', () => {
  const pool = sheet(0.015)
  const { model, drift } = pool
  const step = () => drift.bank(pool, dt)
  drift.lip[i] = 1
  for (let j = 0; j < 12; j++) step()
  const held = drift.lip[i]
  assert(held > 0.75 && held < 1 && drift.lip[i - w] === 0)
  model.v[i] = -0.09
  step()
  const first = drift.lip[i - w]
  assert(first > 0 && first < held * 0.05)
  model.v[i] = -0.5
  step()
  const tip = drift.lip[i - w]
  assert(tip - first > 4 * first)
  assert(drift.lip[i] + tip < held)
  model.v[i] = 0
  model.depth[i - w] = 0.14
  step()
  assert.equal(drift.lip[i - w], 0, 'overtaken end')
  assert(drift.lip[i] > 0.5, 'sheltered end')
  model.depth[i] = 0
  step()
  assert(!drift.lip.some(Boolean))
  assert(!model.c.some(Boolean))
})

test('a thin retreating lip peels into deeper wet cells without crossing dry or blocked faces', () => {
  function drained(d, blocked = false) {
    const pool = sheet(0.02)
    const { model, drift } = pool
    drift.lip[i] = 1
    model.depth[i] = d
    model.u[i] = 0.6
    model.v[i] = -0.6
    if (blocked) {
      model.depth[i + 1] = 0
      pool.solid[i - w] = 1
    }
    drift.bank(pool, dt)
    assert(drift.lip.every(x => x >= 0))
    assert(drift.lip.reduce((a, b) => a + b) < 1)
    assert.equal(drift.lip[i + 1], drift.lip[i - w])
    return drift.lip[i - w]
  }
  assert(drained(0.003) > 2 * drained(0.015))
  assert.equal(drained(0.003, true), 0)
})
