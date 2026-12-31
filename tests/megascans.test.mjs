import { test } from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { compile } from '../tools/gpu-shaders.mjs'
import { makeSurface } from '../src/surfaces.js'
import { textureRequirements } from '../gpu/texture-limits.js'

const image = name => sharp('public/assets/' + name + '.webp')

test('meadow blades and solid sedges share the scanned finish without cutting holes in sedges', () => {
  const textures = { sward: {}, 'sward-n': {} }
  for (const id of ['sward', 'grass']) {
    const flags = ['FOLIAGE', 'LOCAL_COLOR', 'FLEX', 'DOUBLE']
    if (id === 'grass') flags.push('GRASS')
    const material = makeSurface({ multisample: { value: true } }, textures, id, flags)
    assert.equal(material.uniforms.albedo.value, textures.sward)
    assert.equal(material.uniforms.normalTex.value, textures['sward-n'])
    const program = m => compile({ defines: m.defines, vert: m.vertexShader, frag: m.fragmentShader })
    const lit = program(material)
    const limits = textureRequirements([lit])
    assert(limits.maxSampledTexturesPerShaderStage <= 16 && limits.maxSamplersPerShaderStage <= 16)
    assert.equal(lit.fragment.match(/textureSample\w*\(img_normalTex,/g)?.length, 1)
    assert.match(lit.fragment, /sampleN\[2u\]/)
    assert.match(lit.fragment, /sampleN\[3u\]/)
    const shadow = program(material.sunPass)
    assert.equal(shadow.textures.some(t => t.name === 'albedo'), id === 'sward')
    assert(!shadow.textures.some(t => t.name === 'normalTex'))
  }
})

test('the two sedge sampling strips stay inside green and dry blades and carry tissue detail', async () => {
  for (const tile of [0, 6]) {
    const rect = { left: tile * 192 + 77, top: 1076, width: 38, height: 408 }
    const alpha = await image('sward').extract(rect).extractChannel(3).raw().toBuffer()
    assert(alpha.every(v => v > 245))
    const data = await image('sward-n').extract(rect).raw().toBuffer()
    for (const channel of [2, 3]) {
      const values = data.filter((_, i) => i % 4 === channel)
      const mean = values.reduce((n, v) => n + v, 0) / values.length
      assert(mean > 95 && mean < 215)
      assert(new Set(values).size > 20)
    }
  }
})

test('inland bark contains both dry roughness and height in the tiled wood material', async () => {
  for (const id of ['ficus', 'selva']) {
    const bark = makeSurface({ multisample: { value: false } }, { [id + '-n']: {} }, id, ['WOOD'])
    assert(bark.defines.TILED_BARK && bark.defines.SELVA)
    for (const name of [id, id + '-n']) {
      const values = await image(name).resize(64).extractChannel(3).raw().toBuffer()
      assert(Math.max(...values) - Math.min(...values) > 15)
    }
  }
})
