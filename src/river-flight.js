import { breakAway, crossesPlayer, pathBlocked } from './bird-clearance.js'
import { angle, distance } from './grackle-flight.js'
import { clamp } from './coast.js'

// Check the actual step before looking ahead. A walker can cross an
// already approved escape, including a curved return from prey.
export function intercepted(b, player, t, end, at) {
  if (distance(b, player) > 10) return false
  const now = at(t)
  return crossesPlayer(b, now, player) ||
    pathBlocked(now, player, Math.min(0.46, end - t), lead => at(t + lead))
}

// Every usable grip is blocked. Break off the approach, gain separation
// and keep beating the wings until a checked route to a real grip opens.
export function pullUp(b, player, h, t, dt, beat) {
  const yaw = breakAway(b, player, dt, (x, y, z) =>
    !h.blocked?.(x, y + 0.07, z) && h.surface(x, z) < y &&
    !(h.canopy?.clearance(x, y + 0.08, z, t) < 0.14))
  b.yaw += clamp(angle(b.yaw, yaw), -14 * dt, 14 * dt)
  b.air = b.open = 1
  b.crouch = 0
  b.pitch += clamp(-0.28 - b.pitch, -9 * dt, 9 * dt)
  b.phase += beat * dt
  b.state = 'fly'
}
