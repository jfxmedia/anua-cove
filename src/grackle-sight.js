import { angle, heading, distance } from './grackle-flight.js'

// Reconstruct the head from the fixed-step pose instead of reading the
// previous rendered frame. Two lateral eyes leave a small rear blind area.
// Exact fields, visual range and retention are estimates for this species.
export function canSee(b, target, t, height = 0.1) {
  if (b.sleep > 0.55 || b.blink > 0.85) return false
  const p = b.position
  const yaw = b.yaw + b.headYaw
  const end = { x: target.x, y: target.y + height, z: target.z }
  const bearing = angle(yaw, heading(p, end))
  const flat = distance(p, end)
  const pitch = Math.atan2(end.y - p.y - 0.14, flat) + b.aim + b.pitch * 0.35
  if (Math.abs(bearing) > 2.83 || Math.abs(pitch) > 1.43 || flat > (b.night ? 6 : 27)) return false
  // Start at the nearer eye when looking sideways. Straight ahead, either
  // eye can pick up a target at the edge of a leaf.
  const side = bearing > 0 ? 1 : -1
  const eye = {
    x: p.x + 0.052 * Math.sin(b.yaw),
    y: p.y + 0.14 + 0.015 * b.headPitch,
    z: p.z + 0.052 * Math.cos(b.yaw),
  }
  for (const s of [side, -side]) {
    const start = {
      x: eye.x + s * 0.012 * Math.cos(yaw),
      y: eye.y,
      z: eye.z - s * 0.012 * Math.sin(yaw),
    }
    if (clearLine(b.habitat, start, end, t)) return true
    if (Math.abs(bearing) > 0.45) break
  }
  return false
}

function clearLine(h, start, end, t) {
  const n = Math.ceil(distance(start, end) / 0.16)
  for (let i = 1; i < n; i++) {
    const u = i / n
    const x = start.x + (end.x - start.x) * u,
      z = start.z + (end.z - start.z) * u
    const y = start.y + (end.y - start.y) * u
    if (h.surface(x, z) > y || h.blocked?.(x, y, z)) return false
  }
  return !h.canopy?.occluded(start, end, t)
}

const absent = { x: 1e4, y: 1.6, z: 1e4, vx: 0, vz: 0 }

// A brief prediction survives a blink or passing behind a trunk. Hidden
// changes of direction must not leak into route choice or head tracking.
export function observeWalker(b, player, t) {
  if (!b.habitat.canopy) return player
  if (t >= b.sightAt) {
    const head = { x: player.x, z: player.z, y: player.y ?? 1.62 }
    b.sightAt = t + (b.flight ? 0.08 : 0.12)
    b.seesPlayer =
      distance(b.position, head) < 17 && (canSee(b, head, t, 0) || canSee(b, head, t, -0.56))
    if (b.seesPlayer) b.seen = { ...head, vx: player.vx || 0, vz: player.vz || 0, t }
  }
  if (b.seesPlayer || distance(b.position, player) < 1.25) return player
  if (!b.seen || t - b.seen.t > 1.15) return absent
  const { x, y, z, vx, vz } = b.seen
  const dt = t - b.seen.t
  return { x: x + vx * dt, y, z: z + vz * dt, vx, vz }
}

// Survey the actual berry at the tip of the bill, not the branch under
// the feet. A brief view in passing can guide a later feeding decision.
export function inspectFruit(b, t) {
  b.inspectAt = t + 0.38
  for (const site of b.habitat.perches) {
    if (!site.fruit || distance(b.position, site) > 13) continue
    const berry = {
      x: site.x + 0.115 * Math.sin(site.yaw),
      z: site.z + 0.115 * Math.cos(site.yaw),
      y: site.y + 0.086,
    }
    if (canSee(b, berry, t, 0)) b.crop.set(site, { ripe: b.ripe(site, t), time: t })
  }
}
