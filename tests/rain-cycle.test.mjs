import assert from 'node:assert/strict'
import { Vector2, Vector4 } from 'three'
import { swellTest as test } from './swell-fixture.mjs'
import { showerAt, flowFraction, runoffAt } from '../src/rain-cycle.js'
import { forestWeather } from '../src/forest-weather.js'
import { Spring } from '../src/spring.js'
import { readCurrent } from '../src/body-current.js'
import { creekAt, pool, discharge } from '../src/jungle-creek.js'

test('rain leads the flood; the air clears and the creek recedes without a reset', () => {
  const state = new Vector4()
  forestWeather(12, 300, state, new Vector2())
  assert.equal(state.w, 1)
  assert(state.x > .5)
  assert.equal(showerAt(300), 1)
  assert.equal(runoffAt(300), 0)
  assert.equal(showerAt(345), 0)
  assert.equal(flowFraction(345), 1)
  assert.equal(flowFraction(8.2), 1)
  assert.equal(flowFraction(150), .16)
  for (let i = -120; i < 8000; i++) {
    const t = i / 10
    for (const value of [flowFraction, showerAt]) {
      assert(value(t) >= 0 && value(t) <= 1)
      assert(Math.abs(value(t) - value(t - .1)) < .011)
    }
  }
})

test('rain changes the supplied freshwater, not the ocean boundary or stored volume', () => {
  const s = new Spring()
  for (const t of [8.2, 150, 300, 322, 345, 8.2]) {
    s.reset()
    s.force(t)
    assert(Math.abs(s.stats.inflow - s.dt * discharge * flowFraction(t)) < 1e-9)
    assert(Math.abs(s.model.volume() - s.initial - s.stats.exchange - s.stats.inflow) < 1e-9)
    assert(s.inlets.every(({ i }) => s.model.c[i] === 1))
  }
})

test('immersed bodies feel the changing background flow independent of frame rate', () => {
  const base = creekAt(pool.x, pool.z)
  assert(Math.hypot(base.vx, base.vz) > 0)
  for (const t of [150, 345]) for (const hz of [30, 60, 144]) {
    const p = { x: pool.x, z: pool.z, depth: .2, lift: 0, currentX: 0, currentZ: 0 }
    for (let k = 0; k < hz; k++) readCurrent(p, 1 / hz, t + k / hz)
    const response = (1 - Math.exp(-6)) * flowFraction(t)
    assert(Math.hypot(p.currentX - response * base.vx, p.currentZ - response * base.vz) < 1e-9)
  }
})
