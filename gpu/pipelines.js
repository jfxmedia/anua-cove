import * as T from 'three'
import { shaderKey } from './layout.js'

function bindings(device, p) {
  const entries = [
    { binding: 0, visibility: 3, buffer: { hasDynamicOffset: true, minBindingSize: p.slots * 16 } },
  ]
  for (const { name, type, binding, visibility, samplerVisibility } of p.textures) {
    const compare = type === 'sampler2DShadow'
    const raw = ['rotations', 'boneTexture', 'depth'].includes(name)
    const viewDimension = type === 'sampler3D' ? '3d' : type === 'sampler2DArray' ? '2d-array' : '2d'
    entries.push({
      binding,
      visibility,
      texture: { viewDimension, sampleType: compare ? 'depth' : raw ? 'unfilterable-float' : 'float' },
    })
    if (!samplerVisibility) continue
    entries.push({
      binding: binding + 1,
      visibility: samplerVisibility,
      sampler: {
        type: compare ? 'comparison' : raw ? 'non-filtering' : 'filtering',
      },
    })
  }
  return device.createBindGroupLayout({ entries })
}

function blending(material) {
  if (!material.transparent) return
  if (material.blending === T.CustomBlending) {
    const sum = { srcFactor: 'one', dstFactor: 'one' }
    return { color: sum, alpha: sum }
  }
  return {
    color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' },
    alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
  }
}

// Match the uniforms of this draw, including a restored settings profile.
// Above .28 the sky always takes its daytime return (threshold .27564).
function daylight(u) {
  return u.phoneEffects.value && u.reducedEffects.value &&
    u.showSurface.value && !u.showMesh.value && !u.particleEffects.value &&
    u.plankton.value === 0 && u.darkness.value === 0 &&
    u.solar.value.y > 0.28 && u.sun.value.y > 0
}

