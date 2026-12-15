import * as T from 'three'

// Static upright scans share one local index per GLB, even across hundreds of
// placements with different scale and yaw. The grid narrows triangle
// candidates. It never quantizes the contact point.
const scans = new WeakMap()
export function prepareRock(g) {
  const ready = scans.get(g)
  if (ready) return ready
  if (!g.boundingBox) g.computeBoundingBox()
  const { min, max } = g.boundingBox
  const count = g.index?.count ?? g.attributes.position.count
  const n = T.MathUtils.clamp(Math.ceil(Math.sqrt(count / 24)), 6, 48)
  const cell = (v, lo, hi, bins) =>
    Math.max(0, Math.min(bins - 1, Math.floor(((v - lo) * bins) / (hi - lo || 1))))
  const column = (x) => cell(x, min.x, max.x, n)
  const row = (z) => cell(z, min.z, max.z, n)
  const layer = (y) => cell(y, min.y, max.y, 2 * n)
  const above = new Array(n * n)
  const side = new Array(2 * n)
  const a = new T.Vector3(),
    b = new T.Vector3(),
    c = new T.Vector3()
  const index = g.index?.array
  const p = g.attributes.position
  // A single shared XYZ array also handles interleaved glTF attributes.
  const xyz = p.isInterleavedBufferAttribute || p.normalized ? new Float32Array(p.count * 3) : p.array
  if (xyz !== p.array) for (let i = 0; i < p.count; i++) a.fromBufferAttribute(p, i).toArray(xyz, i * 3)
  function triangle(i) {
    a.fromArray(xyz, 3 * (index ? index[i] : i))
    b.fromArray(xyz, 3 * (index ? index[i + 1] : i + 1))
    c.fromArray(xyz, 3 * (index ? index[i + 2] : i + 2))
  }
  for (let i = 0; i < count; i += 3) {
    triangle(i)
    const left = column(Math.min(a.x, b.x, c.x))
    const right = column(Math.max(a.x, b.x, c.x))
    const last = row(Math.max(a.z, b.z, c.z))
    for (let z = row(Math.min(a.z, b.z, c.z)); z <= last; z++)
      for (let x = left; x <= right; x++) (above[z * n + x] ??= []).push(i)
    const top = layer(Math.max(a.y, b.y, c.y))
    for (let y = layer(Math.min(a.y, b.y, c.y)); y <= top; y++) (side[y] ??= []).push(i)
  }

  // Two-sided, watertight triangle tests handle overhangs and inside starts.
  const ray = new T.Ray(),
    hit = new T.Vector3()
  function cast(list) {
    let nearest = Infinity
    if (list)
      for (let j = 0; j < list.length; j++) {
        triangle(list[j])
        // Most triangles in a horizontal slice lie entirely left or right
        // of a hand probe. Reject them before the exact intersection.
        if (!ray.direction.y) {
          const { x: dx, z: dz } = ray.direction
          const { x, z } = ray.origin
          const sa = (a.x - x) * dz - (a.z - z) * dx,
            sb = (b.x - x) * dz - (b.z - z) * dx
          if (sa * sb > 0 && sa * ((c.x - x) * dz - (c.z - z) * dx) > 0) continue
        }
        if (ray.intersectTriangle(a, b, c, false, hit))
          nearest = Math.min(nearest, hit.sub(ray.origin).dot(ray.direction))
      }
    return nearest
  }
  const data = {
    height(x, z) {
      if (x < min.x || x > max.x || z < min.z || z > max.z) return -Infinity
      ray.origin.set(x, max.y + 1, z)
      ray.direction.set(0, -1, 0)
      return ray.origin.y - cast(above[row(z) * n + column(x)])
    },
    face(x, z, dx, dz, y) {
      ray.origin.set(x, y, z)
      ray.direction.set(dx, 0, dz)
      return cast(side[layer(y)])
    },
  }
  scans.set(g, data)
  return data
}

export function rockShape(geometry, x, y, z, size, angle, ys = 1) {
  const data = prepareRock(geometry)
  const c = Math.cos(angle),
    s = Math.sin(angle),
    sy = size * ys
  const transform = new T.Matrix4()
    .makeRotationY(angle)
    .scale(new T.Vector3(size, sy, size))
    .setPosition(x, y, z)
  const bounds = geometry.boundingBox.clone().applyMatrix4(transform)
  return {
    bounds,
    height(X, Z) {
      if (X < bounds.min.x || X > bounds.max.x || Z < bounds.min.z || Z > bounds.max.z) return -Infinity
      const u = X - x,
        v = Z - z
      return y + sy * data.height((u * c - v * s) / size, (u * s + v * c) / size)
    },
    // Unit horizontal ray in world space, first contact distance in metres.
    face(X, Z, dx, dz, Y, maxDistance = Infinity) {
      if (Y < bounds.min.y || Y > bounds.max.y) return Infinity
      const u = X - x,
        v = Z - z
      const d =
        size *
        data.face(
          (u * c - v * s) / size,
          (u * s + v * c) / size,
          dx * c - dz * s,
          dx * s + dz * c,
          (Y - y) / sy,
        )
      return d <= maxDistance ? d : Infinity
    },
  }
}
