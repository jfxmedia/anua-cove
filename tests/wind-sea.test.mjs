import assert from 'node:assert/strict'
import { test } from 'node:test'
import { coefficients, seaLevel } from '../src/surf.js'
import { shortBands } from '../src/wave-layout.js'
import { swellTest } from './swell-fixture.mjs'

test('the directional wind sea has a bounded 8 cm significant height and finite-depth dispersion', () => {
  let variance = 0,
    limit = 0
  assert.equal(shortBands.length, 8)
  assert.equal(new Set(shortBands.map((b) => b[3])).size, 8)
  assert(shortBands.some((b) => b[1] < -b[2]) && shortBands.some((b) => b[1] > b[2]))
  for (const [amplitude, kx, kz, omega] of shortBands) {
    const k = Math.hypot(kx, kz)
    assert(Math.abs(omega ** 2 - 9.81 * k * Math.tanh(k * 1.2)) < 1e-10)
    variance += 0.5 * amplitude ** 2
    limit += amplitude
  }
  assert(Math.abs(4 * Math.sqrt(variance) - 0.08) < 1e-12)
  assert(limit < 0.08)
})

swellTest('the cached wind displacement and rise match the directional waves through shoaling', () => {
  for (const [x, z] of [
    [-76, 2],
    [0, -4],
    [-2, -0.6],
  ]) {
    const cell = coefficients(x, z)
    const still = cell.slice()
    still.fill(0, 6, 10)
    still.fill(0, 18)
    const q = Math.max(0, Math.min(1, (cell[11] - 0.3) / 0.7))
    const exposure = 1 - 0.75 * q * q * (3 - 2 * q)
    let checked = 0
    for (let i = 0; i < 100; i++) {
      const t = i / 8
      const a = {},
        b = {}
      const surface = seaLevel(cell, t, a),
        base = seaLevel(still, t, b)
      // Below still water the drawdown term acts on the entire column.
      if (Math.min(surface, base) <= 0) continue
      let offset = 0,
        rise = 0
      for (const [amplitude, kx, kz, omega, phase] of shortBands) {
        const angle = kx * x + kz * z - omega * t + phase
        offset += amplitude * Math.sin(angle)
        rise -= omega * amplitude * Math.cos(angle)
      }
      assert(Math.abs(surface - base - exposure * offset) < 1e-8)
      assert(Math.abs(a.rate - b.rate - exposure * rise) < 1e-8)
      checked++
    }
    assert(checked > 10)
  }
})
