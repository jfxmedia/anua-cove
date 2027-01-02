import { pathBlocked } from './bird-clearance.js'
import { clamp, smooth } from './coast.js'
import { steer, threadCanopy, closeWings, watchAhead } from './grackle-gaps.js'
import { landingResponse, landingSpace } from './grackle-landing.js'
import { exposed, beachDistance } from './grackle-day.js'
import { flightConflict } from './grackle-social.js'
import { constrainRange } from './grackle-range.js'

const mix = (a, b, t) => a + (b - a) * t
const perch = (site) => site?.type === 'branch' || site?.type === 'palm'
export const angle = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a))
export const heading = (a, b) => Math.atan2(b.x - a.x, b.z - a.z)
export const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
export const inCove = (x, z, margin = 0) => Math.hypot(x + 4.25, z - 2.25) <= 6.8 - margin
export const supportAt = (site, t) => (site.sample ? site.sample(t) : site)

// A cubic lets a bird bank one way on departure and the other on approach.
// Keep the convex hull inside the selected habitat, including on detours.
function bend(from, to, part, offset, side, radius) {
  const x = mix(from.x, to.x, part) + offset * Math.cos(side)
  const z = mix(from.z, to.z, part) - offset * Math.sin(side)
  return controlPoint(x, z, radius)
}

