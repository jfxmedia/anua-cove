import { clamp, smooth } from './coast.js'
import { distance } from './grackle-flight.js'
import { isNight, wrapHour } from './day.js'

// Behavioural weights on island time. The sun crosses the horizon at 6 and
// 18. The exact shoulders of the two feeding bouts are animation estimates.
export function activity(hour) {
  const h = wrapHour(hour)
  const dark = isNight(h)
  const shade = smooth(9.4, 11.8, h) * (1 - smooth(13.2, 15.8, h))
  const dusk = smooth(16.6, 17.8, h)
  const dawn = smooth(5.6, 6.1, h) * (1 - smooth(6.3, 7.3, h))
  return { dark, shade, dusk, dawn, roost: dark || h >= 17.7 }
}

// How close will the walker pass if they keep going? A walker passing
// alongside a patch can be watched. Closing the gap directly matters sooner.
export function nearestPass(p, player, seconds) {
  const vx = player.vx || 0,
    vz = player.vz || 0
  const x = p.x - player.x,
    z = p.z - player.z
  const dt = clamp((x * vx + z * vz) / (vx * vx + vz * vz || 1), 0, seconds)
  return Math.hypot(x - vx * dt, z - vz * dt)
}

// Sample the sightline from the head only when a nearby walker could
// matter. Rocks and trunks can hide a direct approach until the path opens.
function visible(habitat, p, player, d) {
  const n = Math.ceil(d / 0.26)
  for (let i = 1; i < n; i++) {
    const u = i / n
    const x = p.x + (player.x - p.x) * u,
      z = p.z + (player.z - p.z) * u
    const y = (p.y + 0.14) * (1 - u) + (player.y ?? 1.62) * u
    if (habitat.surface(x, z) > y || habitat.blocked(x, y, z)) return false
  }
  return true
}

export function disturbance(b, player, t, dt) {
  const p = b.position
  const d = distance(p, player)
  const above = Math.max(0, p.y - (player.y ?? 1.65))
  const threat = Math.hypot(d, above)
  const pass = nearestPass(p, player, 2.45)
  const closing =
    ((p.x - player.x) * (player.vx || 0) + (p.z - player.z) * (player.vz || 0)) / Math.max(0.01, d)
  const uneasy = 1 - smooth(3, 28, t - b.lastScare)
  if (!b.habitat.canopy && b.habitat.blocked && above < 2.8 && d < 11 && t >= b.sightAt) {
    b.seesPlayer = visible(b.habitat, p, player, d)
    b.sightAt = t + 0.12
  }
  const direct = (b.seesPlayer || d < 2.5) && closing > 0.35 && pass < 2.2 + uneasy
  const radius = direct ? 2.65 + Math.min(closing, 3.5) * 1.44 + uneasy : 1.22 + uneasy * 0.65
  const danger = above < 2.2 && (threat < radius || (closing > 0.45 && threat < 2.6))
  const watch = b.seesPlayer && above < 2.8 && closing > 0.28 && threat < radius + 2.6
  b.alarm = clamp(b.alarm + dt * (danger ? 3.4 : watch ? 0.55 : -0.95))
  return { threat, flee: danger && b.alarm > 0.2 }
}
