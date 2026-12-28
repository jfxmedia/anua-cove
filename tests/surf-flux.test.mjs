import assert from 'node:assert/strict'
import { test } from 'node:test'
import { driveSea, measureSurf } from '../src/beach-flow.js'
import { ShallowWater } from '../src/shallow-water.js'
import { TidePool } from '../src/tide-pool.js'
import { smooth } from '../src/coast.js'

function surf(w, h) {
  const s = new ShallowWater(w, h, 0.09375)
  s.surf = true
  return s
}
const dt = 1 / 120

test('a bore carries the momentum of the admitted depth and drains as a rarefaction', () => {
  const model = surf(1, 1)
  const h0 = 0.32,
    g = 9.81,
    rest = Math.sqrt(g * h0)
  model.bed[0] = -h0
  model.reset()
  const pool = {
    model,
    dx: model.dx,
    mouth: [{ i: 0, nx: 0.6, nz: 0.8, rest, relax: 1 }],
    bulkHeights: (level) => [level],
    stats: { exchange: 0 },
  }
  for (const level of [0, 0.04, 0.25, 0.61, -0.05, -0.13, 0]) {
    driveSea(pool, level)
    const h = model.depth[0],
      velocity = 0.6 * model.u[0] + 0.8 * model.v[0]
    assert(Math.abs(0.8 * model.u[0] - 0.6 * model.v[0]) < 1e-12)
    assert(Math.abs(pool.stats.exchange - (h - h0) * model.dx ** 2) < 1e-12)
    if (level > 0) {
      assert(h > h0 && h <= 1.78 * h0 && velocity > 0)
      // Mass gives the speed of the front. Verify momentum flux in its frame.
      const speed = (h * velocity) / (h - h0)
      const ahead = h0 * speed ** 2 + 0.5 * g * h0 ** 2
      const behind = h * (speed - velocity) ** 2 + 0.5 * g * h ** 2
      assert(Math.abs(ahead - behind) < 1e-12)
    } else {
      assert(Math.abs(velocity - 2 * (Math.sqrt(g * h) - rest)) < 1e-12)
    }
  }
})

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

test('the dry mesh offset fades continuously to zero at four millimetres', () => {
  const depths = [0, 0.0004, 0.002, 0.003999, 0.004, 0.004001, 0.2]
  const model = surf(depths.length, 1)
  model.depth.set(depths)
  model.bed.fill(0.03)
  const waterline = new Float32Array(model.n)
  for (const porous of [false, true]) {
    TidePool.prototype.resolve.call({
      model, porous, w: model.w, waterline, base: new Float32Array(model.n), rock: [],
      roller: { shape() {} }, packSurface() {}, trails: { enabled: false }, texture: {},
    })
    const sink = (porous ? 0.012 : 0.025) + 0.03
    assert.deepEqual(waterline, Float32Array.from(depths, (d) =>
      0.03 + d - (1 - smooth(0.0004, 0.004, d)) * sink))
  }
})

test('a rising crest needs sufficient depth and relative height to spill', () => {
  const model = surf(3, 3)
  const field = () => new Float32Array(model.n)
  const pool = {
    model, dt, w: model.w, dx: model.dx, base: field(), mean: field(),
    waterline: field(), rise: field(), crest: field(), breaking: field(), front: field(),
  }
  const i = 4
  pool.front[i] = 1
  pool.waterline[i - 1] = 0.05
  pool.waterline[i] = 0.025
  model.u[i] = 1
  for (const d of [0.08, 0.008, 0.25]) {
    model.depth[i] = d
    model.bed[i] = pool.waterline[i] - d
    pool.base[i] = model.bed[i]
    model.head[i] = pool.waterline[i] - 0.05 * dt
    measureSurf(pool)
    assert.equal(pool.crest[i], Math.fround(Math.min(d, pool.waterline[i])))
    assert.equal(pool.rise[i], Math.fround(0.05))
    assert.equal(pool.breaking[i] > 0, d === 0.08)
  }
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
