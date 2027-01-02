import { walkingSurface } from './trail-stones.js'
import { nearby } from './collisions.js'
import { clamp, smooth } from './coast.js'

export const STEP_HEIGHT = 0.4
export const WAIST_HEIGHT = 1.05

// Keep a separate support under the soles. Jump lift is measured from this
// surface, and the body's reference plane follows the pelvis during a mantle.
export function standingHeight(p) {
  if (p.climb) return p.climb.base + p.climb.body[1] - 0.92
  return p.support ? p.supportY : walkingSurface(p.x, p.z)
}

// The next foot may be on the rock before the hips arrive, or on the
// ground while the trailing foot is still up. Query both sides of the lip.
export function supportHeight(p, x, z, ground = standingHeight(p), bed = walkingSurface) {
  let y = bed(x, z)
  for (const o of nearby(p.colliders, x, z)) {
    if (!o.shape) continue
    const top = o.shape.height(x, z)
    if (top > y && top <= ground + STEP_HEIGHT) y = top
  }
  return y
}

export function stepHeight(p, x, z, bed = walkingSurface, ground = standingHeight(p)) {
  const y = supportHeight(p, x, z, ground, bed)
  // Keep a trailing leg within reach over a drop that requires free fall.
  if (!p.support || ground - y <= STEP_HEIGHT) return y
  return y + (ground - 0.17 - y) * smooth(STEP_HEIGHT, STEP_HEIGHT + 0.18, ground - y)
}

function aboveStep(p, x, z, limit) {
  for (const o of nearby(p.colliders, x, z)) {
    if (!o.shape || o.bottom > limit) continue
    if (o.shape.height(x, z) > limit) return true
  }
  return false
}

// Test the lifted knee, not just the shorter footprint below a bulge.
// Open the swing around a clear corner (+1), fold the heel back at a
// broad face (-1), or leave the motion capture alone (0).
export function kneeSpace(p, s, c, side, ground) {
  const x = p.x + side * 0.11 * c
  const z = p.z - side * 0.11 * s
  const y = ground + 0.45
  if (!aboveStep(p, x - s * 0.28, z - c * 0.28, y)) return 0
  if (aboveStep(p, x - s * 0.22 + c * side * 0.22, z - c * 0.22 - s * side * 0.22, y)) return -1
  return 1
}

// A vertical ray that ignores a tall face would plant on the ground
// inside the rock. Shorten the last swing instead, allowing a braced
// stance just behind the hips. Retain the walking reach on a slow
// approach, but allow a full stride of retreat at a sprint. Otherwise
// a prediction two metres ahead can stay inside the wall and send
// the free foot over an unreachable tread.
function clearToe(p, x, z, s, c, limit) {
  const reach = 0.85 + 1.6 * (p.running ?? 0)
  let back = Math.min(reach, (p.x - x) * s + (p.z - z) * c + 0.23)
  const tx = x - 0.17 * s
  const tz = z - 0.17 * c
  if (!(back > 0)) return 0
  if (aboveStep(p, tx + back * s, tz + back * c, limit)) {
    // An overhang can cover the first retreat even behind the hips.
    // Try one shoe farther back instead of abandoning the entire brake.
    if (back === reach) return 0
    back = Math.min(reach, back + 0.24)
    if (aboveStep(p, tx + back * s, tz + back * c, limit)) return 0
  }
  let front = 0
  for (let i = 0; i < 4; i++) {
    const mid = (front + back) / 2
    if (aboveStep(p, tx + mid * s, tz + mid * c, limit)) front = mid
    else back = mid
  }
  return -back - 0.05
}

// A heel or toe alone on a rim is unstable. Move the predicted plant
// towards the upper tread by up to half a shoe. Sample in world space
// so a constant-speed swing and its eventual physics contact agree.
export function contactOffset(p, x, z, s, c, ground = standingHeight(p), resting = false) {
  let heel = -Infinity,
    toe = -Infinity
  for (const o of nearby(p.colliders, x, z)) {
    if (!o.shape || o.bottom > ground + STEP_HEIGHT) continue
    // Include the outer reach of the shoe through heel strike and toe-off.
    heel = Math.max(heel, o.shape.height(x + 0.147 * s, z + 0.147 * c))
    toe = Math.max(toe, o.shape.height(x - 0.17 * s, z - 0.17 * c))
  }
  const high = Math.max(heel, toe)
  if (high === -Infinity) return 0
  // Downhill the last plant can lose a high tread before the body gets
  // there. Check its rise from the lower bed as well as the current floor.
  // Never substitute the bed underneath an existing rock support.
  const bed = walkingSurface(x, z)
  const limit = (p.support || resting ? ground : Math.min(ground, bed)) + STEP_HEIGHT
  if (high > limit) {
    if (toe > limit) {
      const offset = clearToe(p, x, z, s, c, limit)
      if (offset) return offset
    }
    // If there is no clear retreat, favor the reachable shoulder.
    const low = Math.min(heel, toe)
    if (low > ground + STEP_HEIGHT || low < ground - STEP_HEIGHT) return 0
    return high === toe ? -0.1 : 0.1
  }
  const difference = Math.max(bed, toe) - Math.max(bed, heel)
  const offset = clamp(difference * 0.55, -0.126, 0.126)
  if (resting) {
    // Avoid balancing on a single toe when stopping at a riser. Keep a
    // loaded upper tread, otherwise draw the entire shoe clear of it.
    if (Math.abs(offset) <= 0.06) return 0
    if (high > Math.max(ground, supportHeight(p, x, z, ground)) + 0.06) return -1.45 * offset
  }
  // A narrow rim can be reachable but too shallow for the shifted shoe.
  if (offset > 0 && aboveStep(p, x - s * (offset + 0.17), z - c * (offset + 0.17), limit)) return -0.04
  return offset
}

