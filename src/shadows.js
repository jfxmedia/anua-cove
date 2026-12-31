import * as T from 'three'

// The low sun can sit behind a hill at the other end of the island.
// Extend only the fixed map toward the sun, keeping receiver coverage,
// texel pitch and the moving canopy's short frustum unchanged.
const near = 0.4, far = 79, extension = 1400
export const movingBias = .00016
export const fixedBias = movingBias * (far - near) / (far + extension - near)

// Two projections let the moving canopy use the exact current light
// direction every frame while the stationary coast reuses a depth map.
// At 20 m from the centre, 0.00028 rad displaces a point by at most
// 5.6 mm (under half a 3072-map texel). Never slide a cached texture.
export function sunShadows(world, u, compact) {
  const key = new T.OrthographicCamera(-20, 20, 20, -20, near, far)
  const terrainKey = new T.OrthographicCamera(-20, 20, 20, -20, near, far + extension)
  const target = new T.Vector3(0, 2, 6)
  const fixedCenter = target.clone(),
    fixedRight = new T.Vector3(),
    fixedUp = new T.Vector3(),
    shift = new T.Vector3()
  const right = new T.Vector3(),
    up = new T.Vector3()
  const size = compact ? 1536 : 3072
  const makeMap = () => {
    const buffer = new T.WebGLRenderTarget(size, size, { format: T.RedFormat })
    // A dedicated comparison depth texture, with no colour allocation.
    buffer.depthOnly = true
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
      object.userData.moving ||
      object.userData.movingBranch ||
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
  function draw(renderer, camera, layer, buffer, visibility) {
    // All receivers finish fading two metres before the edge. Retain
    // a quarter metre for receiver bias and the widest comparison taps.
    visibility.prepare(camera, layer, layer === 3 ? 1.75 : 0)
    camera.layers.set(layer)
    renderer.setRenderTarget(buffer)
    withCasters(() => renderer.render(world, camera), lists[layer])
  }
  return {
    passes,
    withCasters,
    initTargets(renderer) {
      renderer.initRenderTarget(fixed)
      renderer.initRenderTarget(motion)
    },
    render(renderer, hour, visibility, player = target) {
      // Follow continuously in light space. Quantize the two transverse
      // axes in whole texels so walking cannot slide the shadow samples.
      target.set(player.x, Math.max(2, player.y ?? 2), player.z)
      const sun = u.sun.value
      right.set(sun.z, 0, -sun.x).normalize()
      up.crossVectors(sun, right)
      const pitch = 40 / size
      for (const axis of [right, up]) {
        const d = target.dot(axis)
        target.addScaledVector(axis, Math.round(d / pitch) * pitch - d)
      }
      key.position.copy(sun).multiplyScalar(43).add(target)
      key.lookAt(target)
      key.updateMatrixWorld()
      u.lightVP.value.multiplyMatrices(key.projectionMatrix, key.matrixWorldInverse)
      // Measure each axis of the cached projection independently. The
      // 18 m receiver fade leaves a 2 m border on each side, even on
      // diagonals. Reserve 0.5 m and keep the original depth guard.
      shift.subVectors(target, fixedCenter)
      if (
        cachedDirection.distanceToSquared(sun) >= 0.00028 ** 2 ||
        Math.abs(shift.dot(fixedRight)) > 1.5 ||
        Math.abs(shift.dot(fixedUp)) > 1.5 ||
        Math.abs(shift.dot(cachedDirection)) > 1.5
      ) {
        fixedCenter.copy(target)
        fixedRight.copy(right)
        fixedUp.copy(up)
        terrainKey.position.copy(key.position).addScaledVector(sun, extension)
        terrainKey.quaternion.copy(key.quaternion)
        terrainKey.updateMatrixWorld()
        u.fixedVP.value.multiplyMatrices(terrainKey.projectionMatrix, terrainKey.matrixWorldInverse)
        draw(renderer, terrainKey, 1, fixed, visibility)
        passes.static++
        cachedDirection.copy(u.sun.value)
      }
      draw(renderer, key, 3, motion, visibility)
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
