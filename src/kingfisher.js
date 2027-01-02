import { clamp, rng, smooth } from './coast.js'
import { angle, heading, distance } from './grackle-flight.js'
import { crossesPlayer } from './bird-clearance.js'
import { intercepted, pullUp } from './river-flight.js'
import { clearLine } from './grackle-sight.js'
import { fishingDepth, fishingView } from './river-overlook.js'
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
    const depth = fishingDepth(f, hunt, habitat, t, true)
    if (depth == null) continue
    const cost = depth * 12 + 0.28 * yaw + 0.4 * abs(d - 1.02) + 0.7 * hypot(f.vx, f.vz)
    // A fish can be close in plan view but hidden behind a rock lip.
    if (cost < score && clearLine(habitat, { x: b.x, y: b.y + 0.08, z: b.z }, f, t)) {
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
  return point
}

function route(b, to, habitat, rising, t, player) {
  const d = distance(b, to)
  const yaw = heading(b, to)
  const point = {}
  const avoid = min(distance(b, player) * 0.9, 2.65)
  const samples = max(24, Math.ceil(d / 0.18))
  const f = {
    from: at(b), to, rising, pitch: b.pitch, air: b.air, open: b.open,
    duration: (rising ? 0.39 : 0.45) + d / 5.6, rise: rising ? 0.37 : min(0.83, 0.32 + d * 0.08),
  }
  for (const bend of [0.21, -0.31, 0.72, -0.89, 1.22, -1.35, 2.35, -2.64]) {
    f.dx = cos(yaw) * bend + (rising ? 0.12 * sin(b.yaw) : 0)
    f.dz = -sin(yaw) * bend + (rising ? 0.12 * cos(b.yaw) : 0)
    let clear = true
    for (let k = 1; k < samples; k++) {
      const u = k / samples
      path(f, u, point)
      const { x, y, z } = point
      const pad = min(0.045, u * 0.55, (1 - u) * 0.55)
      if (distance(point, player) < avoid ||
          crossesPlayer(point, point, player, u * f.duration, u * f.duration, min(avoid, 1.1)) ||
          habitat.blocked?.(x, y + 0.06, z) ||
          habitat.surface(x, z) > y - pad ||
          habitat.canopy?.clearance(x, y + 0.06, z, t + u * f.duration) < 0.13) {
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
  const refuges = sites.filter(p => p.refuge).sort((a, b) => a.y - b.y)
  const visited = new Map()
  let danger, quietUntil, senseAt, wary, threat, vigilAt, watchUntil, roostAttempt
  let random, since, until, scanAt, glance, tilt, flickAt, nextCall, nextMove, blinkAt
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
  function reset(t = 0) {
    random = rng(23881)
    Object.assign(b, {
      phase: 0, look: 0, nod: 0, shake: 0, blink: 0, wet: 0, gape: 0, flick: 0,
      strike: 0, swallow: 0, catchId: null, callAt: -Infinity, voice: null,
      events: { dives: 0, pulls: 0, hits: 0, caught: 0, swallowed: 0, moves: 0, alarms: 0 },
    })
    // Start on a quiet shelf. Changing the camera or choosing another
    // trail must never summon a hunting bird to the nearest fork.
    const first = refuges.length ? refuges[Math.floor(t / 31) % refuges.length] : sites[0]
    perch(first, t, 1.8)
    b.yaw = first.yaw
    visited.clear()
    danger = null
    wary = threat = false
    vigilAt = Infinity
    watchUntil = roostAttempt = -Infinity
    quietUntil = senseAt = fedUntil = lastAttempt = nextAlarm = t
    nextMove = t + (first.refuge ? 9 + 8 * random() : 12)
    nextCall = t + 4 + 8 * random()
    blinkAt = t + 1.03
    flickAt = -Infinity
    glance = tilt = 0
    flight = target = dive = handle = null
  }

  // A direct approach is more disturbing than a pass along the bank.
  // Test line of sight at intervals and allow close footfalls to register
  // even behind a trunk. Keep a memory of the disturbed stretch.
  function assess(t, player) {
    const d = distance(b, player)
    if (t < senseAt && d > 2.5) return
    senseAt = t + 0.10
    const closing = ((b.x - player.x) * (player.vx || 0) +
      (b.z - player.z) * (player.vz || 0)) / max(0.01, d)
    const limit = 4.6 + 1.58 * clamp(closing, 0, 3)
    const eye = { x: b.x, z: b.z, y: b.y + 0.08 }
    const visible = d < limit + 1.7 && clearLine(habitat, eye, player, t)
    threat = d < 2.5 || (visible && d < limit)
    wary = threat || visible
  }

  function depart(t, player, alarm, hunt, rising = false, divert = false) {
    if (alarm) {
      danger = hunt.startle ?? { x: player.x, z: player.z }
      quietUntil = t + 31 + 17 * random()
    }
    const seekRest = hunt.dusk || t < quietUntil || t < fedUntil
    const memory = b.senses?.food
    const overlooks = !seekRest && !rising && !wary && fishingView(b, hunt, habitat, t)
    const options = []
    for (const site of sites) {
      if (hunt.dusk && !alarm && !rising && !site.refuge) continue
      if (!divert && (site === b.site || (flight && site === flight.to && b.air > 0))) continue
      if (site.type === 'rock' && !site.refuge && hunt.level?.(site.x, site.z, t) > site.y - 0.02) continue
      const room = distance(site, player), span = distance(b, site)
      if (room < (alarm ? 3 : 5.1) || (alarm && room < distance(b, player) && room < 7)) continue
      if (hunt.pair?.some(q => distance(site, q) < 0.55 && abs(site.y - q.y) < 0.6) ||
          hunt.neighbors?.some(q => distance(site, q.position) < 0.48 && abs(site.y - q.position.y) < 0.6)) continue
      if ((b.senses?.crowding?.(site.x, site.y, site.z, 0.55) ?? 0) > 0) continue
      const exposed = danger && t < quietUntil && distance(danger, site) < 7.5
      const recent = max(0, (visited.get(site) ?? -Infinity) + 46 - t)
      const screened = seekRest && room < 19 &&
        !clearLine(habitat, { x: site.x, y: site.y + 0.08, z: site.z }, player, t)
      // A known fishing fork is a promising search area, not remote
      // knowledge of whether the unseen shoal is still feeding there.
      const food = !site.refuge && site.tx != null
      const view = overlooks && !site.refuge && overlooks(site)
      const risk = b.senses?.risk?.(site.x, site.y, site.z) ?? 0
      const cost = abs(span - (alarm ? 10 : 6)) * 0.22 + recent * 0.12 +
        (exposed ? 10 : 0) + (span < 2.2 ? 3 : 0)
      const familiar = !seekRest && memory ? memory.strength * max(0, 1 - distance(site, memory) / 4) : 0
      const value = 1.4 * familiar + (seekRest ? (site.refuge ? 4.5 : 0) : (food ? 3.8 : 0)) +
        (alarm ? min(room, 13) * 0.47 : 0) + (screened ? 4 : 0) + random() * 3.5 - cost +
        (view ? 3.6 : 0) - 5 * risk
      options.push({ site, value })
    }
    options.sort((a, b) => b.value - a.value)
    nextMove = t + 2.2
    nextAlarm = t + 0.6
    for (const { site } of options) {
      const f = route(b, site, habitat, rising, t, player)
      if (!f) continue
      visited.set(b.site, t)
      b.events.moves++
      if (alarm) {
        b.events.alarms++
        b.senses?.flush?.()
      }
      if (b.catchId == null && (alarm || (!hunt.dusk && random() < 0.32)))
        riverCall(b, t, alarm ? 'alarm' : undefined)
      flight = f
      b.strike = b.shake = 0
      state(rising ? 'rise' : 'fly', t, f.duration)
      return true
    }
    return false
  }

  function fly(t, dt, u, player, hunt) {
    const f = flight
    if (f.retry != null || intercepted(b, player, t, until,
      time => path(f, clamp((time - since) / f.duration), {}))) {
      if (f.retry == null || t >= f.retry) {
        if (!crossesPlayer(b, b, player) && depart(t, player, true, hunt, f.rising, true)) return
        f.retry = t + 0.18
      }
      return pullUp(b, player, habitat, t, dt, beat)
    }
    // If a walker cuts off the return, bank away from the current pose.
    const unsafe = (hunt.startle && distance(f.to, hunt.startle) < 6) ||
      (u > 0.32 && distance(f.to, player) < 4.7)
    if (unsafe && t >= nextAlarm &&
        depart(t, player, true, hunt, f.rising)) return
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
    senseAt = t
    nextMove = t + (f.to.refuge ? 13 + random() * 18 : 7 + random() * 7)
    // A safe retreat lasts through the alarm. Avoid repeatedly crossing
    // the open creek while the same stretch is still disturbed.
    if (f.to.refuge) nextMove = max(nextMove, quietUntil, fedUntil)
    if (b.catchId != null) state('handle', t, handle.large ? 1.87 : 0.83)
    else if (f.rising && b.wet > 0.36) state('dry', t, 0.66)
  }

  function lift(t, player, lost, hunt) {
    if (lost) b.events.pulls++
    // A missed shoal scatters. Hunt another bend, or carry a catch
    // straight to cover if someone has walked onto the return route.
    const alarm = threat || distance(b.site, player) < 4.7
    if ((alarm || b.catchId == null) && depart(t, player, alarm, hunt, true)) return
    flight = route(b, b.site, habitat, true, t, player)
    if (!flight && depart(t, player, false, hunt, true)) return
    // The just-flown line is the last way out if every bend is blocked.
    flight ??= { from: at(b), to: b.site, rising: true, pitch: b.pitch, air: b.air,
      open: b.open, duration: 0.65, rise: 0.38, dx: 0, dz: 0 }
    state('rise', t, flight.duration)
  }

  function plunge(t, dt, u, player, hunt) {
    const f = target
    if (crossesPlayer(b, { ...dive, y: f.y }, player, 0, max(0, until - t)) ||
        (u < 0.8 && (threat || !f.active || distance(f, dive) > 0.22 ||
        hunt.level(f.x, f.z, t) - f.y > 0.123 || distance(f, player) < 0.68))) {
      lift(t, player, true, hunt)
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
      b.senses?.feed?.(f)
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
    nextMove = t + 1.3 + random() * 3.7
    state('dry', t, 0.76)
  }

  function step(t, dt, player, day, hunt) {
    const elapsed = t - since
    const u = until > since ? clamp(elapsed / (until - since)) : 1
    // The upward head and tail jerk is brief, then the gaze holds.
    // The final ease-out can continue as attention shifts to a fish.
    const age = t - flickAt
    b.flick = smooth(0, 0.07, age) * smooth(0.31, 0.095, age)
    b.gape = b.catchId != null ? 0.41 : callGape(b, t)
    b.wet = max(0, b.wet - dt * 0.079)
    if (t > blinkAt + 0.1) blinkAt = t + 1.66 + 2.9 * random()
    b.blink = max(0, 1 - abs(t - blinkAt - 0.05) / 0.05)
    if (b.state === 'fly' || b.state === 'rise') return fly(t, dt, u, player, hunt)
    assess(t, player)
    if (hunt.startle && distance(b, hunt.startle) < 6) {
      wary = threat = true
      senseAt = t + 0.35
    }
    const social = (b.senses?.alarm ?? 0) > 0.22
    if (b.state === 'dive') return plunge(t, dt, u, player, hunt)
    if (b.state === 'strike') {
      b.blink = 1
      if (u === 1) lift(t, player, false, hunt)
      return
    }
    // Do not stay asleep through a stone impact or a visitor at arm's reach.
    const disturbed = threat && (day || distance(b, player) < 1.8 || !!hunt.startle)
    if (disturbed && t >= nextAlarm && b.swallow === 0 && depart(t, player, true, hunt)) return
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
    if (!day) {
      // Short, silent bouts of vigilance offset from the pair's roost.
      if (vigilAt === Infinity) vigilAt = t + 39 + 36 * random()
      if (t >= vigilAt || disturbed || social) {
        if (t >= vigilAt || t > watchUntil) vigilAt = t + 39 + 36 * random()
        watchUntil = t + 1.25
      }
      if (t < watchUntil) {
        b.nod = mix(b.nod, -0.12, 0.15)
        b.look = mix(b.look, 0, 0.12)
        b.crouch *= 0.91
        if (b.state !== 'vigil') state('vigil', t)
        return
      }
      b.nod = mix(b.nod, 0.07, 0.12)
      b.look = mix(b.look, 1.36, 0.08)
      b.crouch = mix(b.crouch, 0.58, 0.07)
      b.blink = 0.94
      if (b.state !== 'sleep') state('sleep', t)
      return
    }
    vigilAt = Infinity
    if (b.state === 'sleep' || b.state === 'vigil') {
      perch(b.site, t, 2.8)
      nextMove = t + 17
    }
    // An alarm is evidence of risk, not a sighting of the player. Break
    // fixation and wait quietly; do not broadcast second-hand warnings.
    if (social || hunt.dusk) {
      if (b.state === 'focus') perch(b.site, t, 1.5)
      if (hunt.dusk && !b.site.refuge && refuges.length && t >= roostAttempt && !social) {
        depart(t, player, false, hunt)
        roostAttempt = t + 5
      }
      b.look *= 0.86
      b.nod = mix(b.nod, social ? -0.14 : 0.03, 0.12)
      return
    }
    if (b.state === 'focus') {
      if (wary || !target.active || distance(b, target) > 2.02 || distance(target, player) < 3.8 ||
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
      depart(t, player, false, hunt)
      if (b.state === 'fly') return
    }
    if (t >= scanAt) {
      glance = (random() - 0.5) * 1.4
      const linger = random()
      tilt = 0.24 + 0.26 * linger
      scanAt = t + (b.site.refuge ? 1.5 + 3.1 * linger : 0.4 + 1.4 * linger)
      if (!wary && abs(glance - b.look) > 0.44) flickAt = t
    }
    const look = wary ? clamp(angle(b.yaw, heading(b, player)), -1.21, 1.21) : glance
    b.look = mix(b.look, look, 0.31)
    b.nod = mix(b.nod, wary ? -0.17 : tilt - 0.34 * b.gape, 0.17)
    b.crouch *= 0.85
    if (!wary && t >= nextCall && t >= quietUntil) {
      riverCall(b, t)
      nextCall = t + 19 + 31 * random()
    }
    if (!wary && !b.site.refuge && t >= quietUntil && t >= fedUntil && t >= until && t > lastAttempt + 0.27) {
      // Wind-ruffled water and low light slow visual acquisition rather
      // than changing the fish or faking missed collisions at the bill.
      const haze = 1 - (b.senses?.daylight ?? 1) + (b.senses?.mist ?? 0)
      lastAttempt = t + 0.55 * haze + 1.2 * max(0, (b.senses?.wind ?? 0.5) - 0.5)
      target = sight(b, hunt, habitat, t)
      if (target) state('focus', t, 0.59 + 0.7 * random())
    }
  }
  reset()
  return { bird: b, reset, step }
}
