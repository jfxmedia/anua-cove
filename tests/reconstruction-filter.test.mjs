import test from 'node:test'
import assert from 'node:assert/strict'
import { weights } from '../gpu/reconstruction-weights.js'
import { basis, diagonalFilter, fit, materialMaps, score, samplesPerMap } from '../tools/train-reconstruction.mjs'

test('filter weights remain convex at knots and extreme user scales', () => {
  assert.equal(weights.length, 8)
  assert(weights.every((w) => w >= 0 && w <= 1))
  for (const contrast of [0, 1 / 6, 0.25, 0.5, 1])
    for (const scale of [0.1, 0.5, 0.67, 0.75, 0.99, 1]) {
      const b = basis(contrast, scale)
      assert(b.every((x) => x >= 0))
      assert(Math.abs(b.reduce((a, v) => a + v, 0) - 1) < 1e-12)
    }
})

test('fitted spatial filter beats bilinear on held-out material samples', async () => {
  const { train, validation } = await samplesPerMap(30000)
  const perMap = validation.length / materialMaps.length
  for (const [index, [name]] of materialMaps.entries()) {
    const held = validation.slice(index * perMap, (index + 1) * perMap)
    assert(held.some(s => Math.abs(s.bilinearError) > 1e-4), name + ' validation has no detail')
  }
  const baseline = validation.reduce((sum, s) => sum + s.bilinearError ** 2, 0) / validation.length
  assert(score(validation, weights) < score(validation, Array(8).fill(0)))
  assert(score(validation, weights) < baseline)
  // Codec and math-library rounding can differ slightly across platforms.
  assert(score(validation, fit(train)) < baseline)
})

test('diagonal interpolation stays bounded and symmetric at thin edges and corners', () => {
  for (const taps of [[0, 1, 0, 0], [1, 0, 0.6, 0.9], [0.3, 0.3, 0.3, 0.3], [1, 0, 0, 1]]) {
    const [a, b, c, d] = taps
    for (const u of [0, 0.24, 0.5, 0.81, 1]) for (const v of [0, 0.35, 0.5, 0.67, 1]) {
      const { correction, weight } = diagonalFilter(a, b, c, d, u, v)
      const base = (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v
      assert(weight >= 0 && weight <= 1)
      assert(base + correction >= Math.min(...taps) - 1e-10)
      assert(base + correction <= Math.max(...taps) + 1e-10)
      assert(Math.abs(correction - diagonalFilter(b, a, d, c, 1 - u, v).correction) < 1e-10)
    }
  }
})
