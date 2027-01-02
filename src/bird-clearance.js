// Seconds from the current player sample. Keep a short velocity lead
// and renew it during flight instead of extrapolating through a whole trip.
const horizon = 0.55

// Test the continuous relative motion, including crossings between probes.
// The player position is the eye. Pad the body for the wing and tail sweep.
// This is a physical constraint independent of sight, alarm and flight distance.
export function crossesPlayer(a, b, player, t0 = 0, t1 = 0, radius = 0.85, above = 0.55) {
  if (!player || !Number.isFinite(player.x + player.z)) return false
  const eye = player.y ?? 1.62
  const top = eye + above, bottom = eye - 1.95
  if ((a.y > top && b.y > top) || (a.y < bottom && b.y < bottom)) return false
  // Clip to the vertical interval first. A pass above the head can
  // still catch the shoulder on its way down.
  const dy = b.y - a.y
  const lo = dy ? Math.max(0, ((dy > 0 ? bottom : top) - a.y) / dy) : 0
  const hi = dy ? Math.min(1, ((dy > 0 ? top : bottom) - a.y) / dy) : 1
  const vx = player.vx || 0, vz = player.vz || 0
  const split = t0 < horizon && t1 > horizon ? (horizon - t0) / (t1 - t0) : 1
  let u = lo
  do {
    const v = u < split ? Math.min(hi, split) : hi
    const start = Math.min(horizon, t0 + u * (t1 - t0))
    const end = Math.min(horizon, t0 + v * (t1 - t0))
    const x = a.x - player.x + u * (b.x - a.x) - vx * start
    const z = a.z - player.z + u * (b.z - a.z) - vz * start
    const dx = (b.x - a.x) * (v - u) - vx * (end - start)
    const dz = (b.z - a.z) * (v - u) - vz * (end - start)
    const k = Math.max(0, Math.min(1, -(x * dx + z * dz) / (dx * dx + dz * dz || 1)))
    if ((x + dx * k) ** 2 + (z + dz * k) ** 2 < radius * radius) return true
    u = v
  } while (u < hi)
  return false
}

// Check short chords of the same curve used by the flight pose. A bird
// flushed inside the margin may fly out, but may not cut closer on its way.
// Keep the full radius on a descent from directly above the player.
export function pathBlocked(from, player, seconds, sample, margin = 0.85) {
  if (!player || !(seconds > 0)) return false
  const dx = from.x - player.x, dz = from.z - player.z
  if (dx * dx + dz * dz > (margin + 24 * seconds) ** 2) return false
  let radius = crossesPlayer(from, from, player, 0, 0, margin) ? Math.hypot(dx, dz) * 0.999 : margin
  const n = Math.ceil(seconds / 0.06)
  let a = from
  for (let i = 1; i <= n; i++) {
    const t = seconds * i / n
    const b = sample(t, i)
    if (crossesPlayer(a, b, player, seconds * (i - 1) / n, t, radius)) return true
    if (radius < margin && !crossesPlayer(b, b, player, t, t, margin)) radius = margin
    a = b
  }
  return false
}

// No viable perch yet. Flap away and climb while the bird searches
// again from its new position. Respect local overhead and side cover.
export function breakAway(p, player, dt, clear) {
  const dx = p.x - player.x, dz = p.z - player.z
  const yaw = Math.atan2(dx, dz)
  const step = Math.min(4.8 * dt, Math.max(0, 3.5 - Math.hypot(dx, dz)))
  const x = p.x + Math.sin(yaw) * step, z = p.z + Math.cos(yaw) * step
  const y = p.y + Math.min(4.2 * dt, Math.max(0, (player.y ?? 1.62) + 1.1 - p.y))
  if (clear(x, y, z)) Object.assign(p, { x, y, z })
  else if (clear(p.x, y, p.z)) p.y = y
  else if (clear(x, p.y, z)) Object.assign(p, { x, z })
  return yaw
}
