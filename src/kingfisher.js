import { clamp, rng, smooth } from './coast.js'
import { angle, heading, distance } from './grackle-flight.js'
import { riverCall, callGape } from './river-calls.js'

const { abs, sin, cos, hypot, min, max } = Math
const mix = (a, b, u) => a + (b - a) * u
const turn = (from, to, speed) => from + clamp(angle(from, to), -speed, speed)
const at = ({ x, y, z }) => ({ x, y, z })
const beat = 2 * Math.PI * 12.6
const length = 0.100, height = 0.050 // flight grip in the posed rig

// Prefer a shallow fish below the low fork. Re-evaluate a moving patch
// at the bird's own cadence. Commitment and capture are separate events.
function sight(b, hunt, habitat, t) {
  let best = null, score = Infinity
  for (const f of hunt.fish) {
    if (!f.active) continue
    const d = distance(b, f)
    if (d < 0.37 || d > 1.92) continue
    const yaw = abs(angle(b.site.yaw, heading(b, f)))
    if (yaw > 1.29) continue
    const level = hunt.level(f.x, f.z, t)
    const depth = level - f.y
    if (depth < 0.01 || depth > 0.092 || level - habitat.surface(f.x, f.z) < 0.106) continue
    const cost = depth * 12 + 0.28 * yaw + 0.4 * abs(d - 1.02) + 0.7 * hypot(f.vx, f.vz)
    if (cost < score) {
      score = cost
      best = f
    }
  }
  return best
}

// Flight from one fork to another or back from a dive. Check a few
// curved routes before leaving. A banked loop allows a turn over water.
function path(f, u, point) {
  const s = smooth(0, 1, u)
  const bend = sin(Math.PI * u)
  point.x = mix(f.from.x, f.to.x, s) + f.dx * bend
  point.z = mix(f.from.z, f.to.z, s) + f.dz * bend
  point.y = mix(f.from.y, f.to.y, s) + f.rise * bend
}

function route(b, to, habitat, rising) {
  const d = distance(b, to)
  const yaw = heading(b, to)
  const point = {}
  const f = {
    from: at(b), to, rising, pitch: b.pitch, air: b.air, open: b.open,
    duration: (rising ? 0.39 : 0.45) + d / 5.6, rise: rising ? 0.37 : min(1.45, 0.32 + d * 0.15),
  }
  for (const bend of [0.21, -0.31, 0.72, -0.89, 1.22, -1.35]) {
    f.dx = cos(yaw) * bend + (rising ? 0.12 * sin(b.yaw) : 0)
    f.dz = -sin(yaw) * bend + (rising ? 0.12 * cos(b.yaw) : 0)
    let clear = true
    for (let k = 1; k < 24; k++) {
      path(f, k / 24, point)
      const { x, y, z } = point
      if (habitat.blocked?.(x, y + 0.06, z) || habitat.surface(x, z) > y - 0.045) {
        clear = false
        break
      }
    }
    if (clear) return f
  }
  return null
}

