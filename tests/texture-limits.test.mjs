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

function fakeGPU(available, { fail = false, grant, rejectMax = false } = {}) {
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
          if (rejectMax && requiredLimits?.maxComputeWorkgroupStorageSize) throw Error('declined')
          if (fail && requiredLimits) throw Error('unsupported limits')
          return { limits: grant ?? requiredLimits ?? limits(16, 16) }
        },
      }
    },
  }
}

test('the default adapter also enables its full texture capacity and checks the compiled demand', async () => {
  const gpu = fakeGPU(limits(48, 16))
  const result = await requestIslandDevice(gpu, {}, limits(22, 15))
  assert.equal(result.separateSea, true)
  assert.deepEqual(gpu.requests[0].requiredLimits, limits(48, 16))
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
    assert.deepEqual(gpu.requests[0].requiredLimits, available)
  }
  const reduced = fakeGPU(limits(48, 16), { grant: limits(16, 16) })
  assert.equal((await requestIslandDevice(reduced, {}, limits(17, 16))).separateSea, false)
})

const pc = { powerPreference: 'high-performance' }
const availablePC = {
  ...limits(48, 32),
  maxComputeWorkgroupStorageSize: 32768,
  maxComputeInvocationsPerWorkgroup: 1024,
  maxStorageBufferBindingSize: 536870912,
  maxBufferSize: 1073741824,
}

test('PC requests the adapter ceilings for compute, buffers and textures, including inherited limits', async () => {
  const adapterLimits = Object.create({ ...availablePC, minUniformBufferOffsetAlignment: 256 })
  const gpu = fakeGPU(adapterLimits)
  const result = await requestIslandDevice(gpu, pc, limits(17, 16))
  assert.deepEqual(gpu.requests[0].requiredLimits, availablePC)
  assert(result.expanded && result.separateSea)
  const portable = { ...limits(16, 16), maxComputeWorkgroupStorageSize: 16384 }
  const small = fakeGPU(portable)
  const basic = await requestIslandDevice(small, pc, limits(17, 16))
  assert.deepEqual(small.requests[0].requiredLimits, portable)
  assert.equal(basic.separateSea, false)
})

test('a rejected PC maximum preserves the material layout when a smaller request works', async () => {
  const gpu = fakeGPU(availablePC, { rejectMax: true })
  const result = await requestIslandDevice(gpu, pc, limits(17, 16))
  assert(result.separateSea && !result.expanded)
  assert.deepEqual(gpu.requests.map((r) => r.requiredLimits), [availablePC, limits(17, 16)])
  assert.deepEqual(gpu.requests.map((r) => r.id), [1, 2])
})

test('retry rejected requests on fresh adapters with the PC preference', async () => {
  const gpu = fakeGPU(limits(48, 16), { fail: true })
  const result = await requestIslandDevice(gpu, pc, limits(17, 16))
  assert.equal(result.separateSea, false)
  assert.deepEqual(gpu.requests.map((r) => r.id), [1, 2, 3])
  assert(gpu.requests.every((r) => r.preference === pc))
  assert.equal(gpu.requests[2].requiredLimits, undefined)
  await assert.rejects(requestIslandDevice(undefined, {}, limits(17, 16)), /adapter is unavailable/)
})

test('handheld ASTC is optional and leaves legacy and PC compression choices available', async () => {
  const features = new Set(['timestamp-query','texture-compression-astc','texture-compression-etc2','texture-compression-bc'])
  for (const [preferAstc, expected] of [
    [true, ['timestamp-query','texture-compression-astc','texture-compression-bc']],
    [false, ['timestamp-query','texture-compression-bc']],
  ]) {
    const requests = []
    const gpu = {async requestAdapter() {
      return {limits: availablePC, features, async requestDevice(d) {requests.push(d);return {limits:availablePC}}}
    }}
    await requestIslandDevice(gpu, {}, limits(17,16), preferAstc)
    assert.deepEqual(requests[0].requiredFeatures, expected)
  }
  const requests = []
  const gpu = {async requestAdapter() {
    return {limits: availablePC, features, async requestDevice(d) {
      requests.push(d)
      if (d.requiredFeatures.includes('texture-compression-astc')) throw Error('ASTC denied')
      return {limits:availablePC}
    }}
  }}
  await requestIslandDevice(gpu, {}, limits(17,16), true)
  assert.deepEqual(requests.map(r=>r.requiredFeatures), [
    ['timestamp-query','texture-compression-astc','texture-compression-bc'],
    ['timestamp-query','texture-compression-bc'],
  ])
})
