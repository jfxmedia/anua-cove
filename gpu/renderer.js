// Native WebGPU renderer for Anua's scene graph and custom materials.
// All passes, including the mirrored camera, use the same queue.
import * as T from 'three'
import { receiverProbe } from './receivers.js'
import { motionInputs } from './motion-inputs.js'
import { reconstruction } from './reconstruction.js'
import { timestamps } from './timing.js'
import { textureStore } from './textures.js'
import { windField } from './compute.js'
import { createSpringFluid } from './spring-fluid.js'
import { breakerKernel, historySlots, portablePatchLimit } from './breaker-kernel.js'
import { geometryBuffers, parameters } from './buffers.js'
import { materialPipelines } from './pipelines.js'
import { requestIslandDevice } from './texture-limits.js'

function order(a, b) {
  return (
    Number(a.material.transparent) - Number(b.material.transparent) ||
    a.renderOrder - b.renderOrder ||
    a.material.id - b.material.id ||
    a.id - b.id
  )
}

// Leave distant canopy cards until after the dense foreground. Only
// samples actually covered by nearer surfaces can hide a card, including
// at moving alpha-to-coverage edges. Keep a fixed order through turns.
function foliageGroup(mesh) {
  const flags = mesh.material.defines
  return flags?.CANOPY ? 2 : flags?.SOFT ? 1 : 0
}

export function foliageOrder(a, b) {
  if (a.material.transparent || b.material.transparent || a.renderOrder !== b.renderOrder)
    return order(a, b)
  return foliageGroup(a) - foliageGroup(b) || order(a, b)
}

export async function prepareGpuRenderer(canvas, onError, highPerformance = false, seaProfile = null, preferAstc = false) {
  const gpu = await requestIslandDevice(
    navigator.gpu,
    highPerformance ? { powerPreference: 'high-performance' } : {},
    ANUA_SEA_LIMITS,
    preferAstc,
  )
  const start = () => makeGpuRenderer(canvas, onError, gpu, seaProfile)
  start.features = gpu.device.features
  return start
}

