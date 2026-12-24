import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three'
import { textureStore } from '../gpu/textures.js'
import { islandSamples } from '../src/renderer.js'
import { makeSurface } from '../src/surfaces.js'

function fakeDevice() {
  const allocated = []
  const device = {
    createShaderModule: () => ({}),
    createComputePipeline: () => ({ getBindGroupLayout: () => ({}) }),
    createBindGroup: () => ({}),
    createSampler: (desc) => desc,
    createTexture(desc) {
      const texture = {
        dimension: '2d', mipLevelCount: 1, sampleCount: 1,
        ...desc, width: desc.size[0], height: desc.size[1],
        createView: (options) => ({ texture, options }),
        destroy: () => { texture.destroyed = true },
      }
      allocated.push(texture)
      return texture
    },
  }
  return { device, allocated }
}

test('only explicit handheld diagnostics disable otherwise supported 4x MSAA', () => {
  assert.equal(islandSamples(true, true, 4), 0)
  assert.equal(islandSamples(true, false, 4), 4)
  assert.equal(islandSamples(false, true, 4), 4)
  assert.equal(islandSamples(false, false, 4), 4)
  assert.equal(islandSamples(false, false, 1), 0)
})

test('one-sample coast depth is exposed directly, preserving four-sample resolve and shadow comparison', () => {
  globalThis.GPUTextureUsage = { RENDER_ATTACHMENT: 1, TEXTURE_BINDING: 2, STORAGE_BINDING: 4 }
  const { device, allocated } = fakeDevice()
  const store = textureStore(device, () => undefined)
  const target = (samples, shadow = false) => {
    const rt = new T.WebGLRenderTarget(809, 1465)
    rt.samples = samples
    rt.depthTexture = new T.DepthTexture(809, 1465, T.UnsignedIntType)
    if (shadow) {
      rt.depthOnly = true
      rt.depthTexture.compareFunction = T.LessEqualCompare
      rt.depthTexture.magFilter = T.LinearFilter
    }
    return rt
  }
  const rt = target(0)
  const single = store.target(rt)
  const depth = store.texture(rt.depthTexture)
  assert.equal(single.sampleCount, 1)
  assert.equal(single.finish.length, 0)
  assert.equal(single.colors[0].resolveTarget, undefined)
  assert.equal(depth.image, single.depth.view.texture)
  assert.equal(depth.image.format, 'depth24plus')
  assert.equal(depth.sampler.minFilter, 'nearest')
  assert.equal(depth.sampler.magFilter, 'nearest')
  assert.equal(depth.sampler.compare, undefined)
  assert.equal(allocated.length, 2)
  rt.dispose()
  assert.ok(allocated.every(t => t.destroyed))

  const ms = target(4)
  const multi = store.target(ms)
  assert.equal(multi.sampleCount, 4)
  assert.equal(multi.finish.length, 1)
  assert.ok(multi.colors[0].resolveTarget)
  assert.equal(multi.depth.view.texture.sampleCount, 4)
  assert.equal(store.texture(ms.depthTexture).image.format, 'r32float')

  const shadow = target(0, true)
  const sun = store.target(shadow)
  const sunDepth = store.texture(shadow.depthTexture)
  assert.equal(sunDepth.image, sun.depth.view.texture)
  assert.equal(sunDepth.sampler.compare, 'less-equal')
  assert.equal(sunDepth.sampler.magFilter, 'linear')
  assert.equal(sun.finish.length, 0)
})

test('no-AA foliage keeps the full-profile shaders but disables alpha-to-coverage', () => {
  const create = (multisample, profile) =>
    makeSurface({ multisample: { value: multisample }, ...(profile !== undefined && { mobileMaterial: { value: profile } }) }, {}, 'frond', ['FOLIAGE'])
  const full4 = create(true, false), full1 = create(false, false)
  assert.deepEqual(full1.defines, full4.defines)
  assert.equal(full1.fragmentShader, full4.fragmentShader)
  assert.equal(full1.vertexShader, full4.vertexShader)
  assert.equal(full1.defines.MOBILE, undefined)
  assert.equal(full1.alphaToCoverage, false)
  assert.equal(full4.alphaToCoverage, true)
  assert.equal(full1.sunPass.alphaToCoverage, false)
  assert.equal(create(false, undefined).defines.MOBILE, 1)
})
