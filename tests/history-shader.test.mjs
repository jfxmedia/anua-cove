import test from 'node:test'
import assert from 'node:assert/strict'
import { translate } from 'naga-wasm'
import { historyShader, sampleGrid } from '../tools/history-shader.mjs'
import { reconstructionWGSL } from '../gpu/reconstruction.js'

test('offline sample positions project to exactly the selected high-resolution pixel centers', () => {
  for (const [factor, stride] of [[2, 4], [4, 8], [2, 3], [3, 4]]) {
    const phases = new Set()
    for (let i = 0; i < 32; ++i) {
      const { jitter, code } = sampleGrid(i, factor, stride)
      phases.add(code)
      assert(code >= 0 && code < stride ** 2)
      const offset = [code % stride, Math.floor(code / stride)]
      for (let k = 0; k < 2; ++k) {
        assert.equal((11.5 - jitter[k]) * stride, 11 * stride + offset[k] + .5)
      }
    }
    assert(phases.size >= (stride === 2 * factor ? 12 : 7))
  }
})

test('training instrumentation validates and never adds a storage buffer to gameplay', () => {
  assert(!reconstructionWGSL.includes('var<storage,read_write>'))
  assert.throws(() => historyShader(3), /reference samples/)
  for (const factor of [2, 4]) {
    const source = historyShader(factor)
    for (const id of ['source', 'depth', 'tags', 'scenery', 'seaDepth', 'seaTags'])
      assert(source.includes('textureLoad(' + id + ',sensor('))
    assert(source.includes('textureLoad(pastMeta,vec2i(prevMetaUV*r),0)'))
    assert.equal(translate({ from: 'wgsl', source, to: 'spirv' })[0], 0x07230203)
  }
})
