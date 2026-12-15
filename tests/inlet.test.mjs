import assert from 'node:assert/strict'
import test from 'node:test'
import { Inlet, index, dt, w, cell, west, south, limb } from '../inlet/model.js'

function advance(model, seconds) {
  for (let i = 0; i < Math.round(seconds / dt); i++) model.step()
}
test('inlet storm redirects discharge, carries sediment and retains water accounting', () => {
  const control = new Inlet(),
    disturbed = new Inlet()
  control.storm()
  disturbed.storm()
  advance(control, 3.5)
  advance(disturbed, 3.5)
  assert.deepEqual(control.flow.depth, disturbed.flow.depth)
  control.changeBranch()
  advance(control, 3.5)
  advance(disturbed, 3.5)
  assert.equal(disturbed.submerged, 1)
  assert.equal(control.submerged, 0)
  function flux(model, gap) {
    const f = model.flow
    let discharge = 0
    for (let k = 0; k < f.n; k++) {
      const x = west + ((k % w) + 0.5) * cell,
        z = south + (Math.floor(k / w) + 0.5) * cell
      if (gap ? x > 0.93 && x < 1.7 && z > 0.06 && z < 0.5 : limb(x, z) < 0.1)
        discharge -= f.v[k] * f.depth[k]
    }
    return discharge
  }
  assert.ok(flux(disturbed, false) < 0.85 * flux(control, false))
  assert.ok(flux(disturbed, true) > 1.3 * flux(control, true))
  assert.ok(disturbed.flow.c.some((v, k) => v > 0.05 && south + Math.floor(k / w) * cell < 0))
  assert.ok(disturbed.leaves.some((l) => l.stuck))
  assert.ok(disturbed.fish.every((f) => f.mode === 'shelter'))
  assert.ok(disturbed.level(0, 2) > 0.1)
  const peak = Math.max(...disturbed.flow.c)
  advance(disturbed, 12)
  assert.equal(disturbed.rain, 0)
  assert.ok(Math.max(...disturbed.flow.c) < peak * 0.25)
  disturbed.changeBranch()
  advance(disturbed, 1.2)
  assert.equal(disturbed.submerged, 0)
  assert.ok(!disturbed.leaves.some((l) => l.stuck))
  const { flow } = disturbed
  assert.ok(Math.abs(flow.volume() - disturbed.initial - disturbed.exchange) < 1e-8)
  assert.ok(flow.depth.every((v) => v >= 0 && Number.isFinite(v)))
})
test('inlet contact disturbs the school locally and replay is independent of display cadence', () => {
  function run(stride) {
    const inlet = new Inlet()
    const { x, z } = inlet.fish[1]
    inlet.disturb(x, z)
    for (let frame = 0; frame < 60; frame += stride) {
      for (let i = 0; i < stride; i++) inlet.step()
      if (frame === 0) assert.equal(inlet.fish[1].mode, 'dart')
    }
    return inlet
  }
  const a = run(1),
    b = run(2)
  assert.deepEqual(a.fish, b.fish)
  assert.deepEqual(a.flow.depth, b.flow.depth)
  assert.deepEqual(a.leaves, b.leaves)
  assert.ok(a.fish.every((f) => a.flow.depth[index(f.x, f.z)] > 0.12))
  assert.ok(Math.abs(a.flow.volume() - a.exchange - a.initial) < 1e-8)
})
