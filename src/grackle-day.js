import { clamp, smooth } from './coast.js'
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

// Ducatez et al. 2016, Fig. 1. The two plotted Carib grackle means
// bracket 7.6 m. Treat that as an approach scale on open sand. A landing
// needs more room than an already occupied perch above a passing walker.
export const beachDistance = 7.62

// Keep the original walker's threshold for the first resident. Bolder
// neighbors tolerate a closer pass and return a little sooner after it.
const caution = (b) => 2.4 * (0.5 - (b.profile?.boldness ?? 0.5))

export function exposed(p, visitor) {
  const above = Math.max(0, p.y - (visitor.y ?? 1.62))
  return 1 - smooth(0.3, 3.5, above)
}

// Predict a pass during the descent. A stationary visitor still occupies
// the patch after the bird has stopped looking in that direction.
export function landingRoom(b, p, player, seconds, extra = 0) {
  const margin = beachDistance + caution(b) + extra
  let room = Infinity
  for (const visitor of b.visitors?.length ? b.visitors : [player]) {
    const d = nearestPass(p, visitor, seconds)
    room = Math.min(room, d - margin * exposed(p, visitor))
  }
  return room
}

// Compare threats by how far each has entered the bird's comfort zone.
// A direct approach matters before an equally fast tangential pass.
// Distance above the head buys safety regardless of the kind of support.
export function pressure(b, visitor, t) {
  const p = b.position
  const d = Math.hypot(p.x - visitor.x, p.z - visitor.z)
  const closing =
    ((p.x - visitor.x) * (visitor.vx || 0) + (p.z - visitor.z) * (visitor.vz || 0)) / Math.max(0.01, d)
  const uneasy = 1 - smooth(3, 28, t - b.lastScare)
  const pace = Math.hypot(visitor.vx || 0, visitor.vz || 0)
  // A slow stalk can still be aimed straight at the bird even when
  // the walker will not reach it within the prediction window.
  const direct =
    closing > 0.15 && (closing > pace * 0.82 || nearestPass(p, visitor, 3.4) < 3.25 + uneasy)
  const speed = Math.min(3.5, Math.max(0, closing))
  const radius = direct
    ? beachDistance + 0.58 * (speed - 1.4) + 1.2 * uneasy
    : 4.55 + 0.75 * uneasy + 0.58 * speed
  return (radius + caution(b)) * exposed(p, visitor) - d
}

export function disturbance(b, player, t, dt) {
  const p = b.position
  const d = Math.hypot(p.x - player.x, p.z - player.z)
  const above = Math.max(0, p.y - (player.y ?? 1.62))
  const threat = Math.hypot(d, above)
  const margin = pressure(b, player, t)
  // Lingering beside a feeding spot gradually displaces the bird even
  // if the visitor stops short of the immediate escape threshold.
  const crowding = (beachDistance + caution(b)) * exposed(p, player) - d
  if (b.flight) b.crowded = 0
  else b.crowded = clamp(b.crowded + dt * (crowding > 0 && b.seesPlayer ? 0.32 + 0.18 * crowding : -0.6))
  const danger = above < 3.5 && (d < 1.25 || (b.seesPlayer && (margin > 0 || b.crowded >= 1)))
  const watch = b.seesPlayer && above < 3.5 && margin > -3.4
  b.alarm = clamp(b.alarm + dt * (danger ? 3.4 : watch ? 0.35 : -0.95))
  return { threat, flee: danger && b.alarm > 0.2 }
}
