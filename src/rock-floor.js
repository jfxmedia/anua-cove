import { walkingSurface } from './trail-stones.js'
import { nearby } from './collisions.js'
import { land, clamp } from './coast.js'

// Keep a separate support under the soles. Jump lift is measured from this
// surface, and the body's reference plane follows the pelvis during a mantle.
export function standingHeight(p) {
  if (p.climb) return p.climb.base + p.climb.body[1] - 0.92
  return p.support ? p.supportY : walkingSurface(p.x, p.z)
}

// At a lip the next stride can be over empty space. Limit the reach until
// the body leaves its support and gravity takes over.
export function stepHeight(p, x, z) {
  return clamp(Math.max(land(x, z), p.support.shape.height(x, z)), p.supportY - 0.17, p.supportY + 0.23)
}

export function onFootprint(o, x, z, pad = 0.255) {
  const dx = x - o.x,
    dz = z - o.z
  const c = Math.cos(o.a),
    s = Math.sin(o.a)
  return ((dx * c - dz * s) / (o.rx + pad)) ** 2 + ((dx * s + dz * c) / (o.rz + pad)) ** 2 < 1
}

// A scan rarely fills its collision ellipse. While crossing a group of
// overlapping proxies, follow the highest real support under the soles.
// Only restore ordinary ground collision when clear of the entire group.
export function trackRock(p, x0, z0, oldFloor, dt) {
  const ground = walkingSurface(p.x, p.z)
  let y = ground,
    support = null,
    overlap = null
  for (const other of nearby(p.colliders, p.x, p.z)) {
    if (!other.shape) continue
    if (onFootprint(other, p.x, p.z, 0.29)) overlap = other
    const height = other.shape.height(p.x, p.z)
    if (height > oldFloor + p.lift + (p.airborne ? 0.045 : 0.13)) {
      p.x = x0
      p.z = z0
      return
    }
    if (height > y) {
      y = height
      support = other
    }
  }
  const drop = oldFloor - y
  // Preserve a queued toe-off on the last patch of stone. Otherwise
  // the takeoff crouch can cross the edge and turn a jump into a fall.
  if (drop > 0.19 && p.launchIn > 0) {
    p.x = x0
    p.z = z0
    return
  }
  p.support = support
  p.supportY = y
  p.departed = support ? null : overlap
  if (drop > 0.19 && !p.airborne) {
    p.launchIn = 0
    p.launchSpeed = 0
    p.pushTime = 0.1
    p.airborne = true
    p.approach = clamp(Math.hypot(p.vx, p.vz) / 2.8)
    p.vy = -Math.min(0.45, drop / dt)
  }
}
