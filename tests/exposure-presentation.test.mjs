import assert from 'node:assert/strict'
import test from 'node:test'
import { Camera, Texture, NearestFilter } from 'three'
import { exposure } from '../src/exposure.js'
import { compile } from '../tools/gpu-shaders.mjs'
import { presentationSource, previousPresentation } from '../tools/presentation-shaders.mjs'

test('presentation transfers only the invariant eye factors to the vertex stage', () => {
  for (const spatial of [false, true]) {
    const source = presentationSource(spatial)
    const next = compile(source), previous = compile(previousPresentation(source))
    const binding = p => p.textures.find(t => t.name === 'exposureMap')
    assert.deepEqual([binding(previous).visibility, binding(previous).samplerVisibility], [2,2])
    assert.deepEqual([binding(next).visibility, binding(next).samplerVisibility], [1,1])
    assert.deepEqual(next.textures.filter(t => t.visibility === 2).map(t => t.name),
      ['source','smallHalo','wideHalo'])
    for (const stage of [next.vertex,next.fragment]) assert.match(stage, /@interpolate\(flat\)/)
    assert.match(next.vertex, /textureSampleLevel\(img_exposureMap/)
    assert.match(next.vertex, /exp2\(/)
    assert.match(next.vertex, /smoothstep\(/)
    assert(!next.fragment.includes('img_exposureMap') && !next.fragment.includes('exp2('))
    assert.equal((next.fragment.match(/textureSample[\w]*\(/g) ?? []).length,
      (previous.fragment.match(/textureSample[\w]*\(/g) ?? []).length - 1)
    assert.equal(next.attributes.length, previous.attributes.length)
    assert.deepEqual(next.uniforms, previous.uniforms)
  }
})

test('flat varyings preserve interpolation through the shader compiler and reject mismatched stages', () => {
  const vert = 'flat varying vec2 gain; void main(){gain=vec2(1.);gl_Position=vec4(position,1.);}'
  const frag = 'flat varying vec2 gain;void main(){gl_FragColor=vec4(gain,0.,1.);}'
  const p = compile({ vert, frag, defines: {} })
  assert(p.vertex.includes('@interpolate(flat)') && p.fragment.includes('@interpolate(flat)'))
  assert.throws(() => compile({ vert, frag: frag.replace('flat ', ''), defines: {} }), /Inconsistent interpolation/)
})

test('native, spatial and temporal presentation read the same freshly metered one-texel target', () => {
  for (const compact of [false,true]) for (const spatial of [false,true]) {
    const meter = exposure(compact, undefined, null, spatial)
    const camera = new Camera(), history = new Texture()
    const own = []
    const renderer = {
      ratio: .75,
      setRenderTarget(target) { this.target = target },
      render(scene) {
        const { material, geometry } = scene.children[0]
        if (this.target) {
          own.push(this.target)
          return
        }
        assert.equal(own.length,5,'No meter or halo pass was added')
        const u = material.uniforms
        assert.equal(u.exposureMap.value,own[0].texture)
        assert.deepEqual([own[0].width,own[0].height],[1,1])
        assert.equal(own[0].texture.minFilter,NearestFilter)
        assert.equal(own[0].texture.magFilter,NearestFilter)
        assert.equal(own[0].texture.generateMipmaps,false)
        assert.equal(u.sharpness.value,.58)
        assert.equal(u.temporal.value,!!this.reconstructed)
        assert.equal(u.source.value,this.reconstructed ?? meter.composite.texture)
        assert.equal(u.sharpen.value,this.reconstructed ? 0 : Math.min(.42,(1-this.ratio)*1.6))
        assert.equal(geometry.attributes.position.count,4)
        assert.equal(geometry.index.count,6)
        // Model shader evaluations, not actual memory transactions or GPU timings.
        assert(1079*1953 / geometry.index.count > 350000)
      },
    }
    try {
      meter.resize(810, 1464, 1080, 1952)
      meter.setSharpness(.58)
      // Both ratios are exactly .75.
      meter.render(renderer,1,camera)
      const first = own[0]
      own.length = 0
      renderer.reconstructed = history
      meter.render(renderer,1.03,camera,history)
      assert.notEqual(own[0],first)
      own.length = 0
      renderer.reconstructed = null
      renderer.ratio = 1
      meter.resize(1080,1952,1080,1952)
      meter.render(renderer,1.06,camera)
    } finally { history.dispose(); meter.dispose() }
  }
})