function controlPoint(x, z, radius) {
  if (radius > 6.7) ({ x, z } = constrainRange(x, z))
  const k = radius / Math.max(radius, Math.hypot(x + 4.25, z - 2.25))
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
function outsideCrown(p, site, radius) {
  if (!site?.crown) return
  const { x, z } = site.crown
  const dx = site.x - x,
    dz = site.z - z
  const dot = (p.x - site.x) * dx + (p.z - site.z) * dz
  if (dot >= 0) return
  const shift = -dot / Math.max(0.01, dx * dx + dz * dz)
  Object.assign(p, controlPoint(p.x + shift * dx, p.z + shift * dz, radius))
}

// On escape the direct line to a high palm can still pass through the
// walker before the bird gains height. Try both shoulders, keeping the
// first curve when it already has room.
function clearWalker(from, a, b, to, player, bearing, radius) {
  if (!player) return
  const ceiling = player.y ?? 2
  if (Math.min(from.y, to.y) > ceiling + 0.4) return
  const room = Math.min(0.95, 0.98 * distance(from, player))
  let best = -1
  for (const offset of [0, 1.85, -1.85, 3, -3]) {
    const start = offset ? bend(from, to, 0.19, offset, bearing, radius) : a
    const end = offset ? bend(from, to, 0.71, offset * 0.66, bearing, radius) : b
    if (offset) outsideCrown(end, to, radius)
    let gap = Infinity
    for (let i = 1; i < 32; i++) {
      const s = i / 32
      if (mix(from.y, to.y, s) <= ceiling + 0.55)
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

// Integrate a short acceleration from toe-off and a flare to rest. Long
// crossings spend the extra time at cruise instead of accelerating throughout.
function progress(t, air, diverted) {
  const launch = Math.min(0.42, air * 0.4)
  const flare = Math.min(0.48, air * 0.45)
  const ramp = diverted ? 0 : 0.32
  const advance = t - ramp * launch + (ramp * Math.max(0, launch - t) ** 2) / launch
  const slow = (0.5 * Math.max(0, flare - (air - t)) ** 2) / flare
  return clamp((advance - slow) / (air - ramp * launch - 0.5 * flare))
}

function bout(start, end, coast) {
  const half = (end - start) / 2
  return { start, end, half, coast: Math.min(half * 0.43, coast) }
}

// A steep descent needs only one brief tuck. On level crossings vary
// the burst lengths and time spent folded, leaving room to launch and flare.
function bouts(air, d, climb, rate, random) {
  if (climb >= Math.max(1.4, 0.11 * d)) return []
  const span = climb < -0.45 * d ? Math.min(0.74, air - 0.28) : air - 0.28
  const count = Math.max(1, Math.round(span / (0.65 + random() * 0.16)))
  const period = span / count
  const first = 0.1 + (air - 0.28 - span) / 2
  const cycles = []
  let start = first
  for (let i = 1; i <= count; i++) {
    const jitter = i === count ? 0 : 0.07 * Math.sin(rate + i * 2.1)
    const end = first + (i + jitter) * period
    cycles.push(bout(start, end, 0.126 + 0.023 * Math.sin(rate + (i - 1) * 2.4)))
    start = end
  }
  return cycles
}

// Each powered bout arrests the previous descent and builds upward speed.
// Once the wings fold, momentum carries the bird over the crest. Match
// height and velocity at each handoff and leave both contact poses untouched.
function boundAt(f, t) {
  const cycle = f.cycles.find((c) => t >= c.start && t < c.end)
  if (!cycle) return { lift: 0, fold: 0 }
  const { start, half, coast } = cycle
  const offset = Math.abs(t - start - half)
  const gravity = 8.8
  const lift =
    offset <= coast
      ? 0.5 * gravity * (half * coast - offset ** 2)
      : (0.5 * gravity * coast * (half - offset) ** 2) / (half - coast)
  const fold = 1 - smooth(coast - 0.055, coast + 0.035, offset)
  return { lift, fold }
}

// Use the same trajectory for anticipation, encounters and the animated
// root. The only extra motion during rendering is the 4 mm stroke heave.
export function positionAt(f, age, time = f.start + age) {
  const { from, to, push, a, b, air } = f
  const elapsed = clamp(age - push, 0, air)
  const s = progress(elapsed, air, f.diverted)
  let start = from
  if (f.source?.sample && elapsed < 0.14) {
    const q = f.source.sample(time)
    const k = smooth(0, 0.14, elapsed)
    start = { x: mix(q.x, from.x, k), y: mix(q.y, from.y, k), z: mix(q.z, from.z, k) }
  }
  const target = supportAt(to, time)
  const p = route(start, a, b, target, s)
  // A small push off the support precedes the descent. Ease back up under
  // the next perch before the final flare, carrying the flap/coast motion
  // over the whole curve. The dip vanishes at takeoff and touchdown.
  const arc = Math.sin(Math.PI * s)
  const lift = f.sag ? arc * (0.11 * (1 - arc) - f.sag * arc) : arc * f.rise
  p.y = mix(start.y, target.y, s) + lift + boundAt(f, elapsed).lift
  // Clear the lip of a rib before setting the feet down. Do the reverse
  // on launch so even a steep descent starts with a push above the blade.
  if (f.canopy) {
    const left = f.air - elapsed
    // Flare above the raised edge of a twisting coconut blade. Keep
    // space for the last full stroke before folding onto the grip.
    if (f.to.type === 'palm')
      p.y += 0.32 * smooth(0, 0.19, left) * (1 - smooth(0.31, 0.6, left)) * smooth(0, 0.18, elapsed)
    if (f.source?.type === 'palm')
      p.y += 0.18 * smooth(0, 0.13, elapsed) * (1 - smooth(0.19, 0.43, elapsed)) * smooth(0, 0.18, left)
  }
  steer(f, age, p)
  return p
}

function obstructed(f, habitat, samples) {
  const moving = f.to.sample || f.source?.sample
  if (!habitat.blocked && !moving) return false
  for (let i = 1; i < samples; i++) {
    const { x, y, z } = positionAt(f, f.push + (f.air * i) / samples)
    if (habitat.blocked?.(x, y + 0.08, z) || (moving && habitat.surface(x, z) > y + 0.004)) return true
  }
  return false
}

function clearRoute(bird, f, samples, walker, emergency) {
  const clear = bird.habitat.canopy
    ? threadCanopy(f, bird.habitat, positionAt)
    : !obstructed(f, bird.habitat, samples)
  if (!clear || flightConflict(bird, f, positionAt)) return false
  if (!emergency && lowPass(bird, f)) return false
  return !pathBlocked(f.from, walker, f.duration, (age) => positionAt(f, age))
}

// A pair of distant supports can still put a low crossing right in a
// walker's face. Check the actual bends, climb and descent. Allow escape
// from within the margin and high flights over an occupied beach.
export function lowPass(b, f, start = f.push, end = f.duration) {
  if (!b.habitat.range || !b.visitors?.length) return false
  for (const visitor of b.visitors) {
    const separation = distance(b.position, visitor)
    const radius = Math.min(0.85 * beachDistance, Math.max(0.4, separation - 0.45))
    for (let age = start; age < end; age += 0.07) {
      const p = positionAt(f, age)
      const limit = radius * exposed(p, visitor)
      if (!limit) continue
      const ahead = Math.min(1.3, age - start)
      const x = visitor.x + (visitor.vx || 0) * ahead
      const z = visitor.z + (visitor.vz || 0) * ahead
      if (Math.hypot(p.x - x, p.z - z) < limit) return true
    }
  }
  return false
}

export function planFlight(bird, to, player, diverted = false, emergency = false) {
  const from = { ...bird.position },
    d = distance(from, to)
  const climb = to.y - from.y,
    bearing = heading(from, to)
  const random = bird.motion
  const sign = random() < 0.5 ? -1 : 1
  const width = Math.min(2.35, d * 0.34) * (0.38 + 0.62 * random())
  const approach = random() < 0.68 ? -0.75 : 0.75
  const effort = random()
  const arch = 0.39 + effort * 0.34 + Math.max(0, -climb) * 0.105
  // Descent and powered recovery after Wang et al. (zebra finches,
  // https://doi.org/10.1007/s42235-018-0041-9). Depth and slope limits
  // are tuned for this rig. Keep hops and evasive turns on powered arcs.
  const depth =
    !diverted && perch(bird.site) && perch(to) && d > 2.5
      ? Math.min(0.44, d * (0.044 + 0.012 * effort)) *
        smooth(2.5, 5, d) *
        (1 - smooth(0.06, 0.24, Math.abs(climb) / d))
      : 0
  const radius = (bird.habitat.range || 6.8) - 0.1
  const detour = sign * Math.min(3.6, d * 0.4)
  const bends = bird.habitat.blocked ? [0, -detour, detour] : [0]
  for (const offset of bends) {
    // Carry the incoming tangent into a go-around. The second control
    // still allows a turn to either side of an obstructing trunk.
    const lead = Math.min(d * 0.35, bird.speed * (emergency ? 0.09 : 0.48))
    const a = diverted
      ? controlPoint(from.x + Math.sin(bird.yaw) * lead, from.z + Math.cos(bird.yaw) * lead, radius)
      : bend(from, to, 0.28, offset || width * sign, bearing, radius)
    const b = bend(from, to, 0.7, offset || width * sign * approach, bearing, radius)
    // A dense fruiting branch can box in a bird after landing. Try the
    // bearing of its last clear approach in reverse; recheck it against
    // current wind, canopy, occupants and pedestrians like any other bend.
    const back = !offset && !diverted && bird.site?.type === 'branch' && bird.exit?.site === to
    if (back) {
      Object.assign(a, bird.exit.a)
      Object.assign(b, bird.exit.b)
    } else {
      outsideCrown(a, bird.site, radius)
      outsideCrown(b, to, radius)
    }
    clearWalker(from, a, b, to, player, bearing, radius)

    // Keep the same terrain margin for both shapes. The swoop's lower
    // bound is -sag * sin²; the push, flare and coasts only add height.
    const length = (distance(from, a) + distance(a, b) + distance(b, to) + d) * 0.5
    const samples = Math.max(24, Math.ceil(length * 14))
    let rise = back ? bird.exit.rise : arch
    let sag = depth
    for (let i = 1; i < samples; i++) {
      const s = smooth(0, 1, i / samples)
      const { x, z } = route(from, a, b, to, s)
      const baseline = mix(from.y, to.y, s)
      // The maximum possible sag is 0.44 m plus the 0.32 m arch margin.
      // A conservative 1.25 m gap above the full cell cannot affect either.
      if (bird.habitat.aboveSurface?.(x, baseline - 1.25, z)) continue
      const above = bird.habitat.surface(x, z) - baseline
      const arc = Math.sin(Math.PI * s)
      const required = above / arc + 0.32
      rise = Math.max(rise, required)
      if (sag > 0) sag = Math.min(sag, -required / arc)
      if (rise > 3.5) break
    }
    if (rise > 3.5) continue
    const cruise = 6.7 + random() + 1.7 * smooth(6, 15, d)
    // Tangents redirected around two crowns can make the middle of
    // the cubic much faster than its average. Limit that peak as well.
    const middle = 0.75 * Math.hypot(to.x - from.x + b.x - a.x, to.z - from.z + b.z - a.z)
    const duration = Math.max(
      middle / 11.5 + 0.45,
      0.69,
      length / cruise + 0.31 + 0.14 * smooth(6, 15, d),
      rise / 2.6 + 0.35,
      Math.abs(climb) / (climb > 0 ? 4.1 : 5.3) + 0.34,
    )
    // Allow a quick pivot before the feet leave the support on reversals.
    const turn = angle(bird.yaw, heading(from, a))
    const crouch = 0.065 + random() * 0.035
    const push = diverted ? 0 : Math.max(crouch, Math.abs(turn) / 15)
    const air = duration - crouch
    const rate = 8.1 + random() * 1.65
    const cycles = duration > 1 ? bouts(air, d, climb, rate, random) : []
    const f = {
      from,
      canopy: !!bird.habitat.canopy,
      start: bird.now ?? bird.time ?? 0,
      to,
      a,
      b,
      rise,
      air,
      rate,
      cycles,
      duration: air + push,
      diverted,
      source: bird.site,
      yaw: bird.yaw,
      turn,
      push,
      crouch,
      facing: 0,
      nextLook: 0,
    }
    // Gap search mutates its candidate. Never carry a failed swoop's
    // steering or wing folds onto the higher fallback.
    if (sag >= 0.025) {
      const swoop = { ...f, sag }
      // With only one coast, tuck on the way down and power through
      // the pull-up. A long folded crest here would erase the dip.
      if (cycles.length === 1) {
        const { start, half, coast } = cycles[0]
        swoop.cycles = [bout(start, start + half, coast)]
      }
      if (clearRoute(bird, swoop, samples, player, emergency)) return swoop
    }
    if (clearRoute(bird, f, samples, player, emergency)) return f
  }
  return null
}

export function rethinkGap(b, t) {
  if (!watchAhead(b, t, positionAt)) return false
  const next = { ...b.flight, gaps: b.flight.gaps?.slice() }
  if (!threadCanopy(next, b.habitat, positionAt, b.age)) return true
  const remainder = { duration: next.duration - b.age }
  if (
    flightConflict(b, remainder, (f, age) =>
      f === remainder ? positionAt(next, b.age + age) : positionAt(f, age),
    )
  )
    return true
  b.flight = next
  return false
}

export function fly(bird, dt, t) {
  const f = bird.flight
  const { from, to, a, duration, push } = f
  const target = supportAt(to, t)
  const p = bird.position
  const elapsed = clamp(bird.age - push, 0, f.air)
  const first = f.source?.sample && bird.age < push + 0.14 ? supportAt(f.source, t) : from
  f.grip = bird.age < push + 0.08 ? (f.source?.sample ? first : f.source) : target
  if (elapsed === 0 && f.diverted) return false
  if (elapsed === 0) {
    Object.assign(p, { x: first.x, y: first.y, z: first.z })
    bird.bound = closeWings(f, bird.age)
    bird.speed = 0
    bird.turnBy(angle(bird.yaw, f.yaw + f.turn * smooth(0, push, bird.age)))
    bird.headYaw = mix(bird.headYaw, clamp(angle(bird.yaw, heading(first, a)), -1, 1), 0.45)
    return false
  }

  const s = progress(elapsed, f.air, f.diverted)
  const q = positionAt(f, bird.age, t)
  const envelope = Math.sin(Math.PI * s)
  const remaining = duration - bird.age
  const brake = 1 - smooth(0.035, 0.26, remaining)
  bird.bound = Math.max(boundAt(f, elapsed).fold, closeWings(f, bird.age))
  if (remaining < 0.43 && f.landing === undefined) f.landing = landingResponse(bird, to, t + remaining)
  // A brief flurry as the feet reach forward, easing on the final stroke.
  // Keep the route and the existing clearance folds independent of beat rate.
  const flurry = (1 - smooth(0.26, 0.43, remaining)) * smooth(0, 0.1, remaining)
  const rate =
    f.rate +
    2.1 * (1 - smooth(0, 0.18, bird.age - push)) +
    0.65 * brake +
    (f.landing ? f.landing.rate - f.rate : 0.65) * flurry
  bird.phase += 2 * Math.PI * dt * rate * (1 - 0.95 * bird.bound)
  const heave = -0.004 * Math.sin(bird.phase) * (1 - bird.bound)
  const y = q.y + envelope * heave
  const step = distance(p, q)
  // Use the tangent for the head lead, not the wind velocity of the perch.
  const next = positionAt(f, Math.min(f.duration, bird.age + 0.125))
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
  if (remaining > 0) return false
  if (f.landing && !landingSpace(bird, to, t, f.landing.duration)) f.landing = null
  return true
}
