import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { distantGrid, blockGrid } from '../src/terrain-detail.js'

test('terrain templates preserve the exact survey index streams across edge parities', () => {
  // Reference from the previous push-based generator, serialized as numbers
  // so the check does not depend on host endianness or index format.
  const reference = '42a73d485b4e9d05c04f879b26533b7011867c85f9fde083b260e4896c4add9c'
  for (const Index of [Uint16Array, Uint32Array]) {
    assert.equal(distantGrid(0, 8, Index).length, 0)
    assert.equal(distantGrid(8, 0, Index).length, 0)
    const hash = createHash('sha256')
    for (let h = 1; h <= 12; h++) for (let w = 1; w <= 12; w++) {
      for (const step of [0, 1, 2, 3, 4, 5, 8, 32]) {
        const v = step ? blockGrid(w, h, Index, step) : distantGrid(w, h, Index)
        assert(v instanceof Index)
        hash.update(JSON.stringify(Array.from(v)) + ';')
      }
    }
    assert.equal(hash.digest('hex'), reference)
  }
})

test('both terrain selectors allocate only the exact returned destination', () => {
  for (const build of [distantGrid, blockGrid]) {
    const allocations = []
    class Index extends Uint32Array {
      constructor(length) {
        assert.equal(typeof length, 'number', 'no copied growable JS index list')
        super(length)
        allocations.push(this)
      }
    }
    const result = build(280, 185, Index)
    assert.equal(allocations.length, 1, 'no full-resolution temporary destination')
    assert.equal(result, allocations[0])
    assert.equal(result.buffer.byteLength, result.length * result.BYTES_PER_ELEMENT)
  }
})
