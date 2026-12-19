import { test } from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'

test('ridge leaves stay connected to their petioles and transmit less light along the ribs', async () => {
  const [color, normal] = await Promise.all(
    ['ridge', 'ridge-n'].map((id) =>
      sharp('public/assets/' + id + '.webp')
        .raw()
        .toBuffer({ resolveWithObject: true }),
    ),
  )
  const { width, height, channels } = color.info
  assert.equal(width, height)
  assert.equal(channels, 4)
  assert.equal(normal.info.width, width)
  assert.equal(normal.info.height, height)
  assert.equal(normal.info.channels, 4)
  const side = width / 2
  for (const [tile, base] of [0.38, 0.03, 0.02, 0.02].entries()) {
    const start = (tile % 2) * side + (tile >> 1) * side * width
    const mask = new Uint8Array(side * side)
    let area = 0,
      transmission = 0
    for (let y = 0; y < side; y++)
      for (let x = 0; x < side; x++) {
        const i = 4 * (start + y * width + x) + 3
        if (color.data[i] < 0.395 * 255) continue
        if (x === 0 || x === side - 1 || y === 0 || y === side - 1)
          assert.fail('Leaf overlaps tile edge')
        mask[y * side + x] = 1
        area++
        transmission += normal.data[i]
      }
    assert(area > 0.2 * mask.length && area < 0.8 * mask.length)
    const root = Math.floor(base * side)
    const anchor = 4 * (start + root * width + side / 2)
    assert(normal.data[anchor + 3] < transmission / area)
    // Flood from the socket at the alpha test used in the game. This catches
    // leaflets with severed stalks while allowing a few isolated edge pixels.
    const queue = new Uint32Array(area)
    let connected = 0
    function visit(i) {
      if (!mask[i]) return
      mask[i] = 0
      queue[connected++] = i
    }
    visit(root * side + side / 2)
    for (let j = 0; j < connected; j++) {
      const i = queue[j]
      visit(i - 1)
      visit(i + 1)
      visit(i - side)
      visit(i + side)
    }
    assert(connected / area > 0.999, 'Disconnected leaf blade in tile ' + tile)
  }
})
