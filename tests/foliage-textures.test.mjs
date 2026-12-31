import test from 'node:test'
import sharp from 'sharp'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { RGBA_ASTC_4x4_Format, RGBA_ASTC_8x8_Format, RGBA_BPTC_Format, RGB_ETC2_Format } from 'three'
import { scenerySource, compressedScenery } from '../gpu/scenery-textures.js'
import { foliageMaps, foliageBlock } from '../src/scenery-maps.js'

const astc = new Set(['texture-compression-astc'])
const etc = new Set(['texture-compression-etc2'])
const bc = new Set(['texture-compression-bc'])
test('only validated foliage albedo uses native ASTC; normal and physics maps remain exact', () => {
  for (const id of foliageMaps) {
    assert.deepEqual(scenerySource(id, astc, true), {file:id+'-astc.ktx2',formats:[foliageBlock(id) === 8 ? RGBA_ASTC_8x8_Format : RGBA_ASTC_4x4_Format]})
    assert.equal(scenerySource(id, astc, false), undefined)
    assert.equal(scenerySource(id, bc, true), undefined)
    assert.equal(scenerySource(id+'-n', astc, true), undefined)
  }
  for(const id of ['foam','shore-bubbles','swell','sand','strata','pachira-n','frond-n'])
    assert.equal(scenerySource(id, astc, true), undefined)
  assert.deepEqual(scenerySource('tree',etc,true),{file:'tree.ktx2',formats:[RGB_ETC2_Format]})
  assert.deepEqual(scenerySource('tree',bc,true),{file:'tree.ktx2',formats:[RGBA_BPTC_Format]})
  assert.equal(scenerySource('tree',astc,true),undefined)
  assert.equal(compressedScenery(astc,true,true),undefined)
  assert.equal(compressedScenery(new Set(),false,true),undefined)
})

test('native ASTC files match the full-resolution WebP and its complete linear mip chain', async () => {
  assert.deepEqual([...foliageMaps].sort(), ['epiphyte', 'frond', 'musa', 'pachira', 'parlor'])
  for (const id of foliageMaps) {
    const { width, height } = await sharp('public/assets/' + id + '.webp').metadata()
    assert.equal(width, id === 'frond' ? 4096 : 2048, id)
    assert.equal(height, width)
    const levels = Math.log2(width) + 1
    const f = await readFile('public/assets/' + id + '-astc.ktx2')
    const edge = foliageBlock(id)
    assert.equal(f.readUInt32LE(12), edge === 8 ? 171 : 157)
    assert.equal(f.readUInt32LE(20), width)
    assert.equal(f.readUInt32LE(24), height)
    assert.equal(f.readUInt32LE(40), levels)
    assert.equal(f.readUInt32LE(44), 2) // Zstandard
    for (let mip = 0; mip < levels; mip++) {
      const extent = width >> mip
      const header = 80 + mip * 24
      assert.equal(Number(f.readBigUInt64LE(header + 16)), Math.ceil(extent / edge) ** 2 * 16)
      assert(f.readBigUInt64LE(header) + f.readBigUInt64LE(header + 8) <= f.length)
    }
  }
})

test('the mobile loader decodes the full palm and falls back after a failed download', async t => {
  const loader = compressedScenery(astc, false, true)
  t.after(() => loader.dispose())
  const nativeFetch = globalThis.fetch
  const downloads = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url.startsWith('data:application/wasm')) return nativeFetch(url, options)
    downloads.push(url)
    assert(options.signal instanceof AbortSignal)
    if (url.endsWith('parlor-astc.ktx2')) return new Response(null, { status: 503 })
    return new Response(await readFile('public/' + url.slice(2)))
  })
  const crown = await loader.load('frond')
  assert.equal(crown?.format, RGBA_ASTC_8x8_Format)
  assert.equal(crown.image.width, 4096)
  assert.equal(crown.mipmaps.length, 13)
  assert.equal(crown.mipmaps[0].data.byteLength, 4096 ** 2 / 4)
  assert.equal(crown.mipmaps.at(-1).data.byteLength, 16)
  crown.dispose()
  const pachira = await loader.load('pachira')
  assert.equal(pachira?.format, RGBA_ASTC_4x4_Format)
  pachira.dispose()
  assert.equal(await loader.load('parlor'), undefined)
  assert.equal(await loader.load('frond-n'), undefined)
  assert.deepEqual(downloads, ['./assets/frond-astc.ktx2', './assets/pachira-astc.ktx2', './assets/parlor-astc.ktx2'])
})