export function materialPipelines(device, library, geometry, parameters, images, seaProfile = null) {
  // All color, mirror and shadow passes share the same posed skeleton.
  // Do not upload its bone texture again for every garment and pass.
  const posed = new Set()
  const dynamicOffset = new Uint32Array(1)
  let activeGroup
  const shaders = new Map(),
    programs = new Map(),
    materials = new WeakMap()
  function shader(id) {
    if (!shaders.has(id)) shaders.set(id, device.createShaderModule({ code: library.modules[id] }))
    return shaders.get(id)
  }
  function prepare(mesh) {
    const m = mesh.material
    let variants = materials.get(m)
    if (!variants) materials.set(m, (variants = new Map()))
    const flags =
      (mesh.isInstancedMesh ? 1 : 0) |
      (mesh.instanceColor ? 2 : 0) |
      (mesh.isSkinnedMesh ? 4 : 0) |
      (mesh.isPoints ? 8 : 0)
    if (variants.has(flags)) return variants.get(flags)
    const id = shaderKey(mesh)
    const source = library.programs[id]
    if (!source) throw Error('Missing WebGPU material ' + id + ' ' + (mesh.name || m.name))
    // Fixed for the life of this material. Keep the choice out of the
    // per-draw cache checks and separate pipelines sharing the same WGSL.
    const adaptive = source.adaptiveVariant && !seaProfile && !!m.uniforms.adaptiveWater.value
    const key = adaptive ? id + '/adaptive' : id
    let p = programs.get(key)
    if (!p) {
      const layout = bindings(device, source)
      p = {
        ...source,
        id,
        adaptive,
        daylightVariant: source.daylightVariant && !seaProfile && !!device.createRenderPipelineAsync,
        layout,
        vertex: shader(source.vertex),
        fragment: shader(source.fragment),
        pipelineLayout: device.createPipelineLayout({ bindGroupLayouts: [layout] }),
        pipelines: new Map(),
        cache: new WeakMap(),
        inputs: [],
      }
      programs.set(key, p)
    }
    variants.set(flags, p)
    return p
  }

  function group(mesh, p) {
    const m = mesh.material
    // History and simulation targets alternate. Keep just the two most
    // recent combinations and still process texture uploads on every draw.
    let cache = p.cache.get(m)
    if (!cache) p.cache.set(m, (cache = {}))
    const { current, previous } = cache
    let match = !!current,
      reuse = !!previous
    for (let i = 0; i < p.textures.length; i++) {
      const { name, type } = p.textures[i]
      const t = name === 'boneTexture' ? mesh.skeleton.boneTexture : m.uniforms[name]?.value
      const record = images.texture(t, type)
      p.inputs[i] = record
      if (match && current.images[i] !== record) match = false
      if (reuse && previous.images[i] !== record) reuse = false
    }
    if (match) return current.group
    cache.previous = current
    if (reuse) cache.current = previous
    else {
      const entries = [{ binding: 0, resource: { buffer: parameters.buffer, size: p.slots * 16 } }]
      for (const [i, { binding, samplerVisibility }] of p.textures.entries()) {
        const { view, sampler } = p.inputs[i]
        entries.push({ binding, resource: view })
        if (samplerVisibility) entries.push({ binding: binding + 1, resource: sampler })
      }
      const group = device.createBindGroup({ label: p.id, layout: p.layout, entries })
      cache.current = { images: p.inputs.slice(), group }
    }
    return cache.current.group
  }
  // An eligible draw starts compilation once per compatible target layout.
  // Continue drawing the complete shader while pending or on failure. A late
  // completion only populates its own entry, never the current draw state.
  async function prepareDaylight(entry) {
    const descriptor = entry.descriptor
    entry.descriptor = null
    try {
      entry.daylight = await device.createRenderPipelineAsync({
        ...descriptor,
        fragment: { ...descriptor.fragment, constants: { ...descriptor.fragment.constants, 1: 1 } },
      })
    } catch {
      // This optional optimization is unavailable on this device.
    }
  }
  function selectSea(entry, uniforms) {
    if (!daylight(uniforms)) return entry.base
    if (entry.descriptor) prepareDaylight(entry)
    return entry.daylight ?? entry.base
  }
  function pipeline(mesh, p, out, shape) {
    const m = mesh.material
    const frontFace = mesh.matrixWorld.determinant() < 0 !== !!out.screen ? 'ccw' : 'cw'
    const mirror = p.mirrorVariant && !!m.uniforms.reflected.value
    // The target records are stable until resize/disposal. Most meshes
    // revisit the same main, mirror and shadow pipeline on every frame.
    // Keep dynamic switches and the actual transform winding in the
    // comparison; build the pipeline's string key only on a cache miss.
    const state = shape.targets.get(out)
    const depth = !out.depth ? null : out.stencil ? 'depth24plus-stencil8' : 'depth24plus'
    const colorMask = m.colorWrite ? (out.alphaSkip === mesh ? 7 : 15) : 0
    if (
      state &&
      state.mirror === mirror &&
      state.formats === out.formats &&
      state.sampleCount === out.sampleCount &&
      state.depth === depth &&
      state.frontFace === frontFace &&
      state.side === m.side &&
      state.transparent === m.transparent &&
      state.blending === m.blending &&
      state.depthTest === m.depthTest &&
      state.depthWrite === m.depthWrite &&
      state.colorMask === colorMask &&
      state.alphaToCoverage === m.alphaToCoverage
    ) return state.pipeline
    const key = [
      mirror,
      out.formats,
      out.sampleCount,
      depth,
      frontFace,
      shape.key,
      m.side,
      m.transparent,
      m.blending,
      m.depthTest,
      m.depthWrite,
      colorMask,
      m.alphaToCoverage,
    ].join('/')
    if (!p.pipelines.has(key)) {
      const blend = blending(m)
      const constants = p.mirrorVariant ? { 0: Number(mirror) } : undefined
      const descriptor = {
        label: p.id,
        layout: p.pipelineLayout,
        vertex: { module: p.vertex, buffers: shape.layouts },
        fragment: {
          module: p.fragment,
          constants: p.adaptiveVariant ? { ...constants, 2: Number(p.adaptive) } : constants,
          targets: out.formats.map((format) => ({ format, blend, writeMask: colorMask })),
        },
        primitive: {
          topology: mesh.isPoints ? 'triangle-strip' : 'triangle-list',
          frontFace,
          // A point sprite has no back face. Its screen-space quad is
          // independent of mesh winding, including on flipped targets.
          cullMode:
            mesh.isPoints || m.side === T.DoubleSide ? 'none' : m.side === T.BackSide ? 'front' : 'back',
        },
        depthStencil: out.depth
          ? {
              format: depth,
              ...(out.stencil && {
                stencilFront: { passOp: 'replace' },
                stencilBack: { passOp: 'replace' },
              }),
              depthCompare: m.depthTest ? 'less-equal' : 'always',
              depthWriteEnabled: m.depthTest && m.depthWrite,
            }
          : undefined,
        multisample: {
          count: out.sampleCount,
          alphaToCoverageEnabled: out.sampleCount > 1 && m.alphaToCoverage,
        },
      }
      const base = device.createRenderPipeline(descriptor)
      p.pipelines.set(key, p.daylightVariant ? { base, descriptor } : base)
    }
    const next = p.pipelines.get(key)
    shape.targets.set(out, {
      mirror, formats: out.formats, sampleCount: out.sampleCount, depth, frontFace,
      side: m.side, transparent: m.transparent, blending: m.blending,
      depthTest: m.depthTest, depthWrite: m.depthWrite, colorMask,
      alphaToCoverage: m.alphaToCoverage, pipeline: next,
    })
    return next
  }
  function draw(pass, mesh, out, builtins, stats, activePipeline) {
    if (mesh.isSkinnedMesh && !posed.has(mesh.skeleton)) {
      posed.add(mesh.skeleton)
      if (!mesh.skeleton.boneTexture) mesh.skeleton.computeBoneTexture()
      mesh.skeleton.update()
    }
    const p = prepare(mesh)
    let shape = p.cache.get(mesh)
    if (!shape || shape.geometry !== mesh.geometry) {
      shape = { ...geometry.layout(mesh, p), geometry: mesh.geometry, targets: new WeakMap() }
      p.cache.set(mesh, shape)
    }
    const cached = pipeline(mesh, p, out, shape)
    const next = p.daylightVariant ? selectSea(cached, mesh.material.uniforms) : cached
    if (next !== activePipeline) pass.setPipeline(next)
    const offset = parameters.write(p, mesh, builtins)
    // Resolve textures on every draw, including uploads. The first draw
    // of each pass has no active pipeline and must always set its group.
    const bindings = group(mesh, p)
    if (next !== activePipeline || bindings !== activeGroup || dynamicOffset[0] !== offset) {
      activeGroup = bindings
      dynamicOffset[0] = offset
      pass.setBindGroup(0, bindings, dynamicOffset, 0, 1)
    }
    geometry.draw(pass, mesh, shape.attrs, stats)
    return next
  }
  return {
    draw,
    beginFrame: () => posed.clear(),
    async compileAsync(scene) {
      scene.traverse((o) => {
        if (o.material?.isShaderMaterial) prepare(o)
      })
      await Promise.all(
        [...shaders.values()].map(async (module) => {
          const result = await module.getCompilationInfo()
          for (const message of result.messages)
            if (message.type === 'error') throw Error(message.message)
        }),
      )
    },
  }
}
