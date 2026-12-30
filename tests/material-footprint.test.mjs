import assert from 'node:assert/strict'
import test from 'node:test'
import { textureRequirements } from '../gpu/texture-limits.js'
import { compile } from '../tools/gpu-shaders.mjs'
import { makeSurface, materialFootprint } from '../src/surfaces.js'

test('temporal diffuse gradients recover half the lost mip distance and keep the larger rounded axis', () => {
  for (const scale of [50, 60, 67, 75, 85]) {
    const f = materialFootprint(16 * scale, 9 * scale, 1600, 900, true)
    assert.equal(f, Math.sqrt(scale / 100))
    assert.equal(materialFootprint(16 * scale, 9 * scale, 1600, 900, false), 1)
  }
  assert.equal(materialFootprint(809, 1465, 1079, 1953, true), Math.sqrt(1465 / 1953))
  assert.equal(materialFootprint(500, 400, 500, 400, true), 1)
  assert.equal(materialFootprint(0, 0, 500, 400, true), 1)
  assert.equal(materialFootprint(50, 40, 500, 400, true), Math.SQRT1_2)
})

function surface(id, flags) {
  const m = makeSurface({ multisample: { value: true } }, { [id + '-n']: {} }, id, flags)
  return compile({ defines: m.defines, vert: m.vertexShader, frag: m.fragmentShader })
}

test('terrain and bark retain separate relief gradients and the reef keeps its filtered normal map', () => {
  const sand = surface('sand', ['GROUND', 'LOCAL_COLOR'])
  const rock = surface('reef', ['STONE', 'DOUBLE'])
  const trunk = surface('tree', ['BARK'])
  for (const p of [sand, rock, trunk]) {
    assert(p.uniforms.some(u => u.name === 'detailFootprint'))
    const limits = textureRequirements([p])
    assert(limits.maxSampledTexturesPerShaderStage <= 16 && limits.maxSamplersPerShaderStage <= 16)
  }
  assert.match(sand.fragment, /textureSampleGrad\(img_terrainMaps/)
  assert.match(rock.fragment, /textureSampleGrad\(img_albedo/)
  assert.match(rock.fragment, /textureSample\(img_normalTex/)
  assert.match(trunk.fragment, /textureSampleGrad\(img_albedo/)
  assert.match(trunk.fragment, /textureSampleGrad\(img_normalTex/)
})

test('fronds have a single unbiased coverage lookup and no extra fetch for tissue detail', () => {
  const palm = surface('frond', ['FOLIAGE', 'LOCAL_COLOR', 'DOUBLE', 'FROND'])
  assert.equal(palm.fragment.match(/textureSample\w*\(img_albedo,/g).length, 1)
  assert.match(palm.fragment, /textureSample\(img_albedo,/)
  assert.equal(palm.fragment.match(/textureSample\w*\(img_normalTex,/g).length, 1)
  assert.match(palm.fragment, /textureSampleGrad\(img_normalTex,/)
  const dew = surface('blade', ['FOLIAGE', 'BLADE', 'DOUBLE'])
  assert(!dew.uniforms.some(u => u.name === 'detailFootprint'))
  assert.match(dew.fragment, /textureSample\(img_normalTex,/)
})
