import { clamp, smooth } from './coast.js'

const mix = (a, b, t) => a + (b - a) * t
export const angle = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a))
export const heading = (a, b) => Math.atan2(b.x - a.x, b.z - a.z)
export const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
export const inCove = (x, z, margin = 0) => Math.hypot(x + 4.25, z - 2.25) <= 6.8 - margin
export const supportAt = (site, t) => (site.sample ? site.sample(t) : site)

// A cubic lets a bird bank one way on departure and the other on approach.
// Its convex hull stays on the beach even when the destination frond moves.
function bend(from, to, part, offset, side) {
  const x = mix(from.x, to.x, part) + offset * Math.cos(side)
  const z = mix(from.z, to.z, part) - offset * Math.sin(side)
  return controlPoint(x, z)
}

function controlPoint(x, z) {
  const k = 6.7 / Math.max(6.7, Math.hypot(x + 4.25, z - 2.25))
  return { x: -4.25 + k * (x + 4.25), z: 2.25 + k * (z - 2.25) }
}

function route(from, a, b, to, s) {
  const q = 1 - s
  const start = q * q * q,
    end = s * s * s,
    left = 3 * q * q * s,
    right = 3 * q * s * s
  return {
    x: start * from.x + left * a.x + right * b.x + end * to.x,
    z: start * from.z + left * a.z + right * b.z + end * to.z,
  }
}

// Approach the exposed side of the crown. Project the last control point
// outward to avoid flying through the fruit and trunk to reach the rib.
function outsideCrown(p, site) {
  if (!site?.crown) return
  const { x, z } = site.crown
  const dx = site.x - x,
    dz = site.z - z
  const dot = (p.x - site.x) * dx + (p.z - site.z) * dz
  if (dot >= 0) return
  const shift = -dot / Math.max(0.01, dx * dx + dz * dz)
  Object.assign(p, controlPoint(p.x + shift * dx, p.z + shift * dz))
}

// On escape the direct line to a high palm can still pass through the
// walker before the bird gains height. Try both shoulders, keeping the
// first curve when it already has room.
function clearWalker(from, a, b, to, player, bearing) {
  if (!player) return
  const ceiling = player.y ?? 2
  if (Math.min(from.y, to.y) > ceiling + 0.4) return
  const room = Math.min(0.82, 0.86 * distance(from, player))
  let best = -1
  for (const offset of [0, 1.85, -1.85, 3, -3]) {
    const start = offset ? bend(from, to, 0.19, offset, bearing) : a
    const end = offset ? bend(from, to, 0.71, offset * 0.66, bearing) : b
    if (offset) outsideCrown(end, to)
    let gap = Infinity
    for (let i = 1; i < 32; i++) {
      const s = i / 32
      if (mix(from.y, to.y, s) <= ceiling + 0.32)
        gap = Math.min(gap, distance(route(from, start, end, to, s), player))
    }
    if (gap > best) {
      best = gap
      Object.assign(a, start)
      Object.assign(b, end)
    }
    if (best >= room) break
  }
}

export function planFlight(bird, to, player) {
  const from = { ...bird.position },
    d = distance(from, to)
  const climb = to.y - from.y,
    bearing = heading(from, to)
  const random = bird.motion
  const sign = random() < 0.5 ? -1 : 1
  const width = Math.min(2.35, d * 0.34) * (0.38 + 0.62 * random())
  const a = bend(from, to, 0.28, width * sign, bearing)
  const b = bend(from, to, 0.7, width * sign * (random() < 0.68 ? -0.75 : 0.75), bearing)
  outsideCrown(a, bird.site)
  outsideCrown(b, to)
  clearWalker(from, a, b, to, player, bearing)

  // Only the extra arch is constrained, never the height of the destination.
  // A descending bird leaves its perch with a push and levels off near land.
  const arch = 0.39 + random() * 0.34 + Math.max(0, -climb) * 0.105
  let rise = arch
  const samples = Math.max(24, Math.ceil(d * 14))
  for (let i = 1; i < samples; i++) {
    const s = smooth(0, 1, i / samples)
    const { x, z } = route(from, a, b, to, s)
    const above = bird.habitat.surface(x, z) - mix(from.y, to.y, s)
    rise = Math.max(rise, above / Math.sin(Math.PI * s) + 0.32)
  }
  if (rise > 3.5) return null
  const length = (distance(from, a) + distance(a, b) + distance(b, to) + d) * 0.5
  const duration = Math.max(
    0.69,
    length / (6.7 + random()) + 0.31,
    rise / 2.6 + 0.35,
    Math.abs(climb) / (climb > 0 ? 4.1 : 5.3) + 0.34,
  )
  // Allow a quick pivot before the feet leave the support on reversals.
  const turn = angle(bird.yaw, heading(from, a))
  const crouch = 0.065 + random() * 0.035
  const push = Math.max(crouch, Math.abs(turn) / 15)
  return {
    from,
    to,
    a,
    b,
    rise,
    duration: duration + push - crouch,
    source: bird.site,
    yaw: bird.yaw,
    turn,
    push,
    crouch,
    rate: 8.1 + random() * 1.65,
    coast: duration > 1 && climb < 1.4 ? 0.41 + random() * 0.18 : 0,
    facing: 0,
    nextLook: 0,
  }
}

