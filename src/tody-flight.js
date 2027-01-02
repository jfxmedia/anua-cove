import { clamp, smooth } from './coast.js'
import { angle, heading, supportAt } from './grackle-flight.js'
import { pathBlocked } from './bird-clearance.js'

export const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)

export function clear(h, x, y, z, t) {
  return !h.blocked?.(x, y + 0.03, z) &&
    (h.aboveSurface?.(x, y, z) || y > h.surface(x, z) + 0.035) &&
    (!h.canopy || h.canopy.clearance(x, y + 0.04, z, t, null, 0.076) >= 0.076)
}

// For the shortest gaps the legs do the work. Keep lateral hops face-on
// to the branch. Flights bank into a shallow bend and brake onto the
// moving leaf. Use the same curve for clearance and for the foot pose.
export function trajectory(b, to, t, hop, flee) {
  const p = supportAt(to, t), length = gap(b, p)
  const duration = hop ? 0.117 + 0.23 * length :
    0.16 + length / (flee ? 6.6 : 5.1) + 0.044 * Math.max(0, p.y - b.y)
  const yaw = heading(b, p)
  const bend = hop ? 0 : (b.rand() - 0.5) * Math.min(0.68, length * 0.25)
  const rise = hop ? 9.81 * duration ** 2 / 8 : Math.min(0.38, 0.064 + 0.074 * length)
  return { x: b.x, y: b.y, z: b.z, start: t, end: t + duration, duration, length,
    lift: b.air, spread: b.open, to, hop, rise, bend, dx: Math.cos(yaw) * bend, dz: -Math.sin(yaw) * bend }
}

function point(f, t) {
  const p = supportAt(f.to, t)
  const u = clamp((t - f.start) / f.duration)
  const arc = 4 * u * (1 - u)
  const v = f.hop ? u : u + arc * (u - 0.3) * 0.24
  return {
    x: f.x + (p.x - f.x) * v + f.dx * arc,
    y: f.y + (p.y - f.y) * v + f.rise * arc,
    z: f.z + (p.z - f.z) * v + f.dz * arc,
  }
}

export function blocked(b, f, mate, h, player, t, planning) {
  const span = planning ? f.duration : Math.min(0.42, f.end - t)
  if (pathBlocked(b, player, span, lead => point(f, t + lead))) return true
  if (h.largeAnimals) for (const actor of h.largeAnimals)
    if (pathBlocked(b, actor, span, lead => point(f, t + lead))) return true
  let body = { x: b.x, y: b.y + 0.035, z: b.z }
  const n = planning ? Math.ceil(f.length / 0.11) + 1 : 1
  for (let i = 1; i <= n; i++) {
    const at = planning ? t + span * i / n : Math.min(t + 1 / 60, f.end)
    const p = point(f, at)
    const other = mate.flight ? point(mate.flight, at) : mate
    if (gap(other, p) < 0.18 || !clear(h, p.x, p.y, p.z, at)) return true
    p.y += 0.035
    if (h.crossesLeaf?.(body, p, at)) return true
    body = p
  }
  return false
}

export function turn(b, yaw, dt) {
  b.yaw += clamp(angle(b.yaw, yaw), -dt * 22, dt * 22)
}

export function advance(b, t, dt) {
  const f = b.flight, u = clamp((t - f.start) / f.duration)
  const p = point(f, t)
  const lift = (f.lift + (1 - f.lift) * smooth(0, 0.18, u)) * smooth(1, 0.8, u)
  const braking = smooth(0.62, 0.98, u)
  const support = supportAt(f.to, t)
  const course = f.hop ? b.yaw : heading(b, p)
  const yaw = support.yaw + (Math.cos(support.yaw - course) < 0 ? Math.PI : 0)
  turn(b, course + angle(course, yaw) * braking, dt)
  b.pitch = f.hop ? 0 : lift * (0.18 * (2 * u - 1) - 0.42 * braking -
    0.73 * Math.atan2(p.y - b.y, Math.hypot(p.x - b.x, p.z - b.z)))
  b.bank = lift * f.bend * 1.3
  b.support = u > 0.5 ? support : b.support
  b.air = lift
  b.open = f.hop ? lift * 0.31 * smooth(0.17, 0.36, f.length) :
    (f.spread + (1 - f.spread) * smooth(0, 0.11, u)) * smooth(1, 0.91, u)
  b.phase += dt * 2 * Math.PI * (12.4 + 2.4 * braking + 0.6 * b.id)
  b.crouch = smooth(0.82, 1, u) * 0.68
  b.look *= 0.67
  b.nod *= 0.67
  Object.assign(b, p)
}
