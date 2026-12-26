import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { RGBA_ASTC_4x4_Format, RGBA_BPTC_Format, RGB_ETC2_Format } from 'three'
import { scenerySource, compressedScenery } from '../gpu/scenery-textures.js'
import { foliageMaps } from '../src/scenery-maps.js'

const astc = new Set(['texture-compression-astc'])
const etc = new Set(['texture-compression-etc2'])
const bc = new Set(['texture-compression-bc'])
test('only validated foliage albedo uses native ASTC; normal and physics maps remain exact', () => {
  for (const id of foliageMaps) {
    assert.deepEqual(scenerySource(id, astc, true), {file:id+'-astc.ktx2',formats:[RGBA_ASTC_4x4_Format]})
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

test('native ASTC files are linear full size with all twelve mip levels', async () => {
  for (const id of foliageMaps) {
    const f = await readFile(new URL('../public/assets/'+id+'-astc.ktx2',import.meta.url))
    assert.equal(f.readUInt32LE(12),157) // VK_FORMAT_ASTC_4x4_UNORM_BLOCK
    assert.equal(f.readUInt32LE(20),2048)
    assert.equal(f.readUInt32LE(24),2048)
    assert.equal(f.readUInt32LE(40),12)
    assert.equal(f.readUInt32LE(44),2) // Zstandard
    let extent=2048
    for(let mip=0;mip<12;mip++){
      assert.equal(Number(f.readBigUInt64LE(96+mip*24)), Math.ceil(extent/4)**2*16)
      extent=Math.max(1,extent/2)
    }
  }
})