async function makeGpuRenderer(canvas, onError, { device, adapter, separateSea, expanded }, seaProfile) {
  const timer = timestamps(device)
  let failure
  const lost = (message) => {
    if (failure) return
    failure = new Error(message)
    onError(failure)
  }
  device.lost.then(({ message }) => lost('WebGPU device lost. ' + message))
  device.onuncapturederror = (event) => lost(event.error.message)
  const context = canvas.getContext('webgpu')
  const format = navigator.gpu.getPreferredCanvasFormat()
  context.configure({ device, format, alphaMode: 'opaque' })
  const response = await fetch(globalThis.anuaFiles?.island ?? ANUA_SHADERS)
  if (!response.ok) throw Error('Could not load the island shaders')
  const library = await response.json()
  // Ordinary play and the full control diagnostic never download ablations.
  // A failed experimental asset must not produce mislabeled reference timings.
  if (seaProfile && seaProfile !== 'full') {
    try {
      const response = await fetch(ANUA_SEA_DIAGNOSTICS)
      if (!response.ok) throw Error('Unavailable')
      const diagnostics = await response.json()
      if (diagnostics.baseHash !== ANUA_SHADER_HASH || diagnostics.baseModules !== library.modules.length)
        throw Error('Mismatched shader library')
      Object.assign(library.programs, diagnostics.programs)
      library.modules.push(...diagnostics.modules)
    } catch {
      throw Error('Could not load sea diagnostic shaders. Remove seaProfile from the URL to play normally.')
    }
  }
  const images = textureStore(device, timer.writes),
    geometry = geometryBuffers(device, new URLSearchParams(globalThis.location?.search).get('gpuFoliage') === '1'),
    uniforms = parameters(device)
  const materials = materialPipelines(device, library, geometry, uniforms, images, seaProfile)
  const clear = new T.Color(0),
    vp = new T.Matrix4(),
    frustum = new T.Frustum()
  const builtins = { cameraPosition: new T.Vector3() }
  const stats = { calls: 0, triangles: 0, gpuFoliageDraws: 0, gpuRockDraws: 0 }
  let target = null,
    alpha = 1,
    pending = null
  function submit(commands) {
    geometry.upload()
    uniforms.upload()
    device.queue.submit([commands.finish()])
    geometry.submitted()
  }
  // Queue writes take effect before the next submission. Finish earlier
  // readers before changing an input shared by successive passes.
  function split() {
    submit(pending)
    pending = device.createCommandEncoder()
  }
  function batch(draw) {
    if (pending) throw Error('Nested WebGPU batch')
    pending = device.createCommandEncoder()
    try {
      draw(split)
      submit(pending)
    } finally {
      pending = null
    }
  }
  // Passes are synchronous, including inside a batch. Reuse one list.
  const draws = []
  let layers
  function collect(o) {
    if (!(o.isMesh || o.isPoints) || !o.layers.test(layers) || !o.material.visible) return
    if (o.frustumCulled && !frustum.intersectsObject(o)) return
    draws.push(o)
  }
  function render(scene, camera, detail) {
    if (failure) throw failure
    if (scene.matrixWorldAutoUpdate) scene.updateMatrixWorld()
    if (!camera.parent && camera.matrixWorldAutoUpdate) camera.updateMatrixWorld()
    frustum.setFromProjectionMatrix(
      vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    )
    builtins.cameraPosition.setFromMatrixPosition(camera.matrixWorld)
    builtins.projectionMatrix = camera.projectionMatrix
    builtins.viewMatrix = camera.matrixWorldInverse
    draws.length = 0
    layers = camera.layers
    scene.traverseVisible(collect)
    draws.sort(target?.orderFoliage ? foliageOrder : order)
    const out = target
      ? images.target(target)
      : {
          screen: true,
          formats: [format],
          sampleCount: 1,
          width: canvas.width,
          height: canvas.height,
          colors: [
            { view: context.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store' },
          ],
          finish: [],
        }
    builtins.width = out.width
    builtins.height = out.height
    builtins.direction = out.screen ? -1 : 1
    for (const color of out.colors) color.clearValue = [clear.r, clear.g, clear.b, out.alphaSkip ? 0 : alpha]
    const commands = pending ?? device.createCommandEncoder()
    geometry.compact(commands, draws, timer.writes, target?.springClusters, camera, frustum, out.height)
    const pass = commands.beginRenderPass({
      timestampWrites: timer.writes(detail),
      colorAttachments: out.colors,
      depthStencilAttachment: out.depth,
    })
    uniforms.beginPass()
    let pipeline
    let previousTag = -1
    for (const mesh of draws) {
      if (out.motionTags) {
        const tag = out.motionTags(mesh)
        if (tag !== previousTag) pass.setStencilReference(tag)
        previousTag = tag
      }
      pipeline = materials.draw(pass, mesh, out, builtins, stats, pipeline)
    }
    pass.end()
    for (const finalize of out.finish) finalize(commands)
    if (!pending) submit(commands)
  }
  const renderer = {
    isAnuaGPU: true,
    motionInputs: (base, composite, hull, stone) =>
      motionInputs(device, images, () => pending, base, composite, hull, stone),
    reconstruction: (base, composite, hull, stone) =>
      reconstruction(device, images, () => pending, base, composite, hull, stone, timer.writes),
    receiverProbe: () => receiverProbe(device, images),
    instanceBatches: geometry.batches,
    springClusters: geometry.springClusters,
    domElement: canvas,
    capabilities: {
      maxSamples: 4,
      maxTextureSize: device.limits.maxTextureDimension2D,
      maxWorkgroupBytes: adapter.limits.maxComputeWorkgroupStorageSize,
      enabledWorkgroupBytes: device.limits.maxComputeWorkgroupStorageSize,
      maxBreakers: expanded ? historySlots : portablePatchLimit,
      separateSea,
      maxTextures: adapter.limits.maxSampledTexturesPerShaderStage,
      maxSamplers: adapter.limits.maxSamplersPerShaderStage,
      enabledTextures: device.limits.maxSampledTexturesPerShaderStage,
      enabledSamplers: device.limits.maxSamplersPerShaderStage,
    },
    info: {
      render: stats,
      reset() {
        materials.beginFrame()
        stats.calls = stats.triangles = stats.gpuFoliageDraws = stats.gpuRockDraws = 0
      },
    },
    setSize(width, height) {
      canvas.width = width
      canvas.height = height
    },
    getRenderTarget: () => target,
    setRenderTarget(t) {
      target = t
    },
    setClearColor(value, a) {
      clear.set(value)
      alpha = a
    },
    getClearColor: (c) => c.copy(clear),
    getClearAlpha: () => alpha,
    initRenderTarget: images.target,
    initTexture: images.texture,
    async preparePlantTexture(texture) {
      // Optional close detail can fail without taking down the base scene.
      device.pushErrorScope('out-of-memory')
      device.pushErrorScope('validation')
      let allocation, validation
      try {
        images.texture(texture)
      } finally {
        // An unsuccessful allocation may also invalidate its mip views.
        // Pop both scopes before the main frame can start recording.
        validation = device.popErrorScope()
        allocation = device.popErrorScope()
      }
      const [oom, invalid] = await Promise.all([allocation, validation])
      if (oom || invalid) throw oom ?? invalid
    },
    copyTextureToTexture: images.copyTextureToTexture,
    wind: (size, spectrum) => windField(device, images.register, size, spectrum, timer.writes, () => pending),
    springFluid: () => createSpringFluid(device),
    breakers: (attributes, index) =>
      breakerKernel(device, geometry.storageGeometry, attributes, index, timer.writes, () => pending),
    timing: timer.begin,
    compileAsync: materials.compileAsync,
    batch,
    render,
    async settle() {
      await device.queue.onSubmittedWorkDone()
      if (failure) throw failure
    },
  }
  const { vendor, architecture, description } = adapter.info
  return {
    renderer,
    driver: [vendor, architecture, description].filter(Boolean).join(' · ') || 'WebGPU',
  }
}
