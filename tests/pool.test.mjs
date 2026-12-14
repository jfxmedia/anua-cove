import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ShallowWater } from '../src/shallow-water.js'
import { TidePool } from '../src/tide-pool.js'
import { Walker } from '../src/physics.js'
import { land } from '../src/coast.js'

const tracerMass = (s) => s.depth.reduce((m, h, i) => m + h * s.c[i], 0) * s.dx ** 2
function bounded(s) {
  assert(s.depth.every((d) => Number.isFinite(d) && d >= 0))
  assert(s.c.every((c) => Number.isFinite(c) && c >= 0 && c <= 1.00000001))
  assert(s.u.every(Number.isFinite) && s.v.every(Number.isFinite))
}
test('hydrostatic reconstruction holds a still lake against steps, islands and a dry slope', () => {
  const s = new ShallowWater(41, 28, 0.1)
  for (let i = 0; i < s.n; i++) s.bed[i] = 0.018 * (i % 41) - 0.5 + 0.053 * Math.cos(0.82 * i)
  s.bed[219] = 0.64
  s.reset(0.06)
  const original = s.depth.slice()
  for (let i = 0; i < 600; i++) s.advance(1 / 120)
  bounded(s)
  for (let i = 0; i < s.n; i++) {
    assert(Math.abs(s.depth[i] - original[i]) < 1e-10)
    assert(Math.abs(s.u[i]) + Math.abs(s.v[i]) < 1e-9)
  }
})

test('a wall stops both water and tracer, opening a gap sends both through while conserving totals', () => {
  const s = new ShallowWater(48, 30, 0.095)
  for (let i = 0; i < s.n; i++) if (i % 48 === 21) s.bed[i] = 1
  s.reset()
  for (let i = 0; i < s.n; i++) {
    if (i % 48 < 21) {
      s.depth[i] = 0.37 + 0.08 * Math.sin(i * 0.17)
      s.c[i] = i % 48 > 12 ? 0.75 : 0.15
    }
  }
  const water = s.volume(),
    tracer = tracerMass(s)
  const far = () => s.depth.reduce((a, d, i) => a + (i % 48 > 21 ? d : 0), 0)
  for (let k = 0; k < 180; k++) s.advance(1 / 120)
  assert.equal(far(), 0)
  for (let j = 8; j < 14; j++) s.bed[48 * j + 21] = 0.045
  let through = 0
  for (let k = 0; k < 900; k++) {
    s.advance(1 / 120)
    through = Math.max(through, s.u[48 * 10 + 21])
  }
  bounded(s)
  assert(through > 0.35 && far() > 15)
  assert(s.c[48 * 10 + 35] > 0.15)
  assert(Math.abs(s.volume() - water) < 1e-10)
  assert(Math.abs(tracerMass(s) - tracer) < 1e-10)
})

test('a draining basin retains water below its sill after the lower side is emptied', () => {
  const s = new ShallowWater(44, 20, 0.125)
  for (let i = 0; i < s.n; i++) s.bed[i] = i % 44 === 20 ? 0.14 : 0
  s.reset(0.235)
  for (let k = 0; k < 90 * 60; k++) {
    for (let j = 0; j < 20; j++) {
      const i = 44 * j + 43
      s.depth[i] = 0
      s.u[i] = s.v[i] = 0
    }
    s.advance(1 / 90)
  }
  bounded(s)
  assert(s.depth[44 * 10 + 8] > 0.125 && s.depth[44 * 10 + 8] < 0.148)
  assert(s.depth[44 * 10 + 35] < 0.012)
})

test('simulated steps and injected foam repeat across frame rates, reset removes all history', () => {
  const s = new TidePool({ at: () => null }, true)
  function run(hz) {
    s.reset()
    s.advance(0)
    for (let k = 1; k <= 2 * hz; k++) {
      s.advance(k / hz)
      if (k === hz) s.splash(-7.95, -1.23, 1.1)
    }
    bounded(s.model)
    assert(s.stats.impacts === 1 && s.stats.steps === 181)
    return s.bytes.slice()
  }
  const at60 = run(60)
  assert.equal(Buffer.compare(at60, run(30)), 0)
  assert.equal(Buffer.compare(at60, run(15)), 0)
  assert(s.trails.emitted > 0)
  s.reset()
  assert.equal(s.trails.live.length, 0)
  assert.equal(s.stats.steps, 0)
  s.dispose()
})
test('a retained pool can catch a stone and wet feet independently of the open ocean', () => {
  const hits = []
  const p = new Walker(
    [],
    (...event) => hits.push(event),
    () => {},
    (x, z) => land(x, z) + 0.19,
  )
  p.drop()
  p.move({ forward: 1, side: 0, fast: false }, 1.2, 1.2)
  assert.equal(p.splashes, 1)
  assert(p.wetSteps >= 1 && hits.length === p.wetSteps + 1)
})
