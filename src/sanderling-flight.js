import { clamp, smooth } from './coast.js'
import { pathBlocked } from './bird-clearance.js'
import { angle } from './grackle-flight.js'
import { highBeach } from './sanderling-shore.js'

function position(f, t, out) {
  const u = clamp((t - f.start) / f.duration)
  // A mid-flight diversion already has forward speed at the start.
  const s = f.airborne ? u * (1 + u * (1 - u)) : smooth(0, 1, u)
  out.x = f.fromX + (f.x - f.fromX) * s
  out.z = f.fromZ + (f.z - f.fromZ) * s - 4 * s * (1 - s) * f.sweep
  out.y = f.fromY + (f.toY - f.fromY) * s + f.lift * 4 * u * (1 - u)
  return u
}

// Alternate scratch points so both ends of each chord stay available.
const one = {}, two = {}
function intercepted(b, route, player, t, span) {
  return pathBlocked(b, player, span, (lead, i) => {
    const p = i % 2 ? one : two
    position(route, t + lead, p)
    return p
  }, 0.92)
}

// Earlier departures reserve space along their whole trajectories.
function crowded(route, birds, a, b, self) {
  for (const other of birds) {
    if (!other.arc || other === self) continue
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
function destination(b, flock, shore, player, t, roost) {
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
    const roomScore = crossing ? Math.min(4.5, room) + space + b.random() * 0.45
      : Math.min(3.7, room) + space - Math.abs(d - 2.75) * 0.5 + 0.3 * Math.sign(x - b.x) * sign
    const merit = roomScore - 2 * (b.senses?.risk?.(x, toY, z) ?? 0)
    if (merit <= best) continue
    const route = {
      x, z, roost, duration: 0.48 + d / (crossing ? 8.2 : 5.2), start: t,
      fromX: b.x, fromY: b.y, fromZ: b.z, toY, airborne: !!b.arc,
      lift: (crossing ? 1.15 : 0.55) + b.random() * 0.63,
      sweep: (crossing ? 1.4 : 0.43) + b.random() * 0.96,
    }
    if (route.airborne) {
      route.wings = b.flight
      route.lift = Math.max(0.15, route.lift - 0.5 * (b.y - toY))
      if (b.z > player.z) route.sweep *= -1
    }
    if ((crossing || route.airborne) && !clearance(route, flock, here)) continue
    if (intercepted(b, route, player, t, route.duration)) {
      // On a longer transit there can be room to climb over a walker.
      if (route.duration < 1.5) continue
      route.lift = Math.max(route.lift, 2.8)
      if (!clearance(route, flock, here) || intercepted(b, route, player, t, route.duration)) continue
    }
    if (crowded(route, flock.birds, here, there, b)) continue
    landing = route
    best = merit
  }
  return landing
}

export function flush(b, flock, shore, player, t, copied) {
  const landing = destination(b, flock, shore, player, t, flock.goal)
  if (!landing) return false
  const crossing = b.roost !== landing.roost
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

// If all the sand is occupied, break away and climb. While high, turn
// back over the beach and keep looking instead of flying out to sea.
function goAround(b, flock, shore, player, start) {
  const { roost } = b.arc
  const site = roost ?? shore
  const high = b.y > (player.y ?? 1.62) + 0.65
  const yaw = high ? Math.atan2((site.left + site.right) / 2 - b.x, (roost?.front ?? 0) - b.z) + 0.75
    : Math.atan2(b.x - player.x, b.z - player.z)
  const route = {
    x: b.x + 2 * Math.sin(yaw), z: b.z + 2 * Math.cos(yaw),
    fromX: b.x, fromY: b.y, fromZ: b.z, toY: (player.y ?? 1.62) + 1,
    roost, start, duration: 0.55, airborne: true, wings: b.flight, retry: true, lift: 0.12, sweep: 0,
  }
  if (!clearance(route, flock, {})) {
    route.x = b.x
    route.z = b.z
    route.lift = 0.12
  }
  return route
}

function approach(b, f, flock, shore, dt) {
  // Track the rising lip during final approach. Ease the legs down as
  // the wings brake. A surge can still provoke another run at touchdown.
  const edge = shore.sample(f.x, f.z, b.ahead)
  const safeZ = f.roost ? Math.min(f.roost.back, f.z + edge.depth * 5)
    : Math.min(highBeach, Math.max(f.z, edge.hazard + 0.22))
  if (flock.clear(f.x, safeZ)) f.z += (safeZ - f.z) * Math.min(1, 12 * dt)
  f.toY = flock.bed(f.x, f.z)
}

export function crossBeach(b, flock, shore, player, t, dt) {
  let f = b.arc
  if (!f.retry) approach(b, f, flock, shore, dt)
  const start = Math.max(t - dt, f.start)
  const end = f.start + f.duration
  if ((f.retry && t >= end) || intercepted(b, f, player, start, Math.min(0.55, end - start))) {
    let next = destination(b, flock, shore, player, start, f.roost)
    if (!next && f.roost !== b.roost) next = destination(b, flock, shore, player, start, b.roost)
    if (!next) next = goAround(b, flock, shore, player, start)
    const extra = start + next.duration - end
    b.resume += extra
    b.nextFlight += extra
    b.arc = f = next
  }
  const prevX = b.x, prevZ = b.z
  const u = position(f, t, b)
  const yaw = u === 0 ? b.yaw : Math.atan2(b.x - prevX, b.z - prevZ)
  const turn = clamp(angle(b.yaw, yaw), -dt * 16, dt * 16)
  b.yaw += turn
  const brake = f.retry ? 1 : smooth(0, 0.2, f.start + f.duration - t)
  b.flight = Math.max(f.wings ?? 0, smooth(0, 0.17, t - f.start)) * brake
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
