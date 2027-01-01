import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three'
import { definesFor } from '../gpu/layout.js'
import { motionTag } from '../gpu/motion-inputs.js'
import { atmosphere, uniform } from '../src/atmosphere.js'
import { rainShower } from '../src/rain-shower.js'
import { offshoreWind } from '../src/sea-wind.js'
import { drawSamples } from '../src/startup.js'
import { compile } from '../tools/gpu-shaders.mjs'

test('one fixed drop buffer survives warmup, pauses, dives and a return to dry weather', () => {
  const scene = new T.Scene()
  const { u, clock } = atmosphere(null)
  u.eyeDepth = uniform(-1.6)
  u.seaWind = uniform(new T.Vector4())
  u.particleEffects = uniform(false) // the optional sea solver does not gate the weather
  const rain = rainShower(scene, u)
  const { mesh } = rain
  const { geometry } = mesh
  const drops = geometry.attributes.drop
  assert.deepEqual(scene.children, [mesh])
  assert.equal(mesh.visible, false)
  drawSamples({
    setRenderTarget() {},
    render() {
      assert.equal(mesh.visible, true)
      assert.equal(geometry.instanceCount, 1)
    },
  }, scene, new T.PerspectiveCamera(), null)
  assert.equal(mesh.visible, false)
  assert.equal(geometry.instanceCount, 0)
  function count(t, eye = -1.6) {
    u.t.value = t
    u.eyeDepth.value = eye
    offshoreWind(t, u.seaWind.value)
    clock(8.5)
    rain.step(t)
    assert.equal(mesh.visible, geometry.instanceCount > 0)
    return geometry.instanceCount
  }
  assert.equal(count(0), 0)
  assert.equal(count(270), 0)
  const fine = count(275)
  const incoming = count(284)
  const diameter = i => drops.getW(i)
  assert(fine > 0 && fine < incoming)
  assert(Array.from({ length: fine }, (_, i) => diameter(i)).every(mm => mm > .3 && mm < .8))
  assert(Array.from({ length: drops.count }, (_, i) => diameter(i)).some(mm => mm > 2.8))
  const peak = count(300)
  assert(incoming > 0 && incoming < peak)
  assert.equal(peak, drops.count)
  assert(peak <= 2048)
  const travel = u.mistTravel.value.clone()
  assert.equal(count(300), peak)
  assert.deepEqual(u.mistTravel.value, travel)
  assert.equal(count(300, -.028), 0)
  assert.equal(count(300, 2), 0)
  assert.equal(count(300), peak)
  assert(count(311) < peak)
  assert.equal(count(336), 0)
  assert.equal(count(660), peak)
  rain.reset()
  assert.equal(mesh.visible, false)
  assert.equal(count(284), incoming)
  assert.equal(drops.version, 0)
  rain.dispose()
  assert.equal(scene.children.length, 0)
})

test('WebGPU trails borrow crown and scenery depth, without inheriting bed motion', () => {
  const { mesh } = rainShower(new T.Scene(), {})
  const m = mesh.material
  assert(m.transparent && m.depthTest && !m.depthWrite)
  assert.equal(motionTag(mesh), 0)
  const shader = compile({ defines: definesFor(mesh), vert: m.vertexShader, frag: m.fragmentShader })
  assert.deepEqual(shader.textures.map(t => [t.name, t.visibility, t.samplerVisibility]), [
    ['ridgeCover', 1, 1], ['shadowTex', 1, 1], ['movingTex', 1, 1],
    ['cloudShade', 1, 1], ['depth', 2, 0],
  ])
  assert.match(shader.fragment, /textureLoad\(img_depth,/)
  for (const name of shader.attributes) assert(mesh.geometry.hasAttribute(name))
  for (const name of ['t', 'eyeDepth', 'mistTravel', 'seaWind', 'cameraPosition'])
    assert(shader.uniforms.some(u => u.name === name))
})
