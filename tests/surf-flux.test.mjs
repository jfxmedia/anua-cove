import assert from 'node:assert/strict'
import { test } from 'node:test'
import { measureSurf } from '../src/beach-flow.js'
import { ShallowWater } from '../src/shallow-water.js'

function surf(w, h) {
  const s = new ShallowWater(w, h, 0.09375)
  s.surf = true
  return s
}
const dt = 1 / 120

test('a thin advancing or draining film keeps its signed rise as the mesh sinks into sand', () => {
  const model = surf(3, 3)
  const field = () => new Float32Array(model.n)
  const pool = {
    model,
    dt,
    w: model.w,
    dx: model.dx,
    base: field(),
    mean: field(),
    waterline: field(),
    rise: field(),
    crest: field(),
    breaking: field(),
  }
  const i = 4
  model.bed[i] = pool.base[i] = 0.08
  function sample(d, rate) {
    model.depth[i] = d
    model.head[i] = model.bed[i] + d - rate * dt
    pool.waterline[i] = model.bed[i] + d - (d < 0.004 ? 0.012 : 0)
    pool.breaking[i] = 1
    measureSurf(pool)
    assert.equal(model.depth[i], d)
    assert.equal(pool.breaking[i], 0)
    return pool.rise[i]
  }
  assert.equal(sample(0, -0.06), 0)
  assert.equal(sample(0.002, 0), 0)
  for (const rate of [0.06, -0.06]) {
    let prior = 0
    for (const d of [0.001, 0.002, 0.00325, 0.004, 0.005, 0.00599, 0.006]) {
      const gain = sample(d, rate) / rate
      assert(gain >= prior && gain - prior < 0.35)
      prior = gain
    }
    assert(Math.abs(prior - 1) < 0.0001)
  }
  model.bed[i] += 0.03
  assert.equal(sample(0.003, 0.06), 0)
  assert.equal(pool.crest[i], 0)
})

test('the dry-bed fan travels at u + 2c into the empty cell in either direction', () => {
  for (const [w, h] of [
    [2, 1],
    [1, 2],
  ]) {
    for (const wet of [0, 1]) {
      const s = surf(w, h)
      const d = 0.1,
        speed = 0.25
      s.depth[wet] = d
      s.c[wet] = 0.67
      const normal = w === 2 ? s.u : s.v
      normal[wet] = wet ? -speed : speed
      s.advance(dt)
      // HLL between u-c and u+2c puts one third of d in the fan.
      const transfer = ((dt / s.dx) * (speed + 2 * Math.sqrt(9.81 * d)) * d) / 3
      assert(Math.abs(s.depth[1 - wet] - transfer) < 1e-14)
      assert(Math.abs(s.c[1 - wet] - 0.67) < 1e-14)
      assert(normal[1 - wet] * normal[wet] > 0)
    }
  }
})

test('a supercritical sheet takes its entire flux from upstream', () => {
  for (const downstream of [0, 0.015, 0.067]) {
    const s = surf(2, 1)
    s.depth.set([0.08, downstream])
    s.u.set([1.3, 1.1])
    s.c[0] = 1
    s.advance(dt)
    const delivered = (dt / s.dx) * 1.3 * 0.08
    assert(Math.abs(s.depth[1] - downstream - delivered) < 1e-14)
    assert(Math.abs(s.depth[1] * s.c[1] - delivered) < 1e-14)
  }
})

test('the surf holds still over steps and conserves water and foam after a strong impulse', () => {
  const s = surf(23, 17)
  for (let i = 0; i < s.n; i++) s.bed[i] = 0.026 * (i % s.w) - 0.38 + 0.06 * Math.sin(i)
  s.reset()
  const initial = s.depth.slice()
  for (let k = 0; k < 80; k++) s.advance(dt)
  assert(s.depth.every((d, i) => Math.abs(d - initial[i]) < 1e-12))
  assert(s.u.every((u, i) => Math.abs(u) + Math.abs(s.v[i]) < 1e-12))
  const mass = () => s.depth.reduce((m, h, i) => m + h * s.c[i], 0) * s.dx ** 2
  for (let i = 0; i < s.n; i++) {
    if (s.depth[i] === 0) continue
    s.c[i] = (i % 7) / 6
    s.u[i] = 8 * Math.sin(i * 3)
    s.v[i] = 8 * Math.cos(i * 5)
  }
  const water = s.volume(),
    foam = mass()
  for (let k = 0; k < 200; k++) {
    s.advance(dt)
    assert(s.next.every((d) => d >= 0))
    assert(s.c.every((c) => c >= 0 && c < 1 + 1e-12))
  }
  assert(s.stats.limited > 0)
  assert(Math.abs(s.volume() - water) < 1e-12)
  assert(Math.abs(mass() - foam) < 1e-12)
})
