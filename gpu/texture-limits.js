// The budget is per stage of a single pipeline. A view used in both
// stages counts once in each. Texture reads can share a sampler.
export function textureRequirements(programs) {
  let views = 0,
    samplers = 0
  for (const { textures } of programs) {
    for (const stage of [1, 2]) {
      views = Math.max(views, textures.filter((t) => t.visibility & stage).length)
      samplers = Math.max(samplers, textures.filter((t) => t.samplerVisibility & stage).length)
    }
  }
  return { maxSampledTexturesPerShaderStage: views, maxSamplersPerShaderStage: samplers }
}

export function fitsTextures(limits, required) {
  return (
    limits.maxSampledTexturesPerShaderStage >= required.maxSampledTexturesPerShaderStage &&
    limits.maxSamplersPerShaderStage >= required.maxSamplersPerShaderStage
  )
}

// Request each adapter's ceilings for the island's compute, geometry
// and texture resources. Raising a limit does not allocate a buffer.
// Pick keys explicitly: GPUSupportedLimits has inherited and optional fields.
const islandLimits = [
  'maxComputeWorkgroupStorageSize',
  'maxComputeInvocationsPerWorkgroup',
  'maxComputeWorkgroupSizeX',
  'maxComputeWorkgroupSizeY',
  'maxComputeWorkgroupSizeZ',
  'maxComputeWorkgroupsPerDimension',
  'maxBufferSize',
  'maxStorageBufferBindingSize',
  'maxUniformBufferBindingSize',
  'maxStorageBuffersPerShaderStage',
  'maxUniformBuffersPerShaderStage',
  'maxStorageTexturesPerShaderStage',
  'maxSampledTexturesPerShaderStage',
  'maxSamplersPerShaderStage',
  'maxTextureDimension2D',
  'maxTextureDimension3D',
  'maxTextureArrayLayers',
]

export async function requestIslandDevice(gpu, preference, required, preferAstc = false) {
  async function getAdapter() {
    const adapter = await gpu?.requestAdapter(preference)
    if (!adapter) throw Error('A WebGPU adapter is unavailable on this browser or device.')
    return adapter
  }
  function request(adapter, requiredLimits, compressed = true, astc = preferAstc) {
    const requiredFeatures = adapter.features.has('timestamp-query') ? ['timestamp-query'] : []
    if (compressed) {
      if (astc && adapter.features.has('texture-compression-astc'))
        requiredFeatures.push('texture-compression-astc')
      for (const feature of ['texture-compression-bc', 'texture-compression-etc2']) {
        if (!adapter.features.has(feature)) continue
        requiredFeatures.push(feature)
        break
      }
    }
    return adapter.requestDevice({ requiredFeatures, requiredLimits })
  }
  let adapter = await getAdapter()
  const limits = {}
  for (const key of islandLimits) {
    const value = adapter.limits[key]
    if (Number.isSafeInteger(value) && value > 0) limits[key] = value
  }
  try {
    const device = await request(adapter, limits)
    return { adapter, device, separateSea: fitsTextures(device.limits, required), expanded: true }
  } catch {
    // Retry the usual island request before giving up compression or
    // the separate sea layout. Each adapter allows one device request.
    adapter = await getAdapter()
  }
  if (
    fitsTextures(adapter.limits, required) ||
    (preferAstc && adapter.features.has('texture-compression-astc')) ||
    adapter.features.has('texture-compression-bc') ||
    adapter.features.has('texture-compression-etc2')
  ) {
    try {
      // Request only the resources used by the compiled materials.
      const device = await request(
        adapter,
        fitsTextures(adapter.limits, required) ? required : undefined,
        true, false,
      )
      return { adapter, device, separateSea: fitsTextures(device.limits, required) }
    } catch {
      // An adapter is single-use. Reacquire it before retrying with
      // default limits, keeping the PC's high-performance preference.
      adapter = await getAdapter()
    }
  }
  return { adapter, device: await request(adapter, undefined, false), separateSea: false }
}
