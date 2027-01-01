import assert from 'node:assert/strict'
import test from 'node:test'
import sharp from 'sharp'
import { textureRequirements } from '../gpu/texture-limits.js'
import { makeSurface } from '../src/surfaces.js'
import { compile } from '../tools/gpu-shaders.mjs'
import { leafFinishes, packLeaf, sourceMap } from '../tools/leaf-materials.mjs'

test('raised veins follow the chart orientation and stop at leaf cutouts', () => {
  const color = Buffer.alloc(3 * 3 * 4, Buffer.from([30, 90, 40, 255]))
  const normal = Buffer.alloc(color.length, Buffer.from([128, 128, 255, 194]))
  normal[4 * 4 + 3] = 64
  const source = Buffer.from(normal)
  const blade = packLeaf('blade', 3, 3, color, normal, true)
  const palm = packLeaf('frond', 3, 3, color, normal, true)
  assert.deepEqual(normal, source)
  assert(palm[3 * 4] < 128 && palm[5 * 4] > 128)
  assert(palm[1 * 4 + 1] > 128 && blade[1 * 4 + 1] < 128)
  assert.equal(palm[4 * 4 + 3], 64)
  assert(palm[4 * 4 + 2] > palm[2])
  color[4 * 4 + 3] = 0
  const cutout = packLeaf('frond', 3, 3, color, normal, true)
  assert.equal(cutout[3 * 4], 128)
  assert.equal(cutout[1 * 4 + 1], 128)
})

test('worn and papery panels stay rougher than fresh tissue', () => {
  const color = Buffer.alloc(4 * 4, Buffer.from([40, 100, 32, 255]))
  const normal = Buffer.alloc(color.length, Buffer.from([128, 128, 255, 174]))
  const banana = packLeaf('musa', 4, 1, color, normal, true)
  assert(banana[2 * 4 + 2] > banana[2] + 60)
  color.set([146, 94, 48], 3 * 4)
  const scan = packLeaf('arum', 4, 1, color, normal, false)
  assert(scan[3 * 4 + 2] > scan[2])
  assert(scan[3 * 4 + 3] < scan[3])
})

function surface(id, kind) {
  return makeSurface({ multisample: { value: true } }, { [id + '-n']: {} }, id,
    ['FOLIAGE', 'DOUBLE', kind])
}

test('the complete leaf set ships matched XY, roughness and tissue maps at source resolution', async () => {
  for (const id of Object.keys(leafFinishes)) {
    const color = await sharp(sourceMap(id)).metadata()
    const source = await sharp(sourceMap(id + '-n')).metadata()
    const map = sharp('public/assets/' + id + '-n.webp')
    const { width, height, channels } = await map.metadata()
    assert.deepEqual([width, height, channels], [color.width, color.height, 4], id)
    assert.deepEqual([source.width, source.height], [width, height], id)
    const pixels = await map.resize(24, 24, { fit: 'fill' }).raw().toBuffer()
    const rough = pixels.filter((_, i) => i % 4 === 2)
    const tissue = pixels.filter((_, i) => i % 4 === 3)
    assert(new Set(rough).size >= 5 && Math.min(...rough) < 200, id)
    assert(new Set(tissue).size >= 5 && Math.max(...tissue) < 250, id)
    assert.equal(surface(id, 'SOFT').defines.LEAF_MASK, 1, id)
  }
  assert.equal(surface('sward', 'FLEX').defines.LEAF_MASK, undefined)
  assert.equal(surface('blade', 'STALK').defines.NORMAL_MAP, undefined)
})

test('the wet scan and crown paths use one surface lookup and keep shadow cutouts independent', () => {
  for (const [id, kind] of [['arum', 'SOFT'], ['ridge', 'COMPOUND']]) {
    const m = surface(id, kind)
    const program = material => compile({
      defines: material.defines, vert: material.vertexShader, frag: material.fragmentShader,
    })
    const p = program(m)
    const limits = textureRequirements([p])
    assert(limits.maxSampledTexturesPerShaderStage <= 16 && limits.maxSamplersPerShaderStage <= 16)
    assert.equal(p.fragment.match(/textureSample\w*\(img_normalTex,/g).length, 1)
    assert.match(p.fragment, /leafMoisture/)
    assert(p.uniforms.some(u => u.name === 'humidity'))
    const shadow = program(m.sunPass)
    assert(shadow.textures.some(t => t.name === 'albedo'))
    assert(!shadow.textures.some(t => t.name === 'normalTex' || t.name === 'leafWater'))
    assert.equal(shadow.textures.find(t => t.name === 'ridgeCover').visibility, 1)
  }
})

test('the last leaf mip keeps fractional cover through either side of the tree transition', async () => {
  const leaf = surface('pachira', 'COMPOUND')
  const program = compile({
    defines: { ...leaf.defines, USE_INSTANCING: 1, RANGE_FADE: 1, TREE_ORIGIN: 1 },
    vert: leaf.vertexShader, frag: leaf.fragmentShader,
  })
  assert.match(program.fragment, /subpixel = smoothstep/)
  assert.match(program.fragment, /area = fract/)
  const fract = v => v - Math.floor(v)
  const noise = (x, y, shift) => fract(52.982 * fract(x * .06711056 + y * .00583715 + shift))
  for (const id of ['pachira', 'fern', 'ramon']) {
    const alpha = await sharp(sourceMap(id)).extractChannel(3).raw().toBuffer()
    const fraction = alpha.reduce((a, v) => a + v, 0) / (255 * alpha.length)
    assert(fraction > .1 && fraction < .39, id + ' would vanish at the old threshold')
    // A half-complete crossover must not give preferential treatment to
    // opaque or transparent samples. Check the two halves independently.
    const hits = [0, 0], taps = [0, 0]
    for (let x = 0; x < 128; x++) for (let y = 0; y < 128; y++) {
      const group = Number(noise(x, y, 0) < .5)
      taps[group]++
      if (noise(y, x, .381) < fraction) hits[group]++
    }
    for (const i of [0, 1]) assert(Math.abs(hits[i] / taps[i] - fraction) < .01, id)
  }
})
