import test from 'node:test'
import assert from 'node:assert/strict'
import { flutter } from '../src/leaf-wind.js'

test('sheltered blades rest between independent flutters and exposed tips catch more breeze', () => {
  let interior = 0,
    beach = 0,
    pairs = 0,
    peak = 0
  const count = 300 * 256
  for (let i = 0; i < 300; i++) {
    const time = i / 10
    assert.equal(flutter(0, 0, 3, time), 0)
    for (let slot = 1; slot <= 256; slot++) {
      const d = Math.abs(flutter(slot, 1, 34, time))
      if (d) {
        interior++
        if (flutter(slot + 1, 1, 34, time)) pairs++
      }
      peak = Math.max(peak, d)
      if (flutter(slot, 1, 4, time)) beach++
    }
  }
  assert(interior / count > 0.07 && interior / count < 0.1)
  assert(peak > 0.009 && peak <= 0.014)
  assert(beach > 2 * interior)
  assert(pairs < 0.18 * interior)
})
