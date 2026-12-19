import test from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import * as T from 'three'
import { bubbleLayer, materialArrays } from '../src/material-arrays.js'

test('the layers share a size and preserve native detail, alpha and independent mip levels', async () => {
  const terrain = [
    'sand',
    'sand-n',
    'dune',
    'dune-n',
    'earth',
    'earth-n',
    'clay',
    'clay-n',
    'humus',
    'humus-n',
    'duff',
    'duff-n',
  ]
  const sea = ['capillary', 'shore-bubbles', 'foam']
  const images = {}
  for (const name of [...terrain, ...sea]) {
    const meta = await sharp(
      'public/assets/' + name + (['capillary', 'foam'].includes(name) ? '.png' : '.webp'),
    ).metadata()
    if (terrain.includes(name) || name === 'shore-bubbles') assert(meta.hasAlpha)
    const texture = new T.Texture({ width: meta.width, height: meta.height })
    texture.name = name
    texture.wrapS = texture.wrapT = T.RepeatWrapping
    texture.flipY = false
    texture.anisotropy = terrain.includes(name) ? (name.endsWith('-n') ? 2 : 4) : 1
    images[name] = texture
  }
  const uploads = new Map()
  let disposed = 0
  const renderer = {
    initTexture(tex) {
      assert(tex.isDataArrayTexture)
      assert(tex.generateMipmaps && !tex.mipmapsAutoUpdate)
      assert.equal(tex.source.dataReady, false)
      uploads.set(tex, [])
      tex.addEventListener('dispose', () => disposed++)
    },
    copyTextureToTexture(layer, array, src, dst) {
      const order = uploads.get(array)
      assert.equal(dst.z, order.length)
      assert.equal(array.mipmapsAutoUpdate, dst.z === array.image.depth - 1)
      assert.equal(src, null)
      assert.equal(array.image.width, layer.image.width)
      assert.equal(array.image.height, layer.image.height)
      assert.equal(array.wrapS, T.RepeatWrapping)
      assert.equal(array.wrapT, T.RepeatWrapping)
      assert(array.anisotropy >= layer.anisotropy)
      order.push(layer.name)
    },
  }
  const arrays = materialArrays(renderer, images)
  assert.deepEqual(uploads.get(arrays.terrain), terrain)
  assert.deepEqual(uploads.get(arrays.sea), sea)
  arrays.dispose()
  assert.equal(disposed, 2)
  // Sand reads the same bubble layer in either layout. Only the foam
  // field can use an independent resolution on the separate path.
  renderer.capabilities = { separateSea: true }
  images.foam.image.width *= 2
  const split = materialArrays(renderer, images)
  assert.deepEqual(uploads.get(split.sea), ['capillary', 'shore-bubbles'])
  for (const layout of [arrays, split]) {
    assert.equal(uploads.get(layout.sea)[bubbleLayer], 'shore-bubbles')
  }
  assert.deepEqual(uploads.get(split.terrain), terrain)
  assert.equal(uploads.size, 4)
  split.dispose()
  assert.equal(disposed, 4)
  images.dune.image.width /= 2
  assert.throws(() => materialArrays(renderer, images), /Incompatible material layers/)
})

test('shore bubble slopes match the heights of fine and broad caps across the repeat seam', async () => {
  const { data, info } = await sharp('public/assets/shore-bubbles.webp')
    .raw()
    .toBuffer({ resolveWithObject: true })
  assert.deepEqual([info.width, info.height, info.channels], [512, 512, 4])
  const height = (x, y) => (data[4 * (((y + 512) % 512) * 512 + ((x + 512) % 512)) + 2] * 7) / 255
  const spacing = 200 / 512 // mm per texel
  let fine = 0
  let broad = 0
  for (let y = 0; y < 512; y++) {
    for (let x = 0; x < 512; x++) {
      const h = height(x, y)
      if (h < 0.3) continue
      const left = height(x - 1, y)
      const right = height(x + 1, y)
      const up = height(x, y - 1)
      const down = height(x, y + 1)
      if (h > Math.max(left, right, up, down)) {
        if (h < 1) fine++
        if (h > 4) broad++
      }
      // Stay inside each cap, away from the filtered rim. Allow for 8-bit rounding.
      if (h < 0.65) continue
      const i = 4 * (y * 512 + x)
      assert(Math.abs((data[i] - 127.5) / 127 - (left - right) / (2 * spacing)) < 0.05)
      assert(Math.abs((data[i + 1] - 127.5) / 127 - (up - down) / (2 * spacing)) < 0.05)
    }
  }
  assert(fine > 1000 && broad > 0)
})

test('shore bubbles retain shared walls and wet junctions between clear openings', async () => {
  const { data, info } = await sharp('public/assets/shore-bubbles.webp')
    .raw()
    .toBuffer({ resolveWithObject: true })
  const { width, height } = info
  const at = (x, y) => 4 * (((y + height) % height) * width + ((x + width) % width))
  const cap = (x, y) => (data[at(x, y) + 2] * 7) / 255 > 0.4
  let shared = 0
  let junctions = 0
  let clear = 0
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = at(x, y)
      const h = (data[i + 2] * 7) / 255
      const life = data[i + 3] / 255
      if (h === 0 && life < 0.16) clear++
      // A junction lasts longer than the most persistent isolated cap.
      if (h < 0.3 && life > 0.88) junctions++
      if (h >= 0.24 || life <= 0.5) continue
      // A wall sits in a narrow saddle between two raised caps.
      if ((cap(x - 2, y) && cap(x + 2, y)) || (cap(x, y - 2) && cap(x, y + 2))) shared++
    }
  }
  assert(shared > 1500 && junctions > 100 && clear > 20000)
})
