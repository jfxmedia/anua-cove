import { islandFar } from './view-distance.js'
// Prepare the same GPU resources used by gameplay, including cullable cells.
// Nothing here advances the player, the waves, or the temporal light history.
import * as T from 'three'

const nextPaint = () => new Promise((done) => requestAnimationFrame(done))

// Warm up one primitive per batch, including shared geometry.
export function drawSamples(renderer, scene, camera, target) {
  const states = [],
    batches = [],
    ranges = new Map()
  try {
    scene.traverse((obj) => {
      if (!obj.layers.test(camera.layers)) return
      const g = obj.geometry
      if (!g) return
      states.push([obj, obj.visible, obj.frustumCulled, obj.count])
      obj.visible = true
      obj.frustumCulled = false
      if (obj.isInstancedMesh) obj.count = 1
      // Multi-draw uses explicit spans instead of the geometry draw range.
      if (obj.isBatchedMesh) {
        batches.push([obj, obj._multiDrawCount, obj._multiDrawStarts[0], obj._multiDrawCounts[0]])
        obj._multiDrawCount = 1
        obj._multiDrawStarts[0] = 0
        obj._multiDrawCounts[0] = 3
      }
      if (!ranges.has(g)) {
        ranges.set(g, [g.drawRange.start, g.drawRange.count, g.instanceCount])
        g.setDrawRange(0, obj.isPoints ? 1 : 3)
        if (g.isInstancedBufferGeometry) g.instanceCount = 1
      }
    })
    renderer.setRenderTarget(target)
    renderer.render(scene, camera)
  } finally {
    for (const [obj, n, start, count] of batches) {
      obj._multiDrawCount = n
      obj._multiDrawStarts[0] = start
      obj._multiDrawCounts[0] = count
    }
    for (const [g, [start, count, n]] of ranges) {
      g.setDrawRange(start, count)
      if (g.isInstancedBufferGeometry) g.instanceCount = n
    }
    for (const [obj, visible, culled, n] of states) {
      obj.visible = visible
      obj.frustumCulled = culled
      if (obj.isInstancedMesh) obj.count = n
    }
  }
}

function surfaceTextures(world) {
  const maps = new Set()
  world.traverse(({ material: m }) => {
    if (!m?.sunPass || m.defines.GROUND) return
    for (const key of [
      'albedo',
      'normalTex',
      'armTex',
      'drainageMap',
      'earth',
      'earthN',
      'strata',
      'strataN',
    ]) {
      const t = m.uniforms[key]?.value
      if (t?.isTexture) maps.add(t)
    }
  })
  return [...maps]
}

export async function prepareCove(
  renderer,
  { world, sea, imprints, shadows, visibility, samples, reconstruct, reflected },
  progress,
) {
  const original = renderer.getRenderTarget()
  const target = new T.WebGLRenderTarget(4, 4)
  const main = new T.WebGLRenderTarget(4, 4, { samples })
  if (reconstruct) {
    // Returning players need the stencil variant warmed before their first turn.
    main.depthTexture = new T.DepthTexture(4, 4, T.UnsignedIntType)
    main.motionTags = () => 0
  }
  const depth = new T.WebGLRenderTarget(4, 4, { format: T.RedFormat })
  const camera = new T.PerspectiveCamera(65, 1, 0.035, islandFar)
  camera.position.set(0, 1.6, 0)
  camera.rotation.y = Math.PI
  try {
    // Prepare the same linear offscreen targets used by the island.
    shadows.initTargets(renderer)
    renderer.setRenderTarget(target)
    const ready = Promise.all([
      renderer.compileAsync(world, camera),
      renderer.compileAsync(sea, camera),
      renderer.compileAsync(imprints, camera),
      shadows.withCasters(() => renderer.compileAsync(world, camera)),
    ])
    const textures = surfaceTextures(world)
    let slice = performance.now()
    for (let i = 0; i < textures.length; i++) {
      renderer.initTexture(textures[i])
      if (performance.now() - slice > 12) {
        progress('Preparing textures', 70 + Math.round((13 * (i + 1)) / textures.length))
        await nextPaint()
        slice = performance.now()
      }
    }
    progress('Preparing shaders', 84)
    await ready
    progress('Preparing shadows', 87)
    await nextPaint()
    shadows.withCasters(() => {
      for (const layer of [1, 3]) {
        visibility.prepareAll(layer)
        camera.layers.set(layer)
        drawSamples(renderer, world, camera, depth)
      }
    })
    progress('Preparing reflections', 90)
    await nextPaint()
    visibility.prepareAll(2)
    camera.layers.set(2)
    // WebGPU specializes the reflected flag when creating a pipeline.
    // Warm the actual mirror variant at one sample, then the eye at MSAA.
    const previous = reflected.value
    try {
      reflected.value = true
      drawSamples(renderer, world, camera, target)
    } finally {
      reflected.value = previous
    }
    progress('Preparing the jungle', 94)
    await nextPaint()
    visibility.prepareAll(0)
    camera.layers.set(0)
    drawSamples(renderer, world, camera, main)
    drawSamples(renderer, sea, camera, target)
    drawSamples(renderer, imprints, camera, target)
    progress('Finishing the shoreline', 98)
  } finally {
    renderer.setRenderTarget(original)
    target.dispose()
    main.dispose()
    depth.dispose()
  }
}
