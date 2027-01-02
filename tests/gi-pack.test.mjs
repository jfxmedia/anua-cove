import test from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { bounceLayout } from '../src/probe-layout.js'
import { packBounce, probeVertex } from '../src/irradiance.js'

test('three filtered reads retain both RGB and direction at every probe and time transition', async () => {
  const { nx, ny, nz, keys } = bounceLayout
  const field = await sharp('public/assets/gi-island.png').ensureAlpha().raw().toBuffer()
  const packed = new Uint8Array(field)
  assert.equal(packBounce(packed), packed)
  const n = nx * ny * nz
  // Check all corners, not just midpoints. The same spatial weights apply to
  // every channel, so filtering any cell still produces the same components.
  for (let k = 0; k < keys; k++) {
    for (let i = 0; i < n; i++) {
      const color = 4 * (2 * n * k + i + Math.floor(i / nx) * nx)
      const axis = color + 4 * nx
      const next = axis + (k < keys - 1 ? 8 * n : 0)
      if (
        packed[color] !== field[color] ||
        packed[color + 1] !== field[color + 1] ||
        packed[color + 2] !== field[color + 2] ||
        packed[color + 3] !== field[axis] ||
        packed[axis] !== field[axis + 1] ||
        packed[axis + 1] !== field[axis + 2] ||
        packed[axis + 2] !== field[next + 1] ||
        packed[axis + 3] !== field[next + 2]
      )
        assert.fail(`incorrect bounce data at key ${k}, probe ${i}`)
    }
  }
  assert.equal(probeVertex.match(/texture\(bounceMap,/g).length, 3)
})
