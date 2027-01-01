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

  // A height probe always points straight down. Preserve the watertight
  // edge functions and arithmetic used by Ray.intersectTriangle, but
  // avoid loading vectors and choosing/shearing a general ray axis for
  // every triangle in the column. Keep the rounded distance for hits.
  function castHeight(list, x, z) {
    const ceiling = max.y + 1
    let nearest = Infinity
    if (list)
      for (let j = 0; j < list.length; j++) {
        const i = list[j]
        const a = 3 * (index ? index[i] : i)
        const b = 3 * (index ? index[i + 1] : i + 1)
        const c = 3 * (index ? index[i + 2] : i + 2)
        const ax = xyz[a] - x, az = xyz[a + 2] - z
        const bx = xyz[b] - x, bz = xyz[b + 2] - z
        const cx = xyz[c] - x, cz = xyz[c + 2] - z
        const u = cx * bz - cz * bx
        const v = ax * cz - az * cx
        const w = bx * az - bz * ax
        if ((u < 0 || v < 0 || w < 0) && (u > 0 || v > 0 || w > 0)) continue
        const det = u + v + w
        if (det === 0) continue
        const t = -(u * (xyz[a + 1] - ceiling) + v * (xyz[b + 1] - ceiling) + w * (xyz[c + 1] - ceiling))
        if (det > 0 ? t < 0 : t > 0) continue
        // Keep the old ray's add/subtract order, including the rounding
        // of origin + direction * t and then the distance to that hit.
        const hitY = ceiling - t / det
        nearest = Math.min(nearest, -(hitY - ceiling))
      }
    return ceiling - nearest
  }
  // Horizontal hand and knee probes share the same projection for
  // every triangle in a slice. Compute it once, keep the watertight edge
  // functions and reconstruct the hit in the old Ray arithmetic order.
  function castFace(list, x, y, z, dx, dz) {
    if ((dx === 0 && dz === 0) || !list) return Infinity
    const alongX = Math.abs(dx) >= Math.abs(dz)
    const axis = alongX ? 0 : 2
    const major = alongX ? dx : dz
    const kx = alongX ? (dx >= 0 ? 1 : 2) : (dz >= 0 ? 0 : 1)
    const ky = 3 - axis - kx
    const ox = kx === 0 ? x : kx === 1 ? y : z
    const oy = ky === 0 ? x : ky === 1 ? y : z
    const oz = axis === 0 ? x : z
    const sx = (kx === 0 ? dx : kx === 2 ? dz : 0) / major
    const sy = (ky === 0 ? dx : ky === 2 ? dz : 0) / major
    const sz = 1 / major
    let nearest = Infinity
    for (let j = 0; j < list.length; j++) {
      const i = list[j]
      const a = 3 * (index ? index[i] : i)
      const b = 3 * (index ? index[i + 1] : i + 1)
      const c = 3 * (index ? index[i + 2] : i + 2)
      const sa = (xyz[a] - x) * dz - (xyz[a + 2] - z) * dx
      const sb = (xyz[b] - x) * dz - (xyz[b + 2] - z) * dx
      if (sa * sb > 0 && sa * ((xyz[c] - x) * dz - (xyz[c + 2] - z) * dx) > 0) continue
      const az = xyz[a + axis] - oz, bz = xyz[b + axis] - oz, cz = xyz[c + axis] - oz
      const ax = xyz[a + kx] - ox - sx * az, ay = xyz[a + ky] - oy - sy * az
      const bx = xyz[b + kx] - ox - sx * bz, by = xyz[b + ky] - oy - sy * bz
      const cx = xyz[c + kx] - ox - sx * cz, cy = xyz[c + ky] - oy - sy * cz
      const u = cx * by - cy * bx
      const v = ax * cy - ay * cx
      const w = bx * ay - by * ax
      if ((u < 0 || v < 0 || w < 0) && (u > 0 || v > 0 || w > 0)) continue
      const det = u + v + w
      if (det === 0) continue
      const tScaled = sz * (u * az + v * bz + w * cz)
      if (det > 0 ? tScaled < 0 : tScaled > 0) continue
      const t = tScaled / det
      const hitX = x + dx * t
      const hitZ = z + dz * t
      // Preserve the X, Y, Z dot-product order; the middle term is zero.
      nearest = Math.min(nearest, (hitX - x) * dx + 0 + (hitZ - z) * dz)
    }
    return nearest
  }
  const data = {
    height(x, z) {
      if (x < min.x || x > max.x || z < min.z || z > max.z) return -Infinity
      return castHeight(above[row(z) * n + column(x)], x, z)
    },
    face(x, z, dx, dz, y) {
      return castFace(side[layer(y)], x, y, z, dx, dz)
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
