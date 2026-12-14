import { clamp, smooth } from './coast.js'
const { sin, cos, abs, hypot, exp, min, max } = Math
const cycle = Math.PI * 2
export function resetSwimming(p) {
  Object.assign(p, {
    wake: [],
    lastWake: -10,
    swimming: false,
    diving: false,
    swimBlend: 0,
    stroke: 0,
    effort: 0,
    swimTilt: 0,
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
    p.swimming = true
    p.airborne = false
    p.vy = clamp(p.vy, -1.38, 0.35)
    p.lift = 0
    p.impact(p.x, p.z, time, 0.58)
  } else if (p.swimming && p.depth < 1.05) {
    p.swimming = p.diving = false
    p.vy = 0
    p.landedAgo = 1
    p.diveDepth = 0
  }
  p.swimBlend += ((p.swimming ? 1 : 0) - p.swimBlend) * (1 - exp(-dt * 6.2))
  if (p.swimBlend < 0.0001) p.swimBlend = 0
}
// Quadratic drag, a pulsed propulsive stroke and a small wave orbital
// velocity. The return flow strengthens on the open side of the finite cove.
export function propulsion(p, forward, side, fast, dt, time) {
  const effort = min(1, hypot(forward, side))
  p.effort += (effort - p.effort) * (1 - exp(-dt * 4.1))
  const rate = 0.38 + p.effort * (fast ? 0.59 : 0.36)
  const old = p.stroke
  p.stroke += dt * rate
  const pull = 1 + 0.32 * sin(cycle * p.stroke - 0.7)
  const speed = (fast ? 1.89 : 1.26) * (p.diving ? 1.09 : 1)
  const multiplier = (speed * pull) / max(1, hypot(forward, side))
  const f = forward * multiplier * (p.diving ? max(0.32, cos(p.pitch)) : 1)
  const c = cos(p.yaw),
    s = sin(p.yaw)
  const drift = 0.041 * sin(0.86 * time + 0.3 * p.x) + 0.45 * p.waterY
  const refuge = smooth(30, 44, -p.z)
  p.returnFlow = refuge
  const tx =
    c * side * multiplier -
    s * f +
    0.025 * cos(time * 0.57) -
    Math.sign(p.x) * 2.38 * smooth(13.5, 20, abs(p.x))
  const tz = -s * side * multiplier - c * f + drift + 2.41 * refuge
  const drag = 1 - exp(-dt * (1.36 + 1.29 * hypot(p.vx, p.vz) + 1.3 * effort))
  p.vx += (tx - p.vx) * drag
  p.vz += (tz - p.vz) * drag
  if (Math.floor(old * 2) !== Math.floor(p.stroke * 2) && !p.diving && p.y > p.waterY - 0.08) {
    const side = Math.floor(p.stroke * 2) % 2 ? -1 : 1,
      h = p.heading
    const x = p.x + side * 0.39 * cos(h) - 0.12 * sin(h),
      z = p.z - side * 0.39 * sin(h) - 0.12 * cos(h)
    p.impact(x, z, time, 0.14 + 0.32 * p.effort)
    p.strokes++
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
  const waterline = 0.221 - 0.067 * p.effort + 0.024 * sin(p.stroke * cycle)
  const error = level + (p.diving ? -p.diveDepth : waterline) - p.y
  const force = clamp(error * (p.diving ? 10.5 : 26), -6.6, 6.1)
  const damping = (p.diving ? 3.65 : 5.05) + 0.64 * abs(p.vy)
  p.vy += dt * (force - damping * p.vy)
  p.y += p.vy * dt
  if (p.y < bed + 0.48) {
    p.y = bed + 0.48
    p.vy = max(0, p.vy)
  }
  if (below > 0 && p.y >= level) p.impact(p.x, p.z, time, 0.44)
  if (time - p.lastWake > 0.148 && p.y > level - 0.15 && p.effort > 0.05) {
    const back = 0.52 * p.effort
    p.wake.push([
      p.x + sin(p.heading) * back,
      p.z + cos(p.heading) * back,
      time,
      p.effort * (0.69 + 0.27 * sin(cycle * p.stroke)),
    ])
    if (p.wake.length > 12) p.wake.shift()
    p.lastWake = time
  }
  const angle = p.diving ? -1.51 + clamp(p.vy * 0.475, -0.55, 0.54) : -0.33 - 1.01 * p.effort
  p.swimTilt += (angle - p.swimTilt) * (1 - exp(-dt * 4.9))
  p.lift = p.landing = 0
}
