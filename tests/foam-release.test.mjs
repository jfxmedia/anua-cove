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
