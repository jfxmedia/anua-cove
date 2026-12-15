import * as T from 'three'

// Two projections let the moving canopy use the exact current light
// direction every frame while the stationary coast reuses a depth map.
// At 20 m from the centre, 0.00028 rad displaces a point by at most
// 5.6 mm (under half a 3072-map texel). Never slide a cached texture.
export function sunShadows(world, u, compact) {
  const key = new T.OrthographicCamera(-20, 20, 20, -20, 0.4, 79)
  const target = new T.Vector3(0, 2, 6)
  const size = compact ? 1536 : 3072
  const makeMap = () => {
    const buffer = new T.WebGLRenderTarget(size, size, { format: T.RedFormat })
    // Only depth survives this pass. Let tiled GPUs drop the unused
    // 3072-square colour attachment before leaving tile memory.
    buffer.texture.userData.discard = true
    buffer.depthTexture = new T.DepthTexture(size, size, T.UnsignedIntType)
    buffer.depthTexture.compareFunction = T.LessEqualCompare
    buffer.depthTexture.minFilter = buffer.depthTexture.magFilter = T.LinearFilter
    return buffer
  }
  const fixed = makeMap(),
    motion = makeMap()
  const lists = { 1: [], 3: [] }
  world.traverse((object) => {
    if (!object.isMesh || !object.layers.isEnabled(1)) return
    const moving =
      (import.meta.env?.MODE === 'water' && object.userData.movingBranch) ||
      object.material.defines.FOLIAGE ||
      object.isSkinnedMesh
    if (moving) {
      object.layers.disable(1)
      object.layers.enable(3)
    }
    lists[moving ? 3 : 1].push(object)
  })
  u.shadowTex.value = fixed.depthTexture
  u.movingTex.value = motion.depthTexture
  u.texel.value = 1 / size
  const cachedDirection = new T.Vector3()
  const passes = { static: 0, moving: 0 }
  const casters = [...lists[1], ...lists[3]]
  function withCasters(fn, objects = casters) {
    for (const obj of objects) {
      obj.litMaterial = obj.material
      obj.material = obj.material.sunPass
    }
    try {
      return fn()
    } finally {
      for (const obj of objects) obj.material = obj.litMaterial
    }
  }
  function draw(renderer, layer, buffer, visibility) {
    visibility.prepare(key, layer)
    key.layers.set(layer)
    renderer.setRenderTarget(buffer)
    withCasters(() => renderer.render(world, key), lists[layer])
    if (renderer.isWebGLRenderer) {
      const gl = renderer.getContext()
      gl.invalidateFramebuffer(gl.DRAW_FRAMEBUFFER, [gl.COLOR_ATTACHMENT0])
    }
  }
  return {
    passes,
    withCasters,
    initTargets(renderer) {
      renderer.initRenderTarget(fixed)
      renderer.initRenderTarget(motion)
    },
    render(renderer, hour, visibility, player = target) {
      // Preserve texel density as the traveler crosses the island. Only
      // recenter after leaving the inner portion of the cached projection.
      if (Math.max(Math.abs(player.x - target.x), Math.abs(player.z - target.z)) > 10) {
        target.set(Math.round(player.x / 8) * 8, 2, Math.round((player.z - 6) / 8) * 8 + 6)
        cachedDirection.set(0, 0, 0)
      }
      key.position.copy(u.sun.value).multiplyScalar(43).add(target)
      key.lookAt(target)
      key.updateMatrixWorld()
      u.lightVP.value.multiplyMatrices(key.projectionMatrix, key.matrixWorldInverse)
      if (cachedDirection.distanceToSquared(u.sun.value) >= 0.00028 ** 2) {
        u.fixedVP.value.copy(u.lightVP.value)
        draw(renderer, 1, fixed, visibility)
        passes.static++
        cachedDirection.copy(u.sun.value)
      }
      draw(renderer, 3, motion, visibility)
      passes.moving++
    },
    reset() {
      target.set(0, 2, 6)
      cachedDirection.set(0, 0, 0)
    },
    dispose() {
      fixed.dispose()
      motion.dispose()
    },
  }
}
