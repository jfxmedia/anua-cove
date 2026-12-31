import * as T from 'three'
import { land, clamp } from './coast.js'
import { prepareRock } from './rock-shape.js'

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
      if (Math.max(max.x - min.x, max.z - min.z) < 0.083) continue
      // Reuse the collision triangle index for upright stones. Tilted
      // props still require a full world-space raycast.
      const e = matrix.elements
      const scan = batch.material.defines.STONE && !e[1] && !e[9] && e[5] > 0 ? prepareRock(g) : null
      const transform = matrix.clone()
      if (scan) transform.invert()
      const item = { geometry: g, material: batch.material, transform, box, scan }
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
      scan,
      box: { min, max },
    } of list) {
      if (x < min.x || x > max.x || z < min.z || z > max.z || max.y <= top || min.y > ground + 0.32)
        continue
      let surface = -Infinity
      if (scan) {
        const local = ray.ray.origin.set(x, 0, z).applyMatrix4(transform)
        surface = (scan.height(local.x, local.z) - local.y) / transform.elements[5]
      } else {
        ray.ray.origin.set(x, max.y + 0.01, z)
        hits.length = 0
        proxy.geometry = geometry
        proxy.material = material
        proxy.matrixWorld.copy(transform)
        proxy.raycast(ray, hits)
        for (const hit of hits) surface = Math.max(surface, hit.point.y)
      }
      // Never plant on the underside of a ledge or climb a cliff by IK.
      if (surface <= ground + 0.32) top = Math.max(top, surface)
    }
    return top
  }
}

// The reference point is 62 mm forward of the ankle, between heel and ball.
// Fit a bounded plane, then raise it to support the highest sample. Cache
// world-space contacts, including their angle, throughout the stance at
// the caller. The reference plane can change at fixed XZ/heading when a
// climb, vault or fall hands a foot over to a different support.
export function seat(out, height, x, z, heading, reusePlane = false) {
  if (reusePlane && out.x === x && out.z === z && out.heading === heading) return out
  const c = Math.cos(heading),
    s = Math.sin(heading)
  const heel = height(x + 0.12 * s, z + 0.12 * c),
    toe = height(x - 0.14 * s, z - 0.14 * c)
  const left = height(x - 0.043 * c, z + 0.043 * s),
    right = height(x + 0.043 * c, z - 0.043 * s)
  const mid = height(x, z)
  // A plane predicts the centre from the two ends. At a stair nosing
  // this fails: keep the sole on the upper tread without pitching down
  // across empty air. Use the same test across the foot on a side hill.
  const pitch =
    Math.abs((0.14 * heel + 0.12 * toe) / 0.26 - mid) > 0.034
      ? 0
      : clamp(Math.atan2(toe - heel, 0.26), -0.49, 0.49)
  const roll =
    Math.abs((right + left) * 0.5 - mid) > 0.021
      ? 0
      : clamp(Math.atan2(right - left, 0.086), -0.33, 0.33)
  const along = Math.tan(pitch),
    across = Math.tan(roll)
  out.x = x
  out.z = z
  out.heading = heading
  out.pitch = pitch
  out.roll = roll
  out.y = Math.max(
    mid,
    heel + 0.12 * along,
    toe - 0.14 * along,
    left + 0.043 * across,
    right - 0.043 * across,
  )
  return out
}
