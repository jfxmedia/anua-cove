import assert from 'node:assert/strict'
import { test } from 'node:test'
import { FoamDrift } from '../src/foam-drift.js'
import { binary } from '../src/shore-binary.js'

test('converged foam rows and partial column groups match every JS sweep on both paths', () => {
  const api = new WebAssembly.Instance(new WebAssembly.Module(Buffer.from(binary, 'base64'))).exports
  const base = api.__heap_base.value
  api.memory.grow(1)
  for (const w of [5, 8, 19]) {
    const n = w * 11, dx = 0.09375
    const drift = new FoamDrift(n)
    const depth = new Float64Array(api.memory.buffer, base, n).fill(0.021)
    const fields = drift.fields.map((_, k) => new Float32Array(api.memory.buffer, base + (8 + 4 * k) * n, n))
    // Separate two noisy regions with a dry gap. Only the second path
    // strains in the final column, even when its group is incomplete.
    depth.fill(0.0005, 5 * w, 6 * w)
    for (let i = 0; i < n; i++) {
      if (i < 5 * w && i % w < 3) drift.fields[0][i] = i % 2 ? -0.18 : 0.1
      if (i >= 6 * w && i % w === w - 1) drift.fields[3][i] = i % 3 ? -0.25 : 0.31
    }
    for (const passes of [1, 2, 4]) {
      for (const reverse of [0, 1]) {
        const expected = drift.fields.map(f => f.slice())
        fields.forEach((f, i) => f.set(expected[i]))
        drift.shape(expected, depth, w, dx, passes, reverse)
        api.shapePaths(w, n, dx, depth.byteOffset, ...fields.map(f => f.byteOffset), passes, reverse)
        assert.deepEqual(fields, expected)
      }
    }
  }
})
