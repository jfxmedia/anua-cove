import test from 'node:test'
import assert from 'node:assert/strict'
import { weights } from '../gpu/reconstruction-weights.js'
import { basis, fit, score, samplesPerMap } from '../tools/train-reconstruction.mjs'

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
  const baseline = score(validation, Array(8).fill(0))
  assert(score(validation, weights) < baseline)
  // Codec and math-library rounding can differ slightly across platforms.
  assert(score(validation, fit(train)) < baseline)
})
