import { pathBlocked } from './bird-clearance.js'
import { clamp, smooth } from './coast.js'
import { angle, distance, heading } from './grackle-flight.js'
import { Euler, Vector3 } from 'three'
import { canopyReach } from './canopy-bird-pose.js'

const { sin, cos, PI, hypot, min, max, abs } = Math
const point = (b) => ({ x: b.x, y: b.y, z: b.z })
const turn = (a, b, limit) => a + clamp(angle(a, b), -limit, limit)

// Both the clearance survey and the live pose follow the same curve.
// For a sally, sweep a loop with the insect on the far side of the arc.
// Its tangent stays nonzero through the grab and the inside wing dips.
function sample(f, u, p) {
  const a = f.from, b = f.to, arc = sin(PI * u)
  // A different eating perch only affects the return. Preserve the
  // outward tangent and the exact interception point at mid-flight.
  const grip = f.hunt ? smooth(0.5, 1, u) : u
  const forward = f.hunt ? arc * f.span : 0
  const side = f.hunt ? sin(2 * PI * u) * f.bend : arc * f.bend
  p.x = a.x + (b.x - a.x) * grip + forward * f.dx + side * f.dz
  p.z = a.z + (b.z - a.z) * grip + forward * f.dz - side * f.dx
  p.y = a.y + (b.y - a.y) * grip + f.rise * (f.hop ? 4 * u * (1 - u) : arc)
  return p
}

function clear(f, habitat, mate, player) {
  const count = Math.ceil((f.length + (f.hunt ? 3 * f.span : 2 * abs(f.bend))) / 0.19)
  const p = {}
  for (let i = 1; i < count; i++) {
    sample(f, i / count, p)
    if (!habitat.clear(p.x, p.y, p.z, 0.12)) return false
    if (p.y < player.y + 0.5 && distance(p, player) < 0.8) return false
    if (abs(p.y - mate.y) < 0.28 && distance(p, mate) < 0.36) return false
  }
  return true
}

// Look for a covered landing on the exit side of the loop. Keep the
// old grip if the branch or its approach has become unsafe.
function eatingPerch(f, habitat, mate, player, bird) {
  let best, score = -Infinity
  for (const p of bird.sites ?? habitat.trogon) {
    const dx = p.x - f.from.x, dz = p.z - f.from.z
    const across = dx * f.dz - dz * f.dx
    if (across * f.bend >= 0 || abs(across) > 2.6 || abs(across) < 0.25 ||
        abs(dx * f.dx + dz * f.dz) > 1.1 || abs(p.y - f.from.y) > 0.85 ||
        distance(p, player) < 5 || distance(p, mate) < 0.6 ||
        distance(p, mate.flight?.to ?? mate.site) < 0.6) continue
    if (bird.reserved?.(p) || bird.senses?.crowding(p.x, p.y, p.z, 0.65) > 0) continue
    const value = p.cover - abs(abs(across) - 1.3)
    if (value > score) {
      best = p
      score = value
    }
  }
  if (!best) return
  const to = f.to
  f.to = best
  f.length = hypot(distance(f.from, best), f.from.y - best.y)
  if (!clear(f, habitat, mate, player)) {
    f.to = to
    f.length = 0
  }
}

export function excursion(b, to, t, habitat, mate, player, hunt = false) {
  const flat = distance(b, to)
  const length = hypot(flat, b.y - to.y)
  const hop = !hunt && !b.air && b.small && b.site.twig && b.site.twig === to.twig &&
    length < 0.65 && abs(b.y - to.y) < 0.28
  const yaw = hunt ? b.yaw + (b.rand() - 0.5) * 1.4 : heading(b, to)
  // Tanagers flutter up from the branch, rather than making a long
  // trogon pursuit. Keep the bill on the measured interception tick.
  const span = !hunt ? flat : b.small ? 0.42 + 0.71 * b.rand() : 1.6 + b.rand() * 2.1
  const lift = hop ? 0.053 + 0.11 * length : min(1.7, 0.12 + 0.09 * span)
  const sign = b.rand() < 0.5 ? -1 : 1
  const f = {
    from: point(b), to, length, hop, hunt, span, yaw, airborne: b.air > 0,
    dx: sin(yaw), dz: cos(yaw), rise: hunt ? 0.28 + b.rand() * 0.82 : lift,
    launch: t + (b.air ? 0 : hunt ? 29 / 60 : hop ? 0.07 : 0.14),
  }
  // Give a hunting bird a chance on either side of its branch. For
  // longer crossings try a wider detour before giving up a destination.
  for (const offset of hunt ? [0.32, -0.32] : hop ? [0] : [0.075, -0.09, 0, 0.23, -0.23]) {
    f.bend = sign * min(5, span) * offset * (hunt ? 1 : min(3.5, 1 + span / 13))
    if (!clear(f, habitat, mate, player)) continue
    if (hunt && !b.small) eatingPerch(f, habitat, mate, player, b)
    const speed = b.small ? 8.8 : 7.6
    const travel = (length + abs(f.bend) * 0.6) / speed
    // A short branch hop is ballistic. Flapping flights accelerate from
    // rest, then flare before closing the feet around the new support.
    // A whole number of 60 Hz ticks per half-loop puts the bill at
    // the insect on a real tick, even when rendering at a different rate.
    f.duration = hunt ? Math.round(30 * (0.49 + 0.32 * span + f.length / speed)) / 30
      : hop ? Math.sqrt(8 * lift / 9.81)
      : 0.19 + travel + min(0.15, travel * 0.29)
    f.end = f.launch + f.duration
    if (intercepted(b, f, t, player, f.end - t)) {
      f.to = to
      f.length = length
      continue
    }
    if (hunt) {
      f.grabYaw = yaw - Math.sign(f.bend) * PI / 2
      f.grabBank = Math.sign(f.bend) * 0.27
      const bill = canopyReach(b.species, 1, new Vector3())
        .applyEuler(new Euler(0, f.grabYaw, f.grabBank, 'YXZ'))
      f.prey = sample(f, 0.5, new Vector3()).add(bill)
    }
    return f
  }
  return null
}

