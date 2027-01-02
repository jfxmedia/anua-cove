import assert from 'node:assert/strict'
import test from 'node:test'
import { pigments } from '../src/coast.js'
import { creekAt } from '../src/jungle-creek.js'
import { course } from '../src/upper-course.js'
import { makeSurface } from '../src/surfaces.js'
import { compile } from '../tools/gpu-shaders.mjs'
import { textureRequirements } from '../gpu/texture-limits.js'

test('stone exposure follows the grade, gravel tongue and outside of each bend', () => {
  const site = { s: 100, width: .6, side: .53, bank: -.07, bend: 0, slope: .01, vx: -.15, vz: 0, air: 0 }
  const paint = change => pigments(78, 38, 6, { ...site, ...change })
  const bar = paint({ bend: .18 }), cut = paint({ bend: -.18 })
  assert(bar[1] > cut[1] && bar[2] < cut[2])
  assert.deepEqual(bar, paint({ bend: -.18, side: -site.side }))
  const base = paint({})
  assert(paint({ slope: .17 })[2] > base[2])
  assert(paint({ vx: -1.4 })[2] > base[2])
  assert.deepEqual(base, paint({ lift: .052, foam: 1 }))
  assert.deepEqual(paint({ bank: 1.3 }), pigments(78, 38, 6, null))
})

test('the channel survey leaves fine pools and exposes coarser steps through the packed height', () => {
  const pools = [], rapids = []
  for (const { x, z } of course) {
    if (x < 19) continue
    const c = creekAt(x, z)
    const [soil, damp, coarse] = pigments(x, z, c.level - c.depth, c)
    assert([soil, damp, coarse].every(v => v >= 0 && v <= 1))
    const packed = Math.fround(2 * Math.round(512 * c.level) + coarse)
    const residue = packed - 2 * Math.floor(.5 * packed)
    assert(Math.abs(residue - coarse) < .001)
    const speed = Math.hypot(c.vx, c.vz)
    if (c.width > 1 && speed < .27) pools.push(residue)
    if (c.slope > .12 && speed > 1.04) rapids.push(residue)
  }
  const mean = a => a.reduce((x, y) => x + y, 0) / a.length
  assert(pools.length > 10 && rapids.length > 10)
  assert(mean(pools) < .35 && mean(rapids) > .78)
})

test('river outcrops use the existing limestone and terrain scans within the portable layout', () => {
  const maps = { reef: {}, 'reef-n': {} }
  for (const value of [true, false]) {
    const mat = makeSurface({ multisample: { value } }, maps, 'sand', ['GROUND', 'LOCAL_COLOR'])
    assert.equal(mat.uniforms.albedo.value, maps.reef)
    assert.equal(mat.uniforms.normalTex.value, maps['reef-n'])
    const p = compile({ vert: mat.vertexShader, frag: mat.fragmentShader, defines: mat.defines })
    assert.match(p.fragment, /^fn riverStone\w*\(/m)
    for (const id of ['terrainMaps', 'albedo', 'normalTex', 'strata', 'strataN'])
      assert(p.textures.some(t => t.name === id))
    const limits = textureRequirements([p])
    assert(limits.maxSampledTexturesPerShaderStage <= 16 && limits.maxSamplersPerShaderStage <= 16)
    mat.dispose()
  }
})
