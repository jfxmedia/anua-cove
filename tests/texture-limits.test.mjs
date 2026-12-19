import test from 'node:test'
import assert from 'node:assert/strict'
import { compile } from '../tools/gpu-shaders.mjs'
import { requestIslandDevice, textureRequirements } from '../gpu/texture-limits.js'
import { seaMapsGLSL } from '../src/material-arrays.js'

function limits(textures, samplers) {
  return { maxSampledTexturesPerShaderStage: textures, maxSamplersPerShaderStage: samplers }
}

test('texture peaks are per pipeline and per stage, with independent sampler counts', () => {
  const bindings = (count, visibility, samplerVisibility = visibility) =>
    Array.from({ length: count }, () => ({ visibility, samplerVisibility }))
  const programs = [
    { textures: [...bindings(15, 2), ...bindings(4, 2, 0), ...bindings(1, 3), ...bindings(8, 1)] },
    { textures: bindings(17, 1) },
  ]
  assert.deepEqual(textureRequirements(programs), limits(20, 17))
})

test('bubble relief, foam and ripples share one filter across both texture layouts', () => {
  function shader(defines) {
    return compile({
      defines,
      vert: 'void main(){gl_Position=vec4(position,1.);}',
      frag:
        seaMapsGLSL +
        'void main(){gl_FragColor=foamAt(vec2(.4))+chopAt(vec2(.6),1.)+bubbleAt(vec2(.8),2.);}',
    })
  }
  const packed = shader({})
  assert.deepEqual(textureRequirements([packed]), limits(1, 1))
  assert.match(packed.fragment, /texture_2d_array/)
  const split = shader({ SEPARATE_SEA: 1 })
  assert.deepEqual(textureRequirements([split]), limits(2, 1))
  assert.match(split.fragment, /img_chopMap: texture_2d_array/)
  assert.match(split.fragment, /textureSampleLevel\(img_chopMap, smp_foamMap/)
  assert.doesNotMatch(split.fragment, /smp_chopMap|img_seaMaps/)
})

function fakeGPU(available, { fail = false, grant } = {}) {
  const requests = []
  let adapters = 0
  return {
    requests,
    async requestAdapter(preference) {
      const id = ++adapters
      return {
        limits: available,
        features: new Set(['timestamp-query']),
        async requestDevice({ requiredLimits, requiredFeatures }) {
          requests.push({ id, preference, requiredLimits, requiredFeatures })
          if (fail && requiredLimits) throw Error('unsupported limits')
          return { limits: grant ?? requiredLimits ?? limits(16, 16) }
        },
      }
    },
  }
}

test('use the compiled demand, without imposing a 16 or 17 texture ceiling', async () => {
  const gpu = fakeGPU(limits(48, 16))
  const result = await requestIslandDevice(gpu, {}, limits(22, 15))
  assert.equal(result.separateSea, true)
  assert.deepEqual(gpu.requests[0].requiredLimits, limits(22, 15))
  assert.deepEqual(gpu.requests[0].requiredFeatures, ['timestamp-query'])
})

test('check both adapter and granted device limits before selecting the expanded layout', async () => {
  for (const [available, demand] of [
    [limits(16, 16), limits(17, 16)],
    [limits(48, 16), limits(17, 17)],
  ]) {
    const gpu = fakeGPU(available)
    const result = await requestIslandDevice(gpu, {}, demand)
    assert.equal(result.separateSea, false)
    assert.equal(gpu.requests.length, 1)
    assert.equal(gpu.requests[0].requiredLimits, undefined)
  }
  const reduced = fakeGPU(limits(48, 16), { grant: limits(16, 16) })
  assert.equal((await requestIslandDevice(reduced, {}, limits(17, 16))).separateSea, false)
})

test('retry a rejected request on a fresh adapter with the PC preference', async () => {
  const gpu = fakeGPU(limits(48, 16), { fail: true })
  const pc = { powerPreference: 'high-performance' }
  const result = await requestIslandDevice(gpu, pc, limits(17, 16))
  assert.equal(result.separateSea, false)
  assert.deepEqual(gpu.requests.map((r) => r.id), [1, 2])
  assert.deepEqual(gpu.requests[1].preference, pc)
  assert.equal(gpu.requests[1].requiredLimits, undefined)
  await assert.rejects(requestIslandDevice(undefined, {}, limits(17, 16)), /adapter is unavailable/)
})