function progress(f, elapsed) {
  if (f.hop) return clamp(elapsed / f.duration)
  const up = f.airborne ? 0 : min(0.18, f.duration * 0.35)
  const down = f.hunt ? up : min(0.26, f.duration * 0.4)
  const braking = max(0, elapsed - f.duration + down)
  const s = elapsed < up ? elapsed ** 2 / (2 * up) : elapsed - up * 0.5
  return clamp((s - braking ** 2 / (2 * down)) / (f.duration - (up + down) * 0.5))
}

// Include the delay before toe-off, the pursuit loop and the final
// deceleration. Uniform curve parameters do not give uniform travel time.
export function intercepted(b, f, t, player, span = 0.55) {
  return pathBlocked(b, player, min(span, f.end - t), lead =>
    sample(f, progress(f, max(0, t + lead - f.launch)), {}))
}

export function fly(b, t, dt) {
  const f = b.flight
  const elapsed = clamp(t - f.launch, 0, f.duration)
  const progressNow = progress(f, elapsed)
  const u = f.hunt && abs(progressNow - 0.5) < 1e-6 ? 0.5 : progressNow
  const remaining = f.end - t
  const push = f.airborne ? 1 : smooth(f.launch - (f.hop ? 0.07 : 0.12), f.launch, t)
  const lift = f.airborne ? 1 : smooth(0, min(0.13, 0.33 * f.duration), elapsed)
  const flare = smooth(min(0.22, f.duration * 0.36), 0, remaining)
  const oldYaw = b.yaw
  const ahead = sample(f, min(1, u + 0.015), f.ahead ??= {})
  sample(f, u, b)
  const headingNow = heading(b, ahead)
  const landing = smooth(min(0.28, f.duration * 0.45), 0, remaining)
  const turnTo = headingNow + angle(headingNow, f.to.yaw) * landing
  b.yaw = turn(oldYaw, turnTo, dt * (f.hop ? 23 : 16))
  b.air = lift * (1 - flare)
  b.crouch = push * (1 - lift) * 0.86
  if (f.hunt && t < f.launch) {
    b.aim = smooth(f.launch - 0.48, f.launch - 0.24, t) * (1 - push)
    b.look += (angle(b.yaw, f.yaw) - b.look) * min(1, dt * 18)
    b.nod += (-Math.atan2(f.rise, f.span) * (1 - push) - b.nod) * min(1, dt * 17)
  } else {
    b.aim = 0
    b.look *= 1 - push
    b.nod *= 1 - push
  }
  b.open = f.hop ? b.air * 0.086 : (f.airborne ? 1 : smooth(-0.049, 0.078, t - f.launch))
    * smooth(0, 0.102, remaining)
  const glide = !f.hunt && f.duration > 1.15 && f.to.y <= f.from.y + 1
    ? smooth(0.18, 0.36, u) * smooth(0.82, 0.58, u) : 0
  const fold = glide * (b.small ? 0.87 : 0.31)
  b.open *= 1 - fold
  b.phase += dt * 2 * PI * (b.small ? 11.9 : 7.5) * (1 - fold) * (1 + 0.14 * flare)
  const climb = Math.atan2(b.y - ahead.y, max(0.001, distance(b, ahead)))
  b.pitch = (clamp(climb, -0.61, 0.55) * 0.73 - 0.37 * flare) * b.air
  const bank = clamp(angle(b.yaw, oldYaw) * 3.5, -0.64, 0.64)
  b.bank += (bank * b.air - b.bank) * min(1, dt * 18)
  if (f.hunt) {
    b.feed = smooth(0.38, 0.495, u) * smooth(0.66, 0.5, u)
    const lock = smooth(0.055, 0, abs(u - 0.5))
    b.yaw += angle(b.yaw, f.grabYaw) * lock
    b.pitch *= 1 - lock
    b.bank += (f.grabBank - b.bank) * lock
    if (u < 0.5) {
      const target = f.prey
      const flutter = smooth(0.5, 0.28, u)
      b.insect.x = target.x + 0.061 * flutter * sin(17 * t)
      b.insect.y = target.y + 0.045 * flutter * cos(26 * t)
    } else if (!b.carry) {
      b.carry = 'insect'
      b.insect = null
      b.events.strikes++
      b.senses?.feed()
    }
  } else b.feed *= 1 - push
}
