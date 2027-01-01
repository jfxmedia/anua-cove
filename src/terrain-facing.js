// A FrontSide heightfield is already backface-culled by the rasterizer.
// Bound the height of EVERY source triangle's infinite plane at the
// lens, without approximating the actual survey or changing its indices.
export function facingEnvelope(position, indices, start, count, box) {
  if (position.isInterleavedBufferAttribute || position.itemSize !== 3 ||
      !(position.array instanceof Float32Array)) return
  const p = position.array, origin = indices[start] * 3
  const x = p[origin], z = p[origin + 2], { min, max } = box
  let loX = Infinity, loZ = Infinity, hiX = -Infinity, hiZ = -Infinity, height = Infinity, valid = true
  for (let i = start; i < start + count; i += 3) {
    const a = indices[i] * 3, b = indices[i + 1] * 3, c = indices[i + 2] * 3
    const ax = p[a], ay = p[a + 1], az = p[a + 2]
    const bx = p[b], by = p[b + 1], bz = p[b + 2]
    const cx = p[c], cy = p[c + 1], cz = p[c + 2]
    // Preserve the original three-corner tile bounds in the same walk,
    // including an unconditioned seam which invalidates the envelope.
    min.x = Math.min(min.x, ax, bx, cx)
    min.y = Math.min(min.y, ay, by, cy)
    min.z = Math.min(min.z, az, bz, cz)
    max.x = Math.max(max.x, ax, bx, cx)
    max.y = Math.max(max.y, ay, by, cy)
    max.z = Math.max(max.z, az, bz, cz)
    if (!valid) continue
    const ux = bx - ax, uy = by - ay, uz = bz - az
    const vx = cx - ax, vy = cy - ay, vz = cz - az
    const area = uz * vx - ux * vz
    // Only well-conditioned, upward-facing survey triangles. Very thin
    // seams and steep or degenerate faces keep the regular GPU path.
    const edge = Math.max(ux * ux + uz * uz, vx * vx + vz * vz, (ux - vx) ** 2 + (uz - vz) ** 2)
    if (!(area > Math.max(1e-7, edge * .015))) { valid = false; continue }
    const sx = (uz * vy - uy * vz) / area
    const sz = (uy * vx - ux * vy) / area
    if (!(Math.abs(sx) <= 8 && Math.abs(sz) <= 8)) { valid = false; continue }
    loX = Math.min(loX, sx)
    hiX = Math.max(hiX, sx)
    loZ = Math.min(loZ, sz)
    hiZ = Math.max(hiZ, sz)
    height = Math.min(height, ay + sx * (x - ax) + sz * (z - az))
  }
  if (!valid) return
  // The clearance is measured in plane-normal metres even for a steep slope.
  const pad = .075 * Math.hypot(1, Math.max(Math.abs(loX), Math.abs(hiX)),
    Math.max(Math.abs(loZ), Math.abs(hiZ))) + .01
  return { x, z, loX, hiX, loZ, hiZ, height, pad }
}

export function behindEnvelope(facing, eye) {
  if (!facing) return false
  const dx = eye.x - facing.x, dz = eye.z - facing.z
  const low = facing.height + (dx < 0 ? facing.hiX : facing.loX) * dx +
    (dz < 0 ? facing.hiZ : facing.loZ) * dz
  // A range-scaled margin leaves uncertain grazing faces to floating
  // point transform, projection and hardware clipping as before.
  return eye.y + facing.pad + .0002 * (Math.abs(dx) + Math.abs(dz)) < low
}

// The mask is populated only for an existing selected run. Trim its
// ends, never split a gathered range or turn a source draw into a gather.
export function firstRetained(mask, lo, hi) {
  while (lo < hi) {
    const keep = ~mask[lo >>> 5] & (0xffffffff << (lo & 31))
    if (keep) return Math.min(hi, ((lo >>> 5) << 5) + 31 - Math.clz32(keep & -keep))
    lo = (lo | 31) + 1
  }
  return hi
}
export function afterLastRetained(mask, lo, hi) {
  while (lo < hi) {
    const keep = ~mask[(hi - 1) >>> 5] & (0xffffffff >>> (31 - ((hi - 1) & 31)))
    if (keep) return Math.max(lo, (((hi - 1) >>> 5) << 5) + 32 - Math.clz32(keep))
    hi = ((hi - 1) >>> 5) << 5
  }
  return lo
}
