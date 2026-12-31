import { catchPhase, drive } from './breaststroke.js'
import { clamp, smooth } from './coast.js'
import { cliffX } from './headland.js'
const { sin, cos, abs, hypot, exp, min, max } = Math
const cycle = Math.PI * 2
export function resetSwimming(p) {
  Object.assign(p, {
    swimming: false,
    diving: false,
    swimBlend: 0,
    stroke: 0,
    strokeRate: 0,
    submersion: 0,
    effort: 0,
    swimTilt: 0,
    surge: 0,
    entryLift: 0,
    hangRelease: false,
    dwell: 0,
    diveAge: 0,
    diveDepth: 0,
    waterY: 0,
    swimTime: 0,
    dives: 0,
    strokes: 0,
    swam: 0,
    underTime: 0,
    returnFlow: 0,
    currentX: 0,
    currentZ: 0,
  })
}
export function dive(p, t) {
  if (p.diveAge < 0.32 && p.diving) return false
  p.diving = !p.diving
  p.diveAge = p.dwell = 0
  if (p.diving) {
    p.dives++
    p.diveDepth = min(1.36, p.depth - 0.53)
    p.vy = min(-1.92, p.vy)
    p.vx -= sin(p.heading) * 0.51
    p.vz -= cos(p.heading) * 0.51
    p.impact(p.x, p.z, t, 0.83)
  } else {
    p.vy = max(0.51, p.vy)
  }
  return true
}
// The two depths give a wader time to regain footing without toggling at
// every crest. Contact with the water is measured at the soles during a jump.
export function flotation(p, dt, time, level) {
  p.waterY = level
  if (!p.swimming && p.depth >= 1.285 && (!p.airborne || (p.vy <= 0 && p.depth - p.lift > 1.06))) {
    // Keep the hips at the airborne height until buoyancy takes the
    // load. Clearing lift here used to pop a leaper down to the bed.
    p.entryLift = p.lift
    // On a low branch the eyes can already be at or below the water
    // line. Let that submerged head rise under buoyancy, not the
    // dry-eye constraint intended for settled surface swimming.
    if (p.hangRelease && p.y < level + 0.092)
      p.submersion = Math.max(0.0001, smooth(-0.11, 0.38, level - p.y))
    const entry = p.airborne ? smooth(1.2, 5.5, -p.vy) : 0
    p.swimming = true
    p.airborne = false
    p.vy = clamp(p.vy, -1.38, 0.35)
    p.lift = 0
    p.impact(p.x, p.z, time, 0.58 + 0.42 * entry)
  } else if (p.swimming && p.depth < 1.05) {
    p.swimming = p.diving = false
    p.hangRelease = false
    p.entryLift = 0
    p.vy = 0
    p.landedAgo = 1
    p.diveDepth = 0
  }
  // Measure the rise of the water itself at the current position. A step
  // down off a shelf in still water must not register as a breaking wave.
  const wet = p.swimming || p.airborne || p.launchIn ? 0 : smooth(0.09, 0.75, p.depth)
  const rise = wet ? level - p.surface(p.x, p.z, time - 0.15) : 0
  const brace = wet * max(smooth(0.015, 0.12, rise), smooth(0.22, 0.86, hypot(p.currentX, p.currentZ)))
  p.surge += (brace - p.surge) * (1 - exp(-dt * (brace > p.surge ? 12 : 4)))
  if (!p.swimming) p.submersion = max(0, p.submersion - 4 * dt)
  p.swimBlend += ((p.swimming ? 1 : 0) - p.swimBlend) * (1 - exp(-dt * 6.2))
  if (p.swimming && p.swimBlend > 0.98) p.hangRelease = false
  if (p.swimBlend < 0.0001) {
    p.entryLift = 0
    p.swimBlend = p.swimTilt = p.effort = p.strokeRate = 0
    p.stroke = 0
  }
}
// Quadratic drag, a pulsed propulsive stroke and a small wave orbital
// velocity. The return flow strengthens on the open side of the finite cove.
export function propulsion(p, forward, side, fast, dt, time) {
  const effort = min(1, hypot(forward, side))
  p.effort += (effort - p.effort) * (1 - exp(-dt * 4.1))
  // Treading has its own scull. A stroke starts with a pull and
  // pauses as the feet drop underneath the swimmer at rest.
  p.strokeRate = smooth(0.012, 0.28, p.effort) * (0.38 + p.effort * (fast ? 0.43 : 0.245))
  const old = p.stroke
  p.stroke += dt * p.strokeRate
  const pull = drive(p.stroke % 1)
  const speed = (fast ? 1.89 : 1.26) * (p.diving ? 1.09 : 1)
  const multiplier = (speed * pull) / max(1, hypot(forward, side))
  const f = forward * multiplier * (p.diving ? max(0.32, cos(p.pitch)) : 1)
  // Direct most of the thrust along the shoulders during a rapid turn.
  // Retain a small steering component for an immediate response to input.
  const wanted = p.yaw + Math.atan2(-side, forward)
  const angle = wanted - p.heading
  const heading = p.heading + 0.25 * Math.atan2(sin(angle), cos(angle))
  const thrust = hypot(side * multiplier, f)
  // The cove's return current would pin a swimmer against the new wall.
  // Keep the orbital velocity and give this coast its own offshore margin.
  let edge = 1
  if (p.x > 474) {
    const d = p.x - cliffX(p.z)
    edge -= smooth(0, 4, d) * (1 - smooth(110, 145, d)) *
      smooth(-210, -176, p.z) * (1 - smooth(261, 300, p.z))
  }
  const refuge = edge * smooth(30, 44, -p.z)
  p.returnFlow = refuge
  const tx = -sin(heading) * thrust + p.currentX - Math.sign(p.x) * 2.38 * edge * smooth(54, 69, abs(p.x))
  const tz = -cos(heading) * thrust + p.currentZ + 2.41 * (refuge - edge * smooth(79, 94, p.z))
  const drag = 1 - exp(-dt * (1.36 + 1.29 * hypot(p.vx - p.currentX, p.vz - p.currentZ) + 1.3 * effort))
  p.vx += (tx - p.vx) * drag
  p.vz += (tz - p.vz) * drag
  // Count the pair once. Both hands disturb the same patch of water
  // together, ahead of the shoulder line rather than at alternating hips.
  if (Math.floor(old - catchPhase) !== Math.floor(p.stroke - catchPhase) && p.effort > 0.18) {
    p.strokes++
    if (!p.diving && p.y > p.waterY - 0.08) {
      const h = p.heading,
        right = cos(h),
        lateral = sin(h)
      const reach = 0.24 + 0.46 * p.effort,
        span = 0.31 + 0.23 * p.effort
      const power = 0.082 + 0.175 * p.effort
      const x = p.x - reach * lateral,
        z = p.z - reach * right
      p.impact(x - span * right, z + span * lateral, time, power)
      p.impact(x + span * right, z - span * lateral, time, power)
    }
  }
}
// Integrate the eye in world space. The submerged fraction provides a
// restoring force near equilibrium, then saturates when fully immersed.
export function buoyancy(p, bed, travel, forward, dt, time) {
  p.swimTime += dt
  p.swam += travel
  p.diveAge += dt
  const level = p.waterY
  const below = level - p.y
  if (below > 0) p.underTime += dt
  if (p.diving) {
    p.dwell = p.effort < 0.12 ? p.dwell + dt : 0
    p.diveDepth = clamp(p.diveDepth - 1.43 * dt * forward * sin(p.pitch), 0, min(6.4, p.depth - 0.5))
    if (p.dwell > 3.2 || p.diveDepth < 0.12 || p.depth < 1.16) p.diving = false
  }
  const waterline = 0.221 - 0.041 * p.effort + 0.023 * sin((p.stroke - 0.09) * cycle) * p.effort
  const error = level + (p.diving ? -p.diveDepth : waterline) - p.y
  const force = clamp(error * (p.diving ? 10.5 : 26), -6.6, 6.1)
  const damping = (p.diving ? 3.65 : 5.05) + 0.64 * abs(p.vy)
  p.vy += dt * (force - damping * p.vy)
  p.y += p.vy * dt
  if (p.y < bed + 0.48) {
    p.y = bed + 0.48
    p.vy = max(0, p.vy)
  }
  // Damping can lag a steep crest. Keep the eye dry until an explicit
  // dive, without snapping it back up when surfacing from depth.
  if (p.diving || p.submersion > 0) {
    p.submersion = smooth(-0.11, 0.38, level - p.y)
    if (p.diving) p.submersion = max(p.submersion, 0.0001)
  }
  if (!p.diving && !p.submersion) p.y = max(p.y, level + 0.092)
  if (below > 0 && p.y >= level) p.impact(p.x, p.z, time, 0.44)
  const angle = p.diving
    ? -1.51 + clamp(p.vy * 0.475, -0.55, 0.54)
    : -0.33 - 1.05 * smooth(0.015, 0.78, p.effort) * smooth(1.07, 1.32, p.depth)
  p.swimTilt += (angle - p.swimTilt) * (1 - exp(-dt * 4.9))
  p.lift = p.landing = 0
}
