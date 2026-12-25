import assert from 'node:assert/strict'
import { test } from 'node:test'
import { FoamDrift, bubbleLayer } from '../src/foam-drift.js'
import { SurfaceRoller } from '../src/swash-roller.js'
import { ShallowWater } from '../src/shallow-water.js'
import { TidePool } from '../src/tide-pool.js'
import { sandBounds, shoreWindow } from '../src/wave-layout.js'

// A strip of partially relaxed but wet cells is not a solid boundary.
// Compare a uniform film on each side of full authority. The renderer
// fades local coverage by its existing poolMix; the solver must not
// erase its state as soon as the weight falls below one.
function sheet() {
  const w = 9, model = new ShallowWater(w, w, 0.1)
  model.depth.fill(0.02)
  const field = () => new Float32Array(model.n)
  const weight = field().fill(1)
  for (let i = 0; i < model.n; i++) weight[i] = [0, .05, .3, .68, .99, 1, 1, 1, 0][i % w]
  return { w, dx: model.dx, model, weight, solid: field(), front: field(), shear: field(), drift: new FoamDrift(model.n) }
}
const dt = 1 / 30

test('a still surface film drains continuously through the overlap, not at the full-weight contour', () => {
  const pool = sheet(), { drift, w, weight } = pool
  for (let i = 0; i < weight.length; i++) if (weight[i]) {
    drift.film[i] = 0.12
    drift.lip[i] = 0.2
  }
  drift.bank(pool, dt)
  for (let col = 1; col <= 7; col++) {
    const i = 4 * w + col
    assert.equal(drift.film[i], drift.film[4 * w + 5])
    assert.equal(drift.lip[i], drift.lip[4 * w + 5])
    assert(drift.film[i] > 0.1 && drift.lip[i] > 0.1)
    // Optical authority is applied once, by the renderer.
    assert(Math.abs(weight[i] * drift.film[i] - weight[i] * drift.film[4 * w + 5]) < 1e-8)
  }
  assert.equal(drift.film[4 * w], 0)
  assert.equal(drift.lip[4 * w], 0)
})

test('advected foam and rollers pass across the wet full-weight contour, not a dry rock', () => {
  const pool = sheet(), { drift, model, w } = pool
  const i = 4 * w + 5, j = i - 1
  model.u.fill(-0.42)
  model.c[i] = 0.5
  drift.film[i] = .2
  drift.lip[i] = .3
  const roller = new SurfaceRoller(model.n)
  roller.air[i] = 0.4
  roller.u[i] = -0.42
  const air = model.c.reduce((sum, c, i) => sum + c * model.depth[i], 0) + bubbleLayer * drift.film.reduce((sum,x)=>sum+x,0)
  drift.spread(pool, dt)
  const after = model.c.reduce((sum, c, i) => sum + c * model.depth[i], 0) + bubbleLayer * drift.film.reduce((sum,x)=>sum+x,0)
  assert(Math.abs(air - after) < 1e-8)
  drift.bank(pool, dt)
  roller.advance(pool, dt)
  assert(drift.film[j] > 0 && drift.lip[j] > 0 && roller.air[j] > 0)
  pool.solid[j - 1] = 1
  drift.bank(pool, dt)
  roller.advance(pool, dt)
  assert.equal(drift.film[j - 1], 0)
  assert.equal(roller.air[j - 1], 0)
})

for (const bounds of [sandBounds, { ...shoreWindow, left: 0, south: 0 }]) test(`partial authority keeps the packed lip through the ${bounds.roaming ? 'roaming' : 'fixed'} beach overlap`, () => {
  const pool = new TidePool({ at: () => null }, false, bounds)
  pool.setParticles(false)
  const { w, h, solid, drift, roller, model, weight } = pool
  solid.fill(0)
  model.bed.fill(0)
  pool.base.fill(0)
  model.depth.fill(.02)
  const row = Math.floor(h / 2)
  let a = -1, b = -1
  for (let col = 2; col < w - 2; col++) {
    const i = row * w + col
    if (weight[i] > .01 && weight[i] < 1 && weight[i+1] === 1) { a = i; b = i+1; break }
  }
  assert(a >= 0, 'actual feather strip')
  for (const i of [a,b]) { drift.lip[i] = .2; drift.film[i] = .09; drift.drawn[i] = .04 }
  pool.resolve()
  assert(roller.relief[4*a+2] > 0, 'partial-weight lip survives packing')
  assert.equal(roller.relief[4*a+2], roller.relief[4*b+2])
  assert.equal(roller.relief[4*a+3], roller.relief[4*b+3])
})

test('walking the roaming grid moves a previously full-weight film into the fade without erasing it', () => {
  const pool = new TidePool({ at: () => null }, false, { ...shoreWindow, left: 38, south: 16 })
  pool.setParticles(false)
  pool.time = 4
  const { w, h, dx, weight, drift, model } = pool
  const row = Math.floor(h / 2)
  let i = -1
  for (let col = 2; col < w/2; col++) {
    const at = row * w + col
    if (weight[at] === 1 && weight[at-1] < 1 && weight[at-1] > 0) { i = at; break }
  }
  assert(i >= 0)
  pool.solid.fill(0)
  model.depth.fill(.02)
  model.u.fill(0)
  model.v.fill(0)
  drift.film[i] = .15
  drift.lip[i] = .3
  const before = drift.film[i]
  const { left, south } = pool.bounds
  assert(pool.move(left + dx, south, 4))
  assert(weight[i-1] > 0 && weight[i-1] < 1)
  assert.equal(drift.film[i-1], before)
  drift.bank(pool, dt)
  assert(drift.film[i-1] > .14 && drift.lip[i-1] > .25)
})
