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
    if (name !== 'capillary') assert(meta.hasAlpha)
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

test('foam retains the drift means and the same drainage contrast across the tile boundary', async () => {
  const { data, info } = await sharp('public/assets/foam.png').raw().toBuffer({ resolveWithObject: true })
  const { width, height, channels } = info
  assert.deepEqual([width, height, channels], [512, 512, 4])
  const sums = [0, 0, 0, 0]
  let variation = 0
  let seam = 0
  let survivors = 0
  let centres = 0
  let crossings = 0
  const filled = (x, y) => data[4 * (((y + height) % height) * width + (x + width) % width) + 3] > 186
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = 4 * (y * width + x)
      for (let k = 0; k < 4; k++) sums[k] += data[i + k]
      const rank = data[i + 3]
      // About a tenth of the knots should survive 1.28 standard deviations.
      if (rank > 186) {
        survivors++
        // A draining patch keeps a rounded core about 8 mm across.
        // A thin network can have the same histogram but few interiors.
        if (filled(x - 2, y) && filled(x + 2, y) && filled(x, y - 2) && filled(x, y + 2)) centres++
      }
      const left = data[x ? i - 1 : i + 4 * (width - 1) + 3]
      const above = data[y ? i - 4 * width + 3 : i + 4 * (height - 1) * width + 3]
      // At quarter load, many crossings at the same coverage indicate
      // thin outlines. Too few leave only large unbroken swatches.
      if ((rank >= 158) !== (left >= 158)) crossings++
      if ((rank >= 158) !== (above >= 158)) crossings++
      const dx = Math.abs(rank - left)
      const dy = Math.abs(rank - above)
      variation += dx + dy
      if (!x) seam += dx
      if (!y) seam += dy
    }
  }
  const n = width * height
  const means = [0.5115, 0.3337, 0.5583, 0.5]
  sums.forEach((sum, k) => assert(Math.abs(sum / (255 * n) - means[k]) < 0.0001))
  assert(survivors > 0.09 * n && survivors < 0.11 * n)
  assert(centres > 0.55 * survivors)
  assert(crossings > 5500 && crossings < 10500)
  assert(seam / (width + height) < 1.35 * variation / (2 * n))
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

test('dense foam opens into broad windows with few isolated pinholes', async () => {
  // On the one-metre tile, a circular gap 2 cm across occupies about
  // 82 texels. Follow components across the repeat in both directions.
  const { data, info } = await sharp('public/assets/foam.png')
    .extractChannel(3).raw().toBuffer({ resolveWithObject: true })
  const { width, height } = info
  const queue = new Uint32Array(data.length)
  for (const threshold of [54, 75, 95]) {
    const visited = new Uint8Array(data.length)
    let tiny = 0, broad = 0, open = 0, windows = 0, largest = 0
    for (let i = 0; i < data.length; i++) {
      if (visited[i] || data[i] >= threshold) continue
      visited[i] = 1
      queue[0] = i
      let size = 1
      for (let j = 0; j < size; j++) {
        const k = queue[j], x = k % width, row = k - x
        const neighbours = [
          row + (x + width - 1) % width, row + (x + 1) % width,
          (k + width) % data.length, (k + width * (height - 1)) % data.length,
        ]
        for (const p of neighbours) {
          if (visited[p] || data[p] >= threshold) continue
          queue[size++] = p
          visited[p] = 1
        }
      }
      if (size < 80) tiny++
      if (size >= 500) broad += size
      // About the area of a 10 cm opening. Keep several distinct
      // windows as the smaller pockets connect across the film.
      if (size >= 2000) windows += size
      largest = Math.max(largest, size)
      open += size
    }
    assert(tiny < 20, 'small specks scattered across a white patch')
    assert(open > 0.04 * data.length && broad > 0.75 * open, 'keep large clear windows between webs')
    if (threshold >= 75) {
      assert(windows > 0.5 * open, 'the main windows should outgrow the small pockets')
      assert(largest < 0.45 * open, 'keep a bridge between neighbouring windows')
    }
  }
})
