import { clamp, rng, smooth } from './coast.js'
import { isNight } from './day.js'
import { creekAt, creekPath } from './jungle-creek.js'
import { angle, heading, supportAt } from './grackle-flight.js'
import { clearLine } from './grackle-sight.js'
import { breakAway, crossesPlayer } from './bird-clearance.js'
import { advance, blocked, clear, gap, trajectory, turn } from './tody-flight.js'

const eye = b => ({ x: b.x, y: b.y + 0.04, z: b.z })

// Distance to surprise depends on closing speed, whether a leaf hides the
// bird, and whether the walker is visible. A very close rustle works in
// darkness too. A passing bird's alarm never becomes a new direct sighting.
function danger(b, h, player, t, night) {
  let danger = null, best = 0
  const from = eye(b)
  function notice(actor) {
    const dx = b.x - actor.x, dz = b.z - actor.z
    const d = Math.hypot(dx, dz, b.y - (actor.y ?? 1.62))
    if (d > 7) return
    const closing = ((actor.vx || 0) * dx + (actor.vz || 0) * dz) / (d || 1)
    const range = 3.85 + clamp(closing, -0.35, 2.5) - 1.22 * b.site.cover - (b.senses?.mist ?? 0)
    const nearby = 1.52 + 0.3 * clamp(closing)
    if (d > nearby) {
      if (night || d > range || b.blink > 0.7) return
      const to = { x: actor.x, y: actor.y ?? 1.62, z: actor.z }
      if (!clearLine(h, from, to, t) || h.crossesLeaf?.(from, to, t)) return
    }
    if (range / d > best) {
      best = range / d
      danger = actor
    }
  }
  notice(player)
  if (h.largeAnimals) for (const actor of h.largeAnimals) notice(actor)
  return danger
}

function watch(b, t, dt) {
  const p = b.support, cue = b.threat ?? b.senses?.warning
  const yaw = p.yaw + (Math.cos(p.yaw - b.yaw) < 0 ? Math.PI : 0)
  turn(b, yaw, dt)
  if (cue) {
    b.aim = clamp(angle(b.yaw, heading(b, cue)), -1.22, 1.22)
    b.tilt = clamp((b.y - cue.y) / (gap(b, cue) || 1), -0.5, 0.7)
    b.scan = t
  } else if (t >= b.scan) {
    b.scan = t + 0.16 + b.rand() ** 2 * 0.8
    b.aim = (b.rand() - 0.5) * 2.44
    b.tilt = b.rand() * 0.93 - 0.28
    if (b.rand() < 0.42) b.flick = t
  }
  const age = t - b.flick
  const flick = Math.sin(Math.PI * clamp(age / 0.28))
  b.tail = 0.15 + 0.73 * flick
  b.wag = flick * Math.sin(24 * age) * Math.sign(b.aim)
  b.look += (b.aim - b.look) * Math.min(1, 35 * dt)
  b.nod += (b.tilt - b.nod) * Math.min(1, 25 * dt)
  b.crouch = Math.max(0.68 * smooth(0.12, 0, t - b.landed), 0.43 * smooth(0.09, 0, b.next - t))
  if (t > b.blinkAt + 0.084) b.blinkAt = t + 1.6 + 4 * b.rand()
  b.blink = Math.sin(Math.PI * clamp((t - b.blinkAt) / 0.084))
}

