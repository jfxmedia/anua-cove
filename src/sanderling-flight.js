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

// A low coastal crossing has to clear the actual reef or tor. Set the
// height of the entire arc at departure so there is no snap over a rock.
function clearance(route, flock, p) {
  const n = Math.ceil(Math.hypot(route.x - route.fromX, route.z - route.fromZ) / 0.23)
  for (let i = 1; i < n; i++) {
    const u = i / n
    position(route, route.start + route.duration * u, p)
    if (flock.habitat?.blocked?.(p.x, p.y + 0.08, p.z)) return false
    const ground = flock.surface(p.x, p.z)
    const extra = ground + 0.15 * smooth(0, 0.1, Math.min(u, 1 - u)) - p.y
    if (extra > 0) route.lift += extra / (4 * u * (1 - u))
    if (route.lift > 3.2) return false
  }
  return true
}

// Birds fan out at the destination. Reserve landing room and check the
// moving player as well as the flights already crossing the beach.
export function flush(b, flock, shore, player, t, copied) {
  const roost = flock.goal
  const crossing = b.roost !== roost
  const { left, right } = roost ?? shore
  const sign = b.x > player.x ? 1 : -1
  let best = -Infinity, landing
  const here = {}, there = {}
  for (let i = 0; i < 24; i++) {
    const x = left + (right - left) * (i + 0.18 + b.random() * 0.64) / 24
    const z = roost ? roost.front + b.random() * (roost.back - roost.front)
      : clamp(shore.sample(x, 0, b.ahead).hazard + 0.46 + b.random() * 0.95, 0.5, highBeach - 0.1)
    const d = Math.hypot(x - b.x, z - b.z)
    if (d < 0.95 || shore.sample(x, z, b.ahead).depth > 0.004 || !flock.clear(x, z)) continue
    const toY = flock.bed(x, z)
    const room = Math.hypot(x - player.x - (player.vx || 0) * 0.6, z - player.z - (player.vz || 0) * 0.6)
    if (room < (crossing ? 3.2 : 1.65) || flock.grackles.some(q =>
      Math.abs(q.position.y - toY) < 0.38 &&
      Math.hypot(q.position.x - x, q.position.z - z) < 0.48)) continue
    let space = 1
    for (const other of flock.birds) {
      if (other === b) continue
      const p = other.arc ?? other
      space = Math.min(space, Math.hypot(p.x - x, p.z - z))
    }
    if (space < 0.39 || b.senses?.crowding(x, toY, z, 0.46) > 0.25) continue
    const merit = crossing ? Math.min(4.5, room) + space + b.random() * 0.45
      : Math.min(3.7, room) + space - Math.abs(d - 2.75) * 0.5 + 0.3 * Math.sign(x - b.x) * sign
    if (merit <= best) continue
    const route = {
      x, z, roost, duration: 0.48 + d / (crossing ? 8.2 : 5.2), start: t,
      fromX: b.x, fromY: b.y, fromZ: b.z, toY,
      lift: (crossing ? 1.15 : 0.55) + b.random() * 0.63,
      sweep: (crossing ? 1.4 : 0.43) + b.random() * 0.96,
    }
    if (crossing && !clearance(route, flock, here)) continue
    if (crowded(route, flock.birds, here, there)) continue
    landing = route
    best = merit
  }
  if (!landing) return false
  b.arc = landing
  b.feed = null
  b.state = 'flush'
  b.glance = 0
  b.vx = b.vz = b.speed = 0
  b.events.flights++
  b.resume = t + landing.duration + 0.65 + b.random()
  b.nextFlight = t + landing.duration + (crossing ? 0.35 : 3.5)
  b.callAt = t
  // A visible launch can trigger a nearby follower once. No relay back
  // from a follower, and each neighbor has its own reaction delay.
  if (!copied && !crossing) {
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
  const safeZ = f.roost ? Math.min(f.roost.back, f.z + edge.depth * 5)
    : Math.min(highBeach, Math.max(f.z, edge.hazard + 0.22))
  if (flock.clear(f.x, safeZ)) f.z += (safeZ - f.z) * Math.min(1, 12 * dt)
  f.toY = flock.bed(f.x, f.z)
  const prevX = b.x, prevZ = b.z
  const u = position(f, t, b)
  const yaw = u === 0 ? b.yaw : Math.atan2(b.x - prevX, b.z - prevZ)
  const turn = clamp(angle(b.yaw, yaw), -dt * 16, dt * 16)
  b.yaw += turn
  b.flight = smooth(0, 0.17, t - f.start) * smooth(0, 0.2, f.start + f.duration - t)
  b.bank = b.flight * clamp(-turn * 2, -0.48, 0.48)
  b.wingPhase += dt * 2 * Math.PI * (10.2 + b.tempo * 0.6)
  const floor = flock.bed(b.x, b.z) + b.flight * shore.sample(b.x, b.z, b.edge).depth
  b.y = Math.max(floor, b.y + 0.012 * b.flight * Math.sin(b.wingPhase))
  if (u < 1) return
  b.arc = null
  b.roost = f.roost
  b.state = 'watch'
  b.alert = 1
  b.searchAt = t
  b.follow = b.roost === flock.goal ? Infinity : t + 0.35
  b.nextPeck = b.resume
}
