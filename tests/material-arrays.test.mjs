import test from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import * as T from 'three'
import { materialArrays } from '../src/material-arrays.js'

test('the layers share a size and preserve native detail, alpha and independent mip levels', async () => {
  const terrain = ['sand', 'sand-n', 'dune', 'dune-n', 'earth', 'earth-n']
  const sea = ['foam', 'capillary']
  const images = {}
  for (const name of [...terrain, ...sea]) {
    const meta = await sharp(
      'public/assets/' + name + (sea.includes(name) ? '.png' : '.webp'),
    ).metadata()
    if (terrain.includes(name)) assert(meta.hasAlpha)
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
  // Separately bound images may have different dimensions and shouldn't
  // allocate another copy of the foam or ripple map in a sea array.
  renderer.capabilities = { separateSea: true }
  images.foam.image.width *= 2
  const split = materialArrays(renderer, images)
  assert.equal(split.sea, null)
  assert.deepEqual(uploads.get(split.terrain), terrain)
  assert.equal(uploads.size, 3)
  split.dispose()
  assert.equal(disposed, 3)
  images.dune.image.width /= 2
  assert.throws(() => materialArrays(renderer, images), /Incompatible material layers/)
})
