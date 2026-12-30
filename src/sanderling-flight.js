import { clamp, smooth } from './coast.js'
import { angle } from './grackle-flight.js'
import { highBeach } from './sanderling-shore.js'

// Check a possible route against the trajectories already chosen by
// earlier departures. A crossing is safe if the birds pass at different
// heights. Only run this small look-ahead when selecting a new flight.
function position(f, t, out) {
  const u = clamp((t - f.start) / f.duration)
  const s = smooth(0, 1, u)
  out.x = f.fromX + (f.x - f.fromX) * s
  out.z = f.fromZ + (f.z - f.fromZ) * s - 4 * s * (1 - s) * f.sweep
  out.y = f.fromY + (f.toY - f.fromY) * s + f.lift * 4 * u * (1 - u)
  return u
}

function crowded(route, birds, a, b) {
  for (const other of birds) {
    if (!other.arc) continue
    for (let j = 1; j <= 30; j++) {
      const t = route.start + route.duration * j / 30
      position(route, t, a)
      position(other.arc, t, b)
      if ((a.x - b.x) ** 2 + (a.z - b.z) ** 2 + 3 * (a.y - b.y) ** 2 < 0.30 ** 2)
        return true
    }
  }
  return false
}

// The feeding beach is narrow. A flushed bird can arc out over the water
// to pass an occupied stretch and fan out again on the next dry landing.
// Leave the buried sand and water samples in the same coordinate system.
export function flush(b, flock, shore, player, t, copied) {
  const { left, right } = shore
  const sign = b.x > player.x ? 1 : -1
  let best = -Infinity, landing
  const here = {}, there = {}
  for (let i = 0; i < 24; i++) {
    const x = left + (right - left) * (i + 0.18 + b.random() * 0.64) / 24
    const coast = shore.sample(x, 0, b.ahead)
    const z = clamp(coast.hazard + 0.46 + b.random() * 0.95, 0.5, highBeach - 0.1)
    const d = Math.hypot(x - b.x, z - b.z)
    if (d < 0.95 || shore.sample(x, z, b.ahead).depth > 0.004 || !flock.clear(x, z)) continue
    const room = Math.hypot(x - player.x - (player.vx || 0) * 0.6, z - player.z - (player.vz || 0) * 0.6)
    if (room < 1.65) continue
    let space = 1
    for (const other of flock.birds) {
      if (other === b) continue
      const p = other.arc ?? other
      space = Math.min(space, Math.hypot(p.x - x, p.z - z))
    }
    if (space < 0.39) continue
    const merit = Math.min(3.7, room) + space - Math.abs(d - 2.75) * 0.5 + 0.3 * Math.sign(x - b.x) * sign
    if (merit <= best) continue
    const route = {
      x, z, duration: 0.48 + d / 5.2, start: t,
      fromX: b.x, fromY: b.y, fromZ: b.z, toY: flock.bed(x, z),
      lift: 0.55 + b.random() * 0.63, sweep: 0.43 + b.random() * 0.96,
    }
    if (crowded(route, flock.birds, here, there)) continue
    landing = route
    best = merit
  }
  if (!landing) return false
  b.arc = landing
  b.feed = null
  b.state = 'flush'
  b.look = 0
  b.vx = b.vz = b.speed = 0
  b.events.flights++
  b.resume = t + landing.duration + 0.65 + b.random()
  b.nextFlight = t + landing.duration + 3.5
  b.callAt = t
  // A visible launch can trigger a nearby follower once. No relay back
  // from a follower, and each neighbor has its own reaction delay.
  if (!copied) {
    for (const p of flock.birds) {
      if (p === b || p.arc || p.nextFlight > t || Math.hypot(p.x - b.x, p.z - b.z) > 1.65) continue
      p.follow = Math.min(p.follow, t + 0.085 + p.random() * 0.21)
      p.alert = 1
    }
  }
  return true
}

export function crossBeach(b, flock, shore, t, dt) {
  const f = b.arc
  // Track the rising lip during final approach. Ease the legs down as
  // the wings brake. A surge can still provoke another run at touchdown.
  const edge = shore.sample(f.x, f.z, b.ahead)
  const safeZ = Math.min(highBeach, Math.max(f.z, edge.hazard + 0.22))
  if (flock.clear(f.x, safeZ)) f.z += (safeZ - f.z) * Math.min(1, 12 * dt)
  f.toY = flock.bed(f.x, f.z)
  const prevX = b.x, prevZ = b.z
  const u = position(f, t, b)
  const yaw = u === 0 ? b.yaw : Math.atan2(b.x - prevX, b.z - prevZ)
  const turn = clamp(angle(b.yaw, yaw), -dt * 16, dt * 16)
  b.yaw += turn
  b.flight = smooth(0, 0.16, u) * (1 - smooth(0.8, 1, u))
  b.bank = b.flight * clamp(-turn * 2, -0.48, 0.48)
  b.wingPhase += dt * 2 * Math.PI * (10.2 + b.tempo * 0.6)
  const floor = flock.bed(b.x, b.z) + b.flight * shore.sample(b.x, b.z, b.edge).depth
  b.y = Math.max(floor, b.y + 0.012 * b.flight * Math.sin(b.wingPhase))
  if (u < 1) return
  b.arc = null
  b.state = 'watch'
  b.alert = 1
  b.follow = Infinity
  b.nextPeck = b.resume
}
