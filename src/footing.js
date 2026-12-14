import * as T from 'three'
import { land, clamp } from './coast.js'

// Capture static props during scene construction, before visibility.js
// compacts draw buffers for the first camera. A shared raycast proxy keeps
// the geometry in one place and never enters any draw list.
export function footholds(world, bed = land) {
  const cells = new Map(),
    matrix = new T.Matrix4()
  const proxy = new T.Mesh(),
    ray = new T.Raycaster(),
    hits = []
  ray.ray.direction.set(0, -1, 0)
  for (const batch of world.children) {
    if (!batch.isInstancedMesh || !batch.material.defines?.RUNOFF) continue
    const g = batch.geometry
    if (!g.boundingBox) g.computeBoundingBox()
    batch.updateWorldMatrix(true, false)
    for (let i = 0; i < batch.count; i++) {
      batch.getMatrixAt(i, matrix)
      matrix.premultiply(batch.matrixWorld)
      const box = g.boundingBox.clone().applyMatrix4(matrix)
      const { min, max } = box
      if (
        Math.max(max.x - min.x, max.z - min.z) < 0.083 ||
        max.x < -16 ||
        min.x > 16 ||
        max.z < -16 ||
        min.z > 26
      )
        continue
      const item = { geometry: g, material: batch.material, transform: matrix.clone(), box }
      for (let z = Math.floor(min.z); z <= max.z; z++)
        for (let x = Math.floor(min.x); x <= max.x; x++) {
          const key = x + z * 128
          if (!cells.has(key)) cells.set(key, [])
          cells.get(key).push(item)
        }
    }
  }
  return function height(x, z) {
    const ground = bed(x, z)
    const list = cells.get(Math.floor(x) + 128 * Math.floor(z))
    if (!list) return ground
    let top = ground
    for (const {
      geometry,
      material,
      transform,
      box: { min, max },
    } of list) {
      if (x < min.x || x > max.x || z < min.z || z > max.z || max.y <= top || min.y > ground + 0.32)
        continue
      ray.ray.origin.set(x, max.y + 0.01, z)
      hits.length = 0
      proxy.geometry = geometry
      proxy.material = material
      proxy.matrixWorld.copy(transform)
      proxy.raycast(ray, hits)
      let surface = -Infinity
      for (const hit of hits) surface = Math.max(surface, hit.point.y)
      // Never plant on the underside of a ledge or climb a cliff by IK.
      if (surface <= ground + 0.32) top = Math.max(top, surface)
    }
    return top
  }
}

// The reference point is 62 mm forward of the ankle, between heel and ball.
// Fit a bounded plane, then raise it to support the highest sample. Cache
// world-space contacts, including their angle, throughout the stance.
export function seat(out, height, x, z, heading) {
  if (out.x === x && out.z === z && out.heading === heading) return out
  const c = Math.cos(heading),
    s = Math.sin(heading)
  const heel = height(x + 0.1 * s, z + 0.1 * c),
    toe = height(x - 0.112 * s, z - 0.112 * c)
  const left = height(x - 0.043 * c, z + 0.043 * s),
    right = height(x + 0.043 * c, z - 0.043 * s)
  const mid = height(x, z)
  const pitch = clamp(Math.atan2(toe - heel, 0.212), -0.49, 0.49)
  const roll = clamp(Math.atan2(right - left, 0.086), -0.33, 0.33)
  const along = Math.tan(pitch),
    across = Math.tan(roll)
  out.x = x
  out.z = z
  out.heading = heading
  out.pitch = pitch
  out.roll = roll
  out.y = Math.max(
    mid,
    heel + 0.1 * along,
    toe - 0.112 * along,
    left + 0.043 * across,
    right - 0.043 * across,
  )
  return out
}
