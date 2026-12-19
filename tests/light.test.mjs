import test from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { crownCover, ridge } from '../src/crown-cover.js'
import { atmosphere } from '../src/atmosphere.js'
import { layout, islandLayout, leafLayout } from '../src/probe-layout.js'
import { irradiance } from '../src/irradiance.js'

test('Sky and leaf visibility fields decode within WebGL 2 limits', async () => {
  const { nx, ny, nz, keys } = layout
  const { data, info } = await sharp('public/assets/light.png')
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  const wide = await sharp('public/assets/island-light.png')
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  const near = await sharp('public/assets/leaf-shelter.png')
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  assert.equal(info.channels, 4)
  assert(ny * keys <= 256)
  // Stand in for Canvas2D after PNG decoding, then use the runtime unpacker.
  const canvas = {
    getContext() {
      let pixels
      return {
        drawImage(image) {
          pixels = image === info ? data : image === wide.info ? wide.data : near.data
        },
        getImageData() {
          return { data: pixels }
        },
      }
    },
  }
  const previous = globalThis.document
  globalThis.document = { createElement: () => canvas }
  try {
    const u = {}
    const field = irradiance(u, info, wide.info, near.info)
    const sky = u.canopyLight.value.image
    assert.equal(field.mode, 'off')
    const island = u.islandSky.value.image
    assert.deepEqual(
      [island.width, island.height, island.depth],
      [islandLayout.nx, islandLayout.nz, islandLayout.ny],
    )
    assert(Math.max(island.width, island.height, island.depth) <= 256)
    const leaf = u.leafShelter.value.image
    assert.deepEqual(
      [leaf.width, leaf.height, leaf.depth],
      [leafLayout.nx, leafLayout.nz, leafLayout.ny],
    )
    assert(Math.max(leaf.width, leaf.height, leaf.depth) <= 256)
    assert.equal(leaf.data.length, leaf.width * leaf.height * leaf.depth)
    assert(leaf.data.some((a) => a > 100) && leaf.data.some((a) => a === 0))
    for (let i = 0; i < leaf.data.length; i += 997) assert.equal(leaf.data[i], near.data[4 * i])
    const ridgeBytes = 2 * ridge.width * ridge.height
    assert.equal(u.ridgeCover.value.image.data.length, ridgeBytes)
    assert.equal(field.bytes, nx * ny * nz * 4 + island.data.length + leaf.data.length + ridgeBytes)
    const open = (x, z) => island.data[4 * (x + 50 + island.width * (z + 33 + island.height * 5))]
    assert(open(0, 62) > open(-5, 35))
    assert.deepEqual(Object.keys(u), [
      'leafShelter',
      'canopyLight',
      'islandSky',
      'ridgeCover',
      'bounceMap',
      'bounceKey',
    ])
    assert.equal(field.available, false)
    assert.equal(field.update(9.7), false)
    assert.equal(u.bounceMap.value, null)
    assert.equal(u.bounceKey.value, -1)
    assert.equal(field.choose, undefined)
    assert.deepEqual([sky.width, sky.height, sky.depth], [nx, nz, ny])
    const address = (x, z, y) => 4 * ((x + 20) * 2 + nx * ((z + 10) * 2 + nz * (y + 1.5) * 2))
    const trail = address(-0.5, 14, 2.5),
      sand = address(0, 3, 1),
      lagoon = address(0, -3, 0.5)
    assert(sky.data[trail] > 2 && sky.data[trail] < sky.data[sand] / 3)
    assert(sky.data[lagoon] > sky.data[sand])
    assert(sky.data[sand + 2] < 115, 'main opening faces seaward')
    field.dispose()
  } finally {
    if (previous === undefined) delete globalThis.document
    else globalThis.document = previous
  }
})

test('Daylight stays aligned to the sampled sun path and warms near the horizon', () => {
  const { clock, u } = atmosphere(null)
  const at = (t) => {
    clock(t)
    assert(Math.abs(u.sun.value.length() - 1) < 1e-6)
    return { x: u.sun.value.x, y: u.sun.value.y, b: u.direct.value.b, r: u.direct.value.r }
  }
  const morning = at(7.5),
    noon = at(12),
    evening = at(16.5)
  assert(morning.x > 0 && evening.x < 0)
  assert(Math.abs(morning.x + evening.x) < 1e-5)
  assert(morning.y < noon.y && morning.y > 0)
  assert(morning.b / morning.r < noon.b / noon.r)
  assert.equal(noon.y, Math.sin(1.098))
})

test('Leaf transmission fits in the existing normal maps, independently of coverage', async () => {
  for (const species of ['blade', 'musa', 'epiphyte', 'frond', 'parlor', 'pachira']) {
    const path = 'public/assets/' + species
    const color = await sharp(path + '.webp').metadata()
    const { data, info } = await sharp(path + '-n.webp')
      .raw()
      .toBuffer({ resolveWithObject: true })
    assert.deepEqual([info.width, info.height, info.channels], [color.width, color.height, 4])
    assert(color.hasAlpha)
    const levels = new Set()
    for (let i = 3; i < data.length; i += 4) levels.add(data[i])
    const darkest = species === 'pachira' ? 74 : 64
    assert(Math.abs(Math.min(...levels) - darkest) <= 2, species)
    assert(Math.max(...levels) >= 200 && Math.max(...levels) <= 246, species)
    assert(levels.size >= 10, species)
  }
})

test('eastern canopy shade follows overlapping crowns and leaves clearings open', () => {
  const { stamp, texture } = crownCover()
  const { width, height, data } = texture.image
  const i = Math.floor((698 - ridge.x) / ridge.pitch)
  const j = Math.floor((95 - ridge.z) / ridge.pitch)
  const x = ridge.x + (i + 0.5) * ridge.pitch
  const z = ridge.z + (j + 0.5) * ridge.pitch
  const k = 2 * (j * width + i)
  assert.equal(data[k], 0)
  stamp(x, z, 137, 6)
  const first = data[k]
  assert(0 < data[k + 4] && data[k + 4] < data[k + 2] && data[k + 2] < first)
  assert.equal(data[k + 6], 0)
  stamp(x, z, 112, 6)
  assert(data[k] > first)
  assert.equal(data[k + 1], 137)
  stamp(x, z, 142, 6)
  assert.equal(data[k + 1], 142)
  for (let n = 0; n < 10; n++) stamp(x, z, 142, 6)
  assert.equal(data[k], 255)
  assert.equal(data[0], 0)
  assert.equal(data[2 * width * height - 2], 0)
  texture.dispose()
})