export function fly(bird, dt, t) {
  const f = bird.flight
  const { from, to, a, b, rise, duration, push } = f
  const target = supportAt(to, t)
  const p = bird.position
  const u = clamp((bird.age - push) / (duration - push))
  const first = f.source?.sample && bird.age < push + 0.14 ? supportAt(f.source, t) : from
  f.grip = bird.age < push + 0.08 ? (f.source?.sample ? first : f.source) : target
  if (u === 0) {
    Object.assign(p, { x: first.x, y: first.y, z: first.z })
    bird.speed = 0
    bird.turnBy(angle(bird.yaw, f.yaw + f.turn * smooth(0, push, bird.age)))
    bird.headYaw = mix(bird.headYaw, clamp(angle(bird.yaw, heading(first, a)), -1, 1), 0.45)
    return false
  }

  // Nonzero velocity at toe-off, then accelerate, coast and flare.
  const s = u * (0.46 + u * (2.08 - 1.54 * u))
  const start = f.source?.sample
    ? {
        x: mix(first.x, from.x, smooth(0, 0.14, bird.age - push)),
        y: mix(first.y, from.y, smooth(0, 0.14, bird.age - push)),
        z: mix(first.z, from.z, smooth(0, 0.14, bird.age - push)),
      }
    : from
  const q = route(start, a, b, target, s)
  const envelope = Math.sin(Math.PI * s)
  const remaining = duration - bird.age
  const brake = 1 - smooth(0.035, 0.26, remaining)
  // A short folded interval between powered bouts on level or downhill flights.
  bird.bound = f.coast ? 1 - smooth(0.035, 0.12, Math.abs(u - f.coast) * duration) : 0
  const rate = f.rate + 2.1 * (1 - smooth(0, 0.18, bird.age - push)) + 1.25 * brake
  bird.phase += 2 * Math.PI * dt * rate * (1 - 0.95 * bird.bound)
  const heave = 0.004 * Math.sin(bird.phase - 0.8) * (1 - bird.bound)
  const y = mix(start.y, target.y, s) + envelope * (rise + heave)
  const step = distance(p, q)
  // Use the tangent for the head lead, not the wind velocity of the perch.
  const next = route(start, a, b, target, Math.min(1, s + 0.08))
  let dir = step > 0.001 ? heading(p, q) : bird.yaw
  // Face the fruit when there is a raceme within reach. Give the bird
  // time to rotate across the branch even on a reversed approach.
  const align = to.fruit ? 0.51 : 0.32
  if (Number.isFinite(target.yaw) && remaining < align) {
    if (!f.facing) f.facing = to.fruit || Math.cos(dir - target.yaw) >= 0 ? 1 : -1
    const aligned = target.yaw + (f.facing < 0 ? Math.PI : 0)
    dir += angle(dir, aligned) * (1 - smooth(0.045, align, remaining))
  }
  const turn = angle(bird.yaw, dir)
  bird.turnBy(clamp(turn, -dt * 14, dt * 14))
  const ahead = angle(bird.yaw, heading(q, next))
  // Short glances into the next bend punctuate a steadier gaze as the
  // chest banks. Stay on the approach bearing during the flare.
  if (bird.age >= f.nextLook || Math.abs(bird.headYaw) > 0.9) {
    f.sight = bird.yaw + clamp(ahead, -0.86, 0.86)
    f.nextLook = bird.age + 0.08 + bird.gaze() * 0.075
  }
  const glance = clamp(angle(bird.yaw, f.sight), -0.95, 0.95) * (1 - brake)
  bird.headYaw = mix(bird.headYaw, glance, 0.79)
  // Lean into lateral acceleration, with a small lead from the upcoming curve.
  const lateral = (step / dt) * (clamp(turn, -0.24, 0.24) / dt)
  const bank = clamp(-Math.atan2(lateral, 9.81) - ahead * 0.38, -0.68, 0.68)
  bird.bank = mix(bird.bank, bank * (1 - brake), 0.24)
  const slope = clamp(-Math.atan2(y - p.y, Math.max(0.012, step)), -0.87, 0.48)
  bird.pitch = mix(bird.pitch, mix(slope, -0.36, brake), 0.24)
  bird.speed = step / dt
  Object.assign(p, { x: q.x, y, z: q.z })
  return u >= 1
}
