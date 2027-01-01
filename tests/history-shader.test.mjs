import test from 'node:test'
import assert from 'node:assert/strict'
import { translate } from 'naga-wasm'
import { historyShader, sampleGrid, spatialShader, spatialReplay } from '../tools/history-shader.mjs'
import { spatialWeights } from '../gpu/spatial-weights.js'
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

test('the spatial kernel only sees the four decimated taps and never the reference', () => {
  assert.equal(spatialWeights.length, 13)
  assert(spatialWeights.every(row => row.length === 4 && row.every(Number.isFinite)))
  for (const [factor, stride] of [[2, 4], [2, 3], [3, 4]]) {
    const train = spatialShader(factor, stride)
    assert(train.includes('textureLoad(source,at*' + factor))
    assert(train.indexOf('records[k]') < train.indexOf('let eligible='))
    const replay = spatialReplay(factor, stride, true)
    assert(replay.includes('var c=neuralSpatial('))
    // Four decimated colors enter the model. The later water-only
    // correction may confirm a peak, also on the decimated grid.
    assert.equal(replay.match(/textureLoad\(source,/g).length, 5)
    const main = replay.slice(replay.indexOf('fn main('))
    assert.equal(main.match(/textureLoad\(source,sensor\(/g).length, 4)
    assert.equal(replay.match(/textureLoad\(source,sensor\(samplePoint\),0\)/g).length, 1)
    assert.match(replay, /textureLoad\(seaTags,sensor\(probe\),0\)/)
    assert(main.indexOf('c=filterSunGrid(')>main.indexOf('var c=neuralSpatial('))
    assert(!replay.includes('records[') && !replay.includes('textureLoad(source,at'))
    for (const source of [train, replay, spatialReplay(factor, stride, false)])
      assert.equal(translate({ from: 'wgsl', source, to: 'spirv' })[0], 0x07230203)
  }
})
