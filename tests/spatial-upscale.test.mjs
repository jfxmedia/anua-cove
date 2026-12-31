import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three'
import { exposure } from '../src/exposure.js'
import { uniform } from '../src/atmosphere.js'
import { compile } from '../tools/gpu-shaders.mjs'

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

test('sharpness follows display pixels and only the final pass sees the reconstructed frame', () => {
  const meter = exposure(false)
  const resolved = new T.Texture()
  const camera = new T.Camera()
  const draws = []
  const renderer = {
    setRenderTarget() {},
    render(scene) {
      const { uniforms: u } = scene.children[0].material
      draws.push([u.source.value, u.sharpen?.value, u.sharpness?.value, u.displayStep?.value.toArray(), u.temporal?.value])
    },
  }
  function check(amount, lift, outputStep, input = null) {
    draws.length = 0
    meter.render(renderer, 0, camera, input)
    assert.equal(draws.length, 6)
    for (const [source, , sharpness] of draws.slice(0, -1)) {
      assert.notEqual(source, resolved)
      assert.equal(sharpness, undefined)
    }
    assert.deepEqual(draws.at(-1), [input ?? meter.composite.texture, lift, amount, outputStep, !!input])
  }
  const pixel = [1 / 640, 1 / 480]
  meter.resize(320, 240, 640, 480)
  check(0, 0.42, pixel)
  meter.setSharpness(0.6)
  check(0.6, 0, pixel, resolved)
  check(0.6, 0.42, pixel)
  meter.resize(900, 600)
  const native = [1 / 900, 1 / 600]
  check(0.6, 0, native)
  check(0.6, 0, native, resolved)
  for (const [input, expected] of [[2, 1], [-0.5, 0], [NaN, 0]]) {
    meter.setSharpness(input)
    check(expected, 0, native)
  }
  resolved.dispose()
  meter.dispose()
})

test('both presentation shaders compile with the same four texture bindings and a zero-strength bypass', () => {
  for (const spatial of [false, true]) {
    const meter = exposure(false, undefined, null, spatial)
    let final
    meter.render({
      setRenderTarget() {},
      render(scene) { final = scene.children[0].material },
    }, 0, new T.Camera())
    const { vertexShader: vert, fragmentShader: frag, defines } = final
    const shader = compile({ vert, frag, defines })
    assert.deepEqual(shader.textures.map(t => [t.name, t.visibility]),
      [['exposureMap', 1], ['source', 2], ['smallHalo', 2], ['wideHalo', 2]])
    assert.match(frag, /if\(sharpness<=0\.\)return c;/)
    assert.match(shader.fragment, /textureSampleLevel/)
    meter.dispose()
  }
})
