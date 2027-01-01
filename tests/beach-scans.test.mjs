import test from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { beachMesh } from '../src/beach-mesh.js'
import { beachStone, placements } from '../src/coast.js'
import { strand } from '../src/wet-assets.js'

test('exposed banks retain their tall forms above the low water-worn shelves', () => {
  assert.equal(beachStone('tor', .6, 3), 'tor')
  assert.equal(beachStone('tor', -.7, 3), 'tor')
  assert.equal(beachStone('tor', .1, 3), 'shelf')
  assert.equal(beachStone('tor', .1, 2), 'limpet')
  assert.equal(beachStone('tor', .1, 6), 'tor')
  const { rocks } = placements()
  assert.deepEqual(placements().rocks, rocks)
  assert.equal(rocks[0][0], 'tor')
  for (const sign of [-1, 1]) for (const kind of ['limpet', 'shelf'])
    assert(rocks.some(([id, x]) => id === kind && x * sign > 16))
})

test('shore meshes stay within their atlas gutters and have connected drainage paths', async () => {
  const { data, info } = await sharp('public/assets/strand-runoff.png').raw().toBuffer({ resolveWithObject: true })
  assert.equal(info.width, strand.size)
  assert.equal(info.height, strand.size)
  assert.equal(info.channels, 3)
  for (const [id, x, y, size, budget] of [
    ['shelf', 0, 0, .5, 2400], ['shelf-lo', 0, 0, .5, 780],
    ['limpet', .5, 0, .5, 4200], ['limpet-lo', .5, 0, .5, 880],
    ['driftwood', 0, .5, .5, 1900], ['whelk', .5, .5, .25, 540], ['coral', .75, .5, .25, 380],
  ]) {
    const g = beachMesh(id)
    const { position, uv, normal } = g.attributes
    assert(g.index.count > 0 && g.index.count <= budget * 3, id)
    assert(g.index.array.every(i => i < position.count))
    for (let i = 0; i < position.count; i++) {
      const u = uv.getX(i) - x, v = uv.getY(i) - y
      assert(Math.min(u, v, size - u, size - v) > .005, id)
      assert(Math.abs(Math.hypot(normal.getX(i), normal.getY(i), normal.getZ(i)) - 1) < .001)
    }
    let channels = 0
    for (let j = y * strand.size; j < (y + size) * strand.size; j++) {
      for (let i = x * strand.size; i < (x + size) * strand.size; i++) {
        const k = 3 * (j * strand.size + i)
        if (Math.abs(data[k + 1] - 128) + Math.abs(data[k + 2] - 128) > 20) channels++
      }
    }
    assert(channels > 30, id)
  }
})

test('intertidal grain continues through bare areas between shell colonies', async () => {
  const { data, info } = await sharp('public/assets/intertidal.webp').raw().toBuffer({ resolveWithObject: true })
  assert.deepEqual([info.width, info.height, info.channels], [768, 768, 3])
  let bare = 0, lips = 0, grain = 0
  for (let k = 0; k < data.length; k += 3) {
    if (data[k + 1] === 0 && data[k + 2] === 128) bare++
    if (data[k + 1] > 128) lips++
    grain += data[k]
  }
  assert(bare > .55 * 768 ** 2 && lips > .01 * 768 ** 2)
  assert(Math.abs(grain / 768 ** 2 - 117) < 10)
})
