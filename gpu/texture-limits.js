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

export async function requestIslandDevice(gpu, preference, required) {
  async function getAdapter() {
    const adapter = await gpu?.requestAdapter(preference)
    if (!adapter) throw Error('A WebGPU adapter is unavailable on this browser or device.')
    return adapter
  }
  function request(adapter, requiredLimits, compressed = true) {
    const requiredFeatures = adapter.features.has('timestamp-query') ? ['timestamp-query'] : []
    if (compressed) {
      for (const feature of ['texture-compression-bc', 'texture-compression-etc2']) {
        if (!adapter.features.has(feature)) continue
        requiredFeatures.push(feature)
        break
      }
    }
    return adapter.requestDevice({ requiredFeatures, requiredLimits })
  }
  let adapter = await getAdapter()
  if (
    fitsTextures(adapter.limits, required) ||
    adapter.features.has('texture-compression-bc') ||
    adapter.features.has('texture-compression-etc2')
  ) {
    try {
      // Request only the resources used by the compiled materials.
      const device = await request(
        adapter,
        fitsTextures(adapter.limits, required) ? required : undefined,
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