export function kingfisher(sites, habitat) {
  const b = { species: 'kingfisher', id: 0 }
  let random, since, until, scanAt, glance, nextCall, nextMove, blinkAt
  let flight, target, dive, handle, lastAttempt, nextAlarm, fedUntil

  function state(name, t, duration = 0) {
    b.state = name
    since = t
    until = t + duration
  }
  function perch(site, t, delay) {
    b.site = site
    Object.assign(b, at(site), { air: 0, open: 0, pitch: 0, bank: 0, crouch: 0 })
    state('watch', t, delay)
    scanAt = t
  }
  function reset(t = 0, player) {
    random = rng(23881)
    Object.assign(b, {
      phase: 0, look: 0, nod: 0, shake: 0, blink: 0, wet: 0, gape: 0,
      strike: 0, swallow: 0, catchId: null, callAt: -Infinity, voice: null,
      events: { dives: 0, pulls: 0, hits: 0, caught: 0, swallowed: 0, moves: 0, alarms: 0 },
    })
    const first = player ? sites.reduce((best, p) =>
      distance(p, player) < distance(best, player) ? p : best) : sites[0]
    perch(first, t, 1.8)
    b.yaw = first.yaw
    fedUntil = lastAttempt = nextAlarm = t
    nextMove = t + 24
    nextCall = t + 0.64
    blinkAt = t + 1.03
    glance = 0
    flight = target = dive = handle = null
  }

  function depart(t, player, alarm) {
    const from = sites.indexOf(b.site)
    let best, score = -Infinity
    for (let i = 1; i < sites.length; i++) {
      const site = sites[(from + i) % sites.length]
      const room = distance(site, player)
      if (room < 1.85) continue
      const f = route(b, site, habitat, false)
      if (!f) continue
      const value = (alarm ? min(room, 7) : -i + random() * 0.75) - distance(b, site) * 0.14
      if (value > score) {
        best = f
        score = value
      }
    }
    nextMove = t + 5
    nextAlarm = t + 1
    if (!best) return
    b.events.moves++
    if (alarm) b.events.alarms++
    if (b.catchId == null) riverCall(b, t, alarm ? 'alarm' : undefined)
    flight = best
    state('fly', t, best.duration)
    nextMove = t + 18 + random() * 26
  }

  function fly(t, dt, u) {
    const f = flight
    const x = b.x, z = b.z
    path(f, u, b)
    const yaw = Math.atan2(b.x - x, b.z - z)
    const facing = yaw + angle(yaw, f.to.yaw) * smooth(0.63, 0.96, u)
    const prev = b.yaw
    b.yaw = turn(prev, facing, dt * 14)
    const finish = 1 - smooth(0.78, 1, u)
    b.air = mix(f.air, 1, smooth(0, 0.19, u)) * finish
    b.open = mix(f.open, 1, smooth(0, 0.13, u)) * finish
    if (f.duration > 1.1) b.open *= 1 - 0.86 * smooth(0.3, 0.43, u) * (1 - smooth(0.54, 0.62, u))
    b.bank = mix(b.bank, clamp((prev - b.yaw) * 2.4, -0.51, 0.51) * finish, 0.4)
    b.pitch = mix(f.pitch, -0.29 * cos(Math.PI * u), smooth(0, 0.19, u)) * finish
    b.nod *= 0.62
    b.look *= 0.67
    b.crouch *= 0.54
    b.phase += beat * dt
    if (u < 1) return
    perch(f.to, t, 1.7 + 3 * random())
    if (b.catchId != null) state('handle', t, handle.large ? 1.87 : 0.83)
    else if (f.rising && b.wet > 0.36) state('dry', t, 0.66)
  }

  function lift(t, player, lost) {
    if (lost) b.events.pulls++
    const home = b.site
    flight = route(b, home, habitat, true)
    if (!flight || distance(home, player) < 1.25) {
      const other = sites.find(p => p !== home && distance(p, player) > 2 && route(b, p, habitat, false))
      if (other) flight = route(b, other, habitat, false)
    }
    // Even a newly obstructed route must let the bird leave the water.
    flight ??= route(b, home, { surface: () => -Infinity }, true)
    state('rise', t, flight.duration)
  }

  function plunge(t, dt, u, player, hunt) {
    const f = target
    if (u < 0.8 && (!f.active || distance(f, dive) > 0.22 ||
        hunt.level(f.x, f.z, t) - f.y > 0.123 || distance(f, player) < 0.68)) {
      lift(t, player, true)
      return
    }
    // Track until the last part of the plunge. From there the bird is
    // ballistic and a late dart really can beat the bill.
    if (u < 0.8) {
      const lead = min(0.13, until - t)
      dive.x = f.x + f.vx * lead
      dive.z = f.z + f.vz * lead
    }
    const { x, z } = dive, p = b.site
    const level = hunt.level(x, z, t)
    const depth = clamp(level - f.y, 0.027, 0.064)
    const pitch = 1.18
    const reach = height * sin(pitch) + length * cos(pitch)
    const yaw = heading(p, dive)
    const s = u * (0.37 + 0.63 * u)
    b.x = mix(p.x, x - sin(yaw) * reach, s)
    b.z = mix(p.z, z - cos(yaw) * reach, s)
    b.y = mix(p.y, level - depth + length * sin(pitch) - height * cos(pitch), u * u)
    b.yaw = yaw
    b.air = smooth(0, 0.31, u)
    b.open = smooth(0.05, 0.27, u) * (1 - smooth(0.39, 0.76, u)) * 0.77
    b.phase += dt * beat
    b.pitch = pitch * smooth(0, 0.86, u)
    b.crouch = 1 - b.air
    b.nod *= 0.62
    b.look *= 0.55
    b.gape = 0.58 * smooth(0.76, 0.97, u)
    if (u < 1) return
    b.events.hits++
    b.wet = 1
    const speed = 2 * (p.y - b.y) / dive.duration
    const power = clamp(0.14 + 0.028 * speed, 0.19, 0.36)
    if (f.active && hypot(x - f.x, level - depth - f.y, z - f.z) < 0.038 && hunt.catchFish(f.id)) {
      b.catchId = f.id
      b.events.caught++
      handle = { large: f.length >= 0.05 }
    }
    hunt.impact(x, z, t, power, { kind: 'bird', vx: 0.48 * sin(yaw), vz: 0.48 * cos(yaw) })
    state('strike', t, 0.051)
  }

  function eat(t, u) {
    // Turn the fish lengthwise with a head toss. Only larger captures
    // are knocked against the branch first.
    const knock = handle.large ? smooth(0.08, 0.21, u) * (1 - smooth(0.51, 0.62, u)) : 0
    const swing = knock * (0.5 + 0.5 * cos(32 * u - 1.25))
    const gulp = smooth(handle.large ? 0.68 : 0.22, 0.94, u)
    b.yaw = turn(b.yaw, b.site.yaw, 0.26)
    b.crouch = knock
    b.strike = swing
    b.nod = -0.13 * knock + 0.65 * swing - 0.93 * sin(Math.PI * gulp)
    b.swallow = gulp
    b.gape = 0.41 + 0.48 * sin(Math.PI * gulp)
    if (u < 1) return
    b.events.swallowed++
    fedUntil = t + (handle.large ? 14 : 8) + 6 * random()
    b.catchId = null
    b.swallow = b.gape = 0
    state('dry', t, 0.76)
  }

  function step(t, dt, player, day, hunt) {
    const elapsed = t - since
    const u = until > since ? clamp(elapsed / (until - since)) : 1
    b.gape = b.catchId != null ? 0.41 : callGape(b, t)
    b.wet = max(0, b.wet - dt * 0.079)
    if (t > blinkAt + 0.1) blinkAt = t + 1.66 + 2.9 * random()
    b.blink = max(0, 1 - abs(t - blinkAt - 0.05) / 0.05)
    if (b.state === 'fly' || b.state === 'rise') return fly(t, dt, u)
    if (b.state === 'dive') return plunge(t, dt, u, player, hunt)
    if (b.state === 'strike') {
      b.blink = 1
      if (u === 1) lift(t, player, false)
      return
    }
    if (b.state === 'handle') return eat(t, u)
    if (b.state === 'dry') {
      b.shake = sin(Math.PI * u) ** 2
      b.open = 0.22 * b.shake
      b.phase += dt * beat * 0.43
      if (u === 1) {
        b.open = b.shake = 0
        perch(b.site, t, 3 + random() * 5)
      }
      return
    }
    const range = distance(b, player)
    const closing = ((b.x - player.x) * (player.vx || 0) + (b.z - player.z) * (player.vz || 0)) / max(0.01, range)
    if (range < 1.43 + 0.38 * clamp(closing, 0, 3) && t >= nextAlarm) {
      depart(t, player, true)
      return
    }
    if (!day) {
      b.nod = mix(b.nod, 0.07, 0.12)
      b.look = mix(b.look, 1.36, 0.08)
      b.crouch = mix(b.crouch, 0.58, 0.07)
      b.blink = 0.94
      if (b.state !== 'sleep') state('sleep', t)
      return
    }
    if (b.state === 'sleep') {
      perch(b.site, t, 2.8)
      nextMove = t + 17
    }
    if (b.state === 'focus') {
      if (!target.active || distance(b, target) > 2.02 || distance(target, player) < 0.89 ||
          hunt.level(target.x, target.z, t) - target.y > 0.102) {
        perch(b.site, t, 0.6)
        return
      }
      b.yaw = turn(b.yaw, heading(b, target), dt * 6)
      b.look *= 0.78
      b.nod = mix(b.nod, Math.atan2(b.y - target.y, distance(b, target)) * 0.75, 0.23)
      b.crouch = smooth(0.53, 1, u)
      if (u === 1) {
        dive = { x: target.x, z: target.z, duration: clamp(hypot(distance(b, target), b.y - target.y) / 3.28, 0.33, 0.64) }
        state('dive', t, dive.duration)
        b.events.dives++
      }
      return
    }
    if (t >= nextMove) {
      depart(t, player, false)
      if (b.state === 'fly') return
    }
    if (t >= scanAt) {
      glance = (random() - 0.5) * 1.4
      scanAt = t + 0.4 + random() * 1.4
    }
    const wary = range < 1.92 + max(0, closing) * 0.48
    const look = wary ? clamp(angle(b.yaw, heading(b, player)), -1.21, 1.21) : glance
    b.look = mix(b.look, look, 0.31)
    b.nod = mix(b.nod, wary ? -0.17 : 0.37 + 0.12 * sin(t * 3) - 0.34 * b.gape, 0.17)
    b.crouch *= 0.85
    if (t >= nextCall) {
      riverCall(b, t)
      nextCall = t + 9 + 15 * random()
    }
    if (!wary && t >= fedUntil && t >= until && t > lastAttempt + 0.27) {
      lastAttempt = t
      target = sight(b, hunt, habitat, t)
      if (target) state('focus', t, 0.59 + 0.7 * random())
    }
  }
  reset()
  return { bird: b, reset, step }
}