// Keep a single pair within the surveyed lower-stream thicket. Each plant
// gets a shared, slowly recovering chance of finding another small insect.
export function todyPair(sites, h, level = () => -Infinity, seed = 9513) {
  const mouth = creekPath[0]
  const patches = new Map()
  const grips = []
  for (const site of sites) {
    const { x, y, z, plant } = site
    if (!clear(h, x, y, z, 0) || level(x, z, 0) >= y - 0.06) continue
    const bank = creekAt(x, z)?.bank ?? 5
    if (!patches.has(plant)) patches.set(plant, { eaten: -Infinity })
    grips.push({ site, patch: patches.get(plant), edge: smooth(4.5, 0, Math.abs(bank)),
      inland: Math.hypot(x - mouth.x, z - mouth.z) })
  }
  const birds = []
  function start(t) {
    const random = rng(seed + Math.floor(t))
    const homes = []
    for (let id = 0; id < 2; id++) {
      let best = -Infinity, home
      for (const g of grips) {
        const { site } = g
        const d = id ? gap(homes[0].site, site) : 0
        if (id && d < 0.45) continue
        const score = g.edge - 0.23 * g.inland + random() * 0.68 + 0.18 * site.cover -
          (id ? 0.45 * Math.abs(d - 1.35) : 0) - (site.kind === 'vine' ? 0.25 : 0)
        if (score > best) {
          best = score
          home = g
        }
      }
      if (!home) return []
      homes.push(home)
    }
    return homes
  }
  function reset(t = 0) {
    for (const patch of patches.values()) patch.eaten = -Infinity
    const homes = start(t)
    for (const [id, home] of homes.entries()) {
      const b = birds[id] ??= { id, species: 'tody-flycatcher' }
      const site = home.site, p = supportAt(site, t)
      const rand = rng(seed + id * 7319 + Math.floor(t))
      Object.assign(b, { site, patch: home.patch, support: p, rand, active: true, state: 'watch',
        x: p.x, y: p.y, z: p.z, yaw: p.yaw + id * Math.PI, pitch: 0, bank: 0, phase: rand() * 6.28,
        air: 0, open: 0, crouch: 0, look: 0, nod: 0, aim: 0, tilt: 0, blink: 0, blinkAt: t + rand() * 3,
        feed: 0, wet: 0, tail: 0, wag: 0, gape: 0, voice: null, alarmAt: -Infinity,
        flight: null, previous: null, threat: null, scan: t, flick: t, inspect: t,
        next: t + 0.38 + rand(), landed: t, escape: false, attempts: 0, refugeUntil: t, retry: t })
    }
  }

  function choose(b, mate, t, player, flee) {
    const { senses, threat } = b
    const goal = mate.flight?.to ?? mate.site
    const hop = !flee && b.rand() < 0.59
    const shortlist = []
    const storm = senses?.wind ?? 0
    for (const g of grips) {
      const s = g.site
      if ((!b.escape && s === b.site) || s === goal || gap(goal, s) < 0.31) continue
      const d = gap(b, s)
      if (d < (flee && !b.escape ? 0.64 : 0.095) || d > (flee ? 7.5 : 4.8)) continue
      const jump = hop && s.plant === b.site.plant && d <= 0.36 && Math.abs(s.y - b.y) < 0.12
      const risk = senses?.risk(s.x, s.y, s.z) ?? 0
      const separation = gap(goal, s)
      let score = b.rand() + s.cover * (storm + (flee ? 1.6 : 0.14)) -
        2.1 * risk - Math.max(0, separation - 3.3) * 0.31 - (s === b.previous ? 0.87 : 0)
      if (flee) {
        if (threat) {
          const gain = gap(s, threat) - gap(b, threat)
          if (gain < 0.55 && (!b.escape || gap(s, threat) < 3.2)) continue
          score += 0.59 * Math.min(4, gain)
        }
        score += clamp(s.y - b.y, -1, 1) * 0.55 + (s.kind === 'vine' ? 0.42 : 0) - 0.14 * d
      } else {
        if (gap(player, s) < 3.9 - s.cover || d < 0.25 && !jump) continue
        const food = senses?.food
        if (food) score += 0.7 * food.strength * smooth(2.6, 0.4, gap(food, s))
        score += g.edge * 0.38 - 0.18 * d + (jump ? 1.65 : 0) +
          (s.kind === 'vine' ? 0 : 0.54 * smooth(0, 22, t - g.patch.eaten))
      }
      // A blocked bird first tries a nearby grip, then rotates through
      // fresh alternatives. Dense cover can hide all the best ten.
      if (b.attempts) score = b.attempts % 2 ? -d : b.rand()
      if (shortlist.length === 10 && score <= shortlist[9].score) continue
      score -= 1.5 * (senses?.crowding(s.x, s.y, s.z, 0.65) ?? 0)
      let i = 0
      while (i < shortlist.length && score <= shortlist[i].score) i++
      shortlist.splice(i, 0, { g, score, jump })
      if (shortlist.length > 10) shortlist.pop()
    }
    for (const { g, jump } of shortlist) {
      const f = trajectory(b, g.site, t, jump, flee)
      const p = supportAt(g.site, f.end)
      if (Math.abs(p.slope) > 0.76 || p.y < level(p.x, p.z, f.end) + 0.06 ||
          blocked(b, f, mate, h, player, t, true)) continue
      b.flight = f
      b.state = jump ? 'hop' : 'fly'
      b.feed = b.blink = 0
      b.escape = false
      b.attempts = 0
      if (flee) b.refugeUntil = f.end + 1.2 + 2 * b.rand()
      return true
    }
    return false
  }
  reset()
  return { birds, reset, step }

  function step(t, dt, player, hour) {
    for (const b of birds) update(b, birds[b.id ^ 1], t, dt, player, isNight(hour))
  }

  function update(b, mate, t, dt, player, night) {
    if (b.flight) {
      const f = b.flight
      if (!blocked(b, f, mate, h, player, t - dt, false)) {
        advance(b, t, dt)
        if (t < f.end) return
        b.previous = b.site
        b.site = f.to
        b.patch = patches.get(b.site.plant)
        b.flight = null
        b.state = 'watch'
        b.flick = b.landed = t
        b.next = Math.max(b.refugeUntil, t + 0.24 + b.rand() ** 2 * 1.42)
        b.inspect = t
      } else {
        b.flight = null
        b.escape = true
        b.retry = t
      }
    }
    if (b.escape) {
      if (t >= b.retry) {
        b.threat = danger(b, h, player, t, false)
        if (choose(b, mate, t, player, true)) return
        b.attempts++
        b.retry = t + 0.12
      }
      // Separate from the actual threat. If foliage closed instead,
      // turn back toward the launch plant and search around the snag.
      const free = (x, y, z) => clear(h, x, y, z, t) && gap(mate, { x, y, z }) > 0.18 &&
        !h.crossesLeaf?.(eye(b), { x, y: y + 0.04, z }, t)
      if (b.threat) {
        turn(b, breakAway(b, b.threat, dt, free), dt)
      } else {
        const yaw = heading(b, b.site) + Math.sin(b.attempts * 2.4) * 1.2
        turn(b, yaw, dt)
        const x = b.x + 1.9 * Math.sin(b.yaw) * dt, z = b.z + 1.9 * Math.cos(b.yaw) * dt
        const y = b.y + clamp(b.site.y + 0.38 - b.y, -1, 1) * dt
        if (free(x, y, z) && !crossesPlayer(b, { x, y, z }, player, 0, dt)) Object.assign(b, { x, y, z })
      }
      b.state = 'fly'
      b.air = b.open = 1
      b.feed = b.blink = 0
      b.phase += dt * 86
      return
    }
    const p = b.support = supportAt(b.site, t)
    b.x = p.x
    b.y = p.y
    b.z = p.z
    if (t >= b.inspect) {
      b.inspect = t + 0.096
      b.threat = danger(b, h, player, t, night)
      const unstable = Math.abs(p.slope) > 0.81 || level(p.x, p.z, t) >= p.y - 0.035
      const alarm = !night && b.senses?.alarm > 0.58 && b.senses.warning && t >= b.refugeUntil
      if (b.threat || unstable || alarm) {
        if (b.threat && t - b.alarmAt > 2) {
          b.alarmAt = t
          b.senses?.flush()
        }
        if (choose(b, mate, t, player, true)) return
        if (unstable || (b.threat && gap(b, b.threat) < 1.56)) {
          b.escape = true
          b.retry = t
          return
        }
        b.next = t + 0.5
        b.inspect = t + 0.24
      }
    }
    if (night) {
      b.state = 'sleep'
      b.blink = 1
      b.look = 1.28
      b.nod = 0.42
      b.tail = b.wag = b.feed = 0
      b.crouch = 0.68
      return
    }
    if (b.state === 'sleep') {
      b.state = 'watch'
      b.next = t + b.rand()
    }
    watch(b, t, dt)
    if (b.state === 'feed') {
      b.feed = Math.sin(Math.PI * clamp((t - b.strike) / 0.22)) ** 2
      if (t < b.strike + 0.22) return
      b.feed = 0
      b.state = 'watch'
      b.next = t + 0.48 + b.rand()
    }
    if (t < b.next) return
    const forage = b.site.kind !== 'vine' && !b.senses?.warning &&
      b.rand() < 0.62 * smooth(0, 22, t - b.patch.eaten) * (1 - 0.6 * (b.senses?.wind ?? 0))
    if (forage) {
      b.state = 'feed'
      b.strike = t
      if (b.rand() < 0.74) {
        b.patch.eaten = t
        b.senses?.feed()
      }
    } else if (b.rand() < 0.19 + 0.26 * (b.senses?.wind ?? 0) ||
        !choose(b, mate, t, player, false)) {
      b.next = t + 0.34 + b.rand() ** 2 * 3.2
    }
  }
}
