import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three'
import { exposure } from '../src/exposure.js'
import { uniform } from '../src/atmosphere.js'

function rendered(spatial, w, h, ow, oh) {
  const passes = []
  const renderer = { setRenderTarget() {}, render(scene) {
    passes.push(scene.children[0].material)
  } }
  const meter = exposure(false, uniform(0), null, spatial)
  meter.resize(w,h,ow,oh)
  meter.render(renderer, 0, new T.Camera())
  const result = {
    passCount: passes.length,
    defines: {...passes.at(-1).defines},
    sharpen: passes.at(-1).uniforms.sharpen.value,
    texelStep: passes.at(-1).uniforms.texelStep.value.toArray(),
    spatial: meter.spatial,
    active: meter.spatialActive,
    temporal: meter.temporal,
    inputSize: [meter.composite.width, meter.composite.height],
  }
  meter.dispose()
  return result
}
test('spatial opt-in shares the existing exposure pass count and low-res input; native has no reconstruction', () => {
  const baseline = rendered(false, 723,1309,1079,1953)
  const spatial = rendered(true, 723,1309,1079,1953)
  assert.equal(spatial.passCount, baseline.passCount)
  assert.deepEqual(spatial.defines, {SPATIAL_UPSCALE:1})
  assert.deepEqual(baseline.defines, {})
  assert.equal(spatial.spatial,true)
  assert.equal(spatial.active,true)
  assert.equal(baseline.spatial,false)
  assert.equal(baseline.active,false)
  assert.equal(spatial.temporal,false)
  assert.deepEqual(spatial.inputSize,baseline.inputSize)
  assert.deepEqual(spatial.texelStep,baseline.texelStep)
  assert(spatial.sharpen > 0)
  const native = rendered(true,1079,1953,1079,1953)
  assert.equal(native.sharpen,0)
  assert.equal(native.active,false)
})