// Permit entry into a padded collision ellipse only on foot. Tall scans
// can have a low shelf on one side. Test it along the actual velocity.
export function lowApproach(p, o, floor) {
  if (p.airborne || p.swimming || p.launchIn) return false
  const limit = floor + STEP_HEIGHT
  if ((o.shape.bounds?.max.y ?? o.top) <= limit) return true
  const speed = Math.hypot(p.vx, p.vz)
  if (speed < 0.01) return false
  // A wader can start inside overlapping padded bounds. Let the
  // triangle solver handle an empty margin when leaving the scan.
  if ((p.x - o.x) * p.vx + (p.z - o.z) * p.vz > 0 &&
      (o.top <= floor + WAIST_HEIGHT || onFootprint(o, p.x, p.z, 0.22)) && o.shape.height(p.x, p.z) <= floor) return true
  const ahead = 0.41 / speed
  const lip = o.shape.height(p.x + ahead * p.vx, p.z + ahead * p.vz)
  return lip > floor && lip <= limit
}

// A vertical jump in the scan must have a usable tread. Check the ball
// and both sides of a shoe, rather than accepting a lone triangle tip.
function tread(shape, x, z, dx, dz, limit) {
  const a = x + dx * 0.11,
    b = z + dz * 0.11
  const left = shape.height(a - dz * 0.07, b + dx * 0.07)
  const right = shape.height(a + dz * 0.07, b - dx * 0.07)
  const toe = shape.height(x + dx * 0.2, z + dz * 0.2)
  const high = Math.max(left, right, toe)
  const low = Math.min(left, right, toe)
  return Number.isFinite(low) && high <= limit && high - low < 0.15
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
  // Match resolve's head clearance. A projecting slab above the body
  // must not replace a lower tread or keep us attached to its footprint.
  const crown = p.swimming || p.airborne ? p.y + 0.14 : Math.max(p.y + 0.14, oldFloor + 1.76)
  const candidates = nearby(p.colliders, p.x, p.z)
  for (const other of candidates) {
    if (!other.shape || other.bottom > crown) continue
    if (onFootprint(other, p.x, p.z, 0.29)) overlap = other
    const height = other.shape.height(p.x, p.z)
    if (height > y) {
      y = height
      support = other
    }
  }
  const drop = oldFloor - y
  const rise = p.airborne ? p.lift + 0.045 : p.swimming || p.launchIn ? 0.13 : STEP_HEIGHT
  let blocked = support && -drop > rise
  if (support && !blocked && !p.airborne && drop < 0) {
    const distance = Math.hypot(p.x - x0, p.z - z0)
    if (distance > 0) {
      const dx = (p.x - x0) / distance,
        dz = (p.z - z0) / distance
      // Look a full shoe ahead even when this substep was only a few
      // millimetres. Small integration steps cannot ratchet up a wall.
      const limit = oldFloor + STEP_HEIGHT
      blocked =
        support.shape.height(p.x + 0.34 * dx, p.z + 0.34 * dz) > limit ||
        (drop < -0.06 && !tread(support.shape, p.x, p.z, dx, dz, limit))
    }
    // The filtered eye can still fit under a leaning trunk or slab
    // while the raised stance already intersects it.
    for (const o of candidates) {
      if (o.bottom == null || o.bottom > y + 1.76 || o.top <= y) continue
      if (o.shape) {
        if (p.swimming || o.bottom <= crown || o.shape.height(p.x, p.z) <= y) continue
      } else if (!onFootprint(o, p.x, p.z)) continue
      blocked = true
      break
    }
  }
  // Preserve a queued toe-off on the last patch of stone. Otherwise
  // the takeoff crouch can cross the edge and turn a jump into a fall.
  if (blocked || (drop > 0.19 && p.launchIn > 0)) {
    // Above ground the broad ellipses are bypassed. Report the exact
    // obstructing scan, including a second shelf of the current support.
    if (blocked) p.blockedRock = support
    p.x = x0
    p.z = z0
    return
  }
  p.support = support
  p.supportY = y
  p.departed = support ? null : overlap
  if (drop > STEP_HEIGHT && !p.airborne && !p.swimming) {
    p.launchIn = 0
    p.launchSpeed = 0
    p.pushTime = 0.1
    p.airborne = true
    p.approach = clamp(Math.hypot(p.vx, p.vz) / 2.8)
    p.vy = -Math.min(0.45, drop / dt)
  }
}
