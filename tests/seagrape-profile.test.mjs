import assert from 'node:assert/strict'
import test from 'node:test'
import sharp from 'sharp'
import { ridgeLeaf, ridgeTrees } from '../src/ridge-trees.js'

test('the tapered sea-grape mesh keeps every opaque atlas texel on both wind forms', async () => {
  const { data, info } = await sharp('public/assets/ridge.webp')
    .raw()
    .toBuffer({ resolveWithObject: true })
  const side = info.width / 2
  let loX = side, hiX = 0, loY = side, hiY = 0
  for (const reverse of [false, true]) {
    const g = ridgeLeaf(1, reverse)
    const { uv } = g.attributes
    assert.equal(g.index.count / 3, 16)
    const mask = new Uint8Array(side * side)
    for (let i = 0; i < g.index.count; i += 3) {
      const points = Array.from({ length: 3 }, (_, n) => {
        const k = g.index.getX(i + n)
        return [(uv.getX(k) * 2 - 1) * side, uv.getY(k) * 2 * side]
      })
      for (let y = 0; y < side; y++) {
        const xs = [], line = y + 0.5
        for (let j = 0; j < 3; j++) {
          const [a, b] = points[j], [c, d] = points[(j + 1) % 3]
          if (line >= Math.min(b, d) && line < Math.max(b, d))
            xs.push(a + (line - b) * (c - a) / (d - b))
        }
        if (xs.length === 2) {
          const x0 = Math.ceil(Math.min(...xs) - 0.5), x1 = Math.floor(Math.max(...xs) - 0.5)
          mask.fill(1, y * side + x0, y * side + x1 + 1)
        }
      }
    }
    for (let y = 0; y < side; y++)
      for (let x = 0; x < side; x++) {
        if (data[(x + side + y * info.width) * 4 + 3] < Math.ceil(0.395 * 255)) continue
        if (!mask[y * side + x]) assert.fail('clipped painted sea grape at ' + [x, y])
        loX = Math.min(loX, x)
        hiX = Math.max(hiX, x)
        loY = Math.min(loY, y)
        hiY = Math.max(hiY, y)
      }
    assert(mask.reduce((a, b) => a + b, 0) / mask.length < 0.83)
    g.dispose()
  }

  // Measure the painted lamina, not the dimensions of the transparent card.
  let leaves = 0
  ridgeTrees({
    meshes: {}, floorPatches: [], colliders: [], material: () => ({}),
    add: () => ({ userData: {} }), flush() {},
    batch(id, m, x, y, z, length, height, width) {
      if (!id.startsWith('ridge-1')) return
      const aspect = (hiX - loX) * width / ((hiY - loY) * length)
      assert(aspect >= 1 && aspect < 1.4, 'round to transversely elliptic sea-grape lamina')
      leaves++
    },
  }, null, true)
  assert(leaves > 0)
})
