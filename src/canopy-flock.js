import { clamp, rng, smooth } from './coast.js'
import { isNight, wrapHour } from './day.js'
import { angle, distance, heading } from './grackle-flight.js'
import { breakAway } from './bird-clearance.js'
import { excursion, fly, intercepted } from './canopy-flight.js'
import { canopyCalls } from './canopy-calls.js'

const { min, max, abs, hypot, floor, sin } = Math
const gap = (a, b) => hypot(a.x - b.x, a.y - b.y, a.z - b.z)
const daylightLull = h => smooth(8.5, 11.5, h) * smooth(16.5, 14, h)

// Compress a crop cycle to six minutes of island simulation. A tree has
// one main crop, with a little variation between its outermost shoots.
// A picked fig stays gone until the next crop, even across a walk away.
function crops(sites) {
  const trees = [...new Set(sites.filter(p => p.fig).map(p => p.tree))]
  const fruit = new Map()
  for (const [i, p] of sites.entries()) {
    if (p.fig) fruit.set(p, { offset: 0.36 + trees.indexOf(p.tree) / trees.length +
      0.052 * sin(4.3 * i), picked: -Infinity })
  }
  function ripeness(site, t) {
    const crop = fruit.get(site)
    if (!crop) return 0
    const season = crop.offset + t / 360
    if (crop.picked >= floor(season)) return 0
    const age = season - floor(season)
    return smooth(0.02, 0.35, age) * smooth(0.87, 0.7, age)
  }
  function pick(site, t) {
    if (ripeness(site, t) < 0.76) return false
    const crop = fruit.get(site)
    crop.picked = floor(crop.offset + t / 360)
    return true
  }
  // A successful strike depletes a local hunting patch for both species.
  // This is an encounter estimate on real branches, not an insect solver.
  const hunted = new Map()
  function insects(site, t) {
    return smooth(12, 65, t - (hunted.get(site.tree) ?? -Infinity))
  }
  function reset() {
    for (const crop of fruit.values()) crop.picked = -Infinity
    hunted.clear()
  }
  return { ripeness, pick, reset, fruit, insects, hunted }
}

function watch(b, site, t, lull) {
  // Blue-gray Tanagers inspect foliage in short sequences of branch hops
  // (Snow & Snow 1971, p. 303). Only shorten an uninterrupted search.
  const searching = b.site && b.flight?.hop && !b.carry && t >= b.avoidUntil && t >= b.fedUntil
  if (site.tree !== b.site?.tree) {
    if (b.site) b.trees.set(b.site.tree, t)
    b.arrived = t
  }
  if (site !== b.site) b.hunted = false
  b.site = site
  b.visited.set(site, t)
  const pause = searching ? 0.62 + 1.7 * b.rand()
    : b.small ? 2.6 + 5.7 * b.rand() : 16 + 30 * b.rand()
  Object.assign(b, {
    x: site.x, y: site.y, z: site.z, yaw: site.yaw, pitch: 0, bank: 0,
    feed: 0, air: 0, open: 0, flight: null, insect: null, landed: t,
    scan: t, state: b.carry ? 'handle' : 'watch', aim: 0, bite: 0,
    next: t + (1 + 1.24 * lull) * pause,
  })
}

function danger(b, player, habitat) {
  const d = distance(b, player)
  const high = max(0, b.y - player.y)
  if (d > 16 || high > 11 || (b.y < player.y - 4 && d > 6)) return false
  const closing = ((b.x - player.x) * (player.vx || 0) +
    (b.z - player.z) * (player.vz || 0)) / max(0.1, d)
  // A noisy walker through the understory is more threatening to a low
  // bird. High foliage can screen a passer-by even at close ground range.
  const limit = (b.small ? 6.1 : 8) + 1.85 * clamp(closing, 0, 3.7)
    - 1.25 * (b.senses?.mist ?? 0) + 2 * (b.senses?.alarm ?? 0)
  return gap(b, player) < 2.75 ||
    (d + 0.94 * high < limit && habitat.visible(b, player))
}

function notice(b, mate, t, player, calls) {
  if (t - b.alarmAt < 3) return
  b.alarmAt = t
  b.events.alarms++
  b.senses?.flush()
  b.danger = { x: player.x, z: player.z }
  b.avoidUntil = t + 37 + b.rand() * 47
  b.cue = null
  calls.alarm(b, t)
  if (gap(b, mate) < (b.small ? 20 : 34) && t - mate.alarmAt > 3) {
    mate.alertAt = t + 0.19 + 0.57 * mate.rand()
    mate.danger = b.danger
    mate.avoidUntil = b.avoidUntil
  }
}

// Keep a bounded shortlist; dense lowland stands can have hundreds
// of valid tree grips. Do not ray-test every route in one frame.
function shortlist(options, site, score) {
  let i = options.length
  if (i === 6 && score <= options[i - 1].score) return
  const entry = i === 6 ? options[--i] : {}
  while (i && score > options[i - 1].score) {
    options[i] = options[i - 1]
    i--
  }
  entry.score = score
  entry.site = site
  options[i] = entry
}

function transfer(b, mate, t, player, habitat, crop, escape, roost = false, urgent = false) {
  const cautious = t < b.avoidUntil
  const options = []
  const neighbor = mate.flight?.to ?? mate.site
  const wind = smooth(0.5, 1, b.senses?.wind ?? 0)
  const food = b.senses?.food
  for (const site of b.sites) {
    if (site === b.site) continue
    const d2 = (site.x - b.x) ** 2 + (site.y - b.y) ** 2 + (site.z - b.z) ** 2
    if (d2 < 0.13 ** 2 || d2 > (b.small ? 24 ** 2 : 33 ** 2)) continue
    const span = Math.sqrt(d2)
    if (b.reserved?.(site)) continue
    if (gap(site, neighbor) < 0.48 || gap(site, mate) < 0.43) continue
    if (roost && site.cover <= b.site.cover + 0.08) continue
    const crowd = b.senses?.crowding(site.x, site.y, site.z, 2) ?? 0
    if (crowd > 0.76) continue
    const room = gap(site, player)
    if (room < 4.7 || (escape && room < min(13, gap(b, player) + 2))) continue
    const retreat = cautious && b.danger && distance(site, b.danger) < 10
    const recent = max(0, (b.visited.get(site) ?? -Infinity) + (b.small ? 38 : 96) - t)
    const separation = gap(site, neighbor)
    const fresh = !cautious && t > b.fedUntil && crop.ripeness(site, t) >= 0.76
    const shared = fresh && b.cue && b.cue.site.tree === site.tree
    const hop = b.small && b.site.twig && site.twig === b.site.twig && span < 0.65 &&
      abs(b.y - site.y) < 0.28
    // A whole fruiting crown is one feeding stop. A fig tree has many
    // adjacent grips and would otherwise win almost every new choice.
    const sameTree = b.site.tree === site.tree
    const rest = b.small ? 48 : 96
    const left = b.trees.get(site.tree) ?? -Infinity
    const depleted = sameTree ? smooth(10, 24, t - b.arrived) : smooth(rest, 8, t - left)
    // A loose pair trades the lead. The two trogons usually wait several
    // crowns apart. Repeated visits to the same limb lose their appeal.
    const spacing = b.small ? 0.32 * max(0, separation - 5) : 0.13 * abs(separation - 19)
    const cost = recent * (b.small ? 0.17 : 0.06) + abs(span - (b.small ? 6 : 13)) * 0.14
    const available = fresh ? 1 : crop.insects(site, t)
    const feeding = cautious || roost || t < b.fedUntil ? 0 :
      (available - 1) * 3 + (food ? 3 * food.strength * smooth(10, 1, gap(site, food)) * available : 0)
    const shelter = (roost ? 12 : 5 * wind) * site.cover - 0.09 * wind * span
    const risk = b.senses?.risk?.(site.x, site.y, site.z) ?? 0
    const score = feeding + shelter - 8 * risk - 5 * crowd + (escape ? min(18, room) * 0.45 : -spacing) - cost +
      (cautious ? 4.2 : b.small ? -0.5 : 2.0) * site.cover + (shared ? 4.5 : 0) +
      (fresh ? b.small ? 2.5 : 1.25 : 0) + (hop && !cautious ? 3.6 : 0) -
      (retreat ? 9 : 0) - 11 * depleted + 4.7 * b.rand()
    shortlist(options, site, score)
  }
  // If all distant grips are cut off, try banking back to the
  // departure branch, with the same route and occupancy checks.
  if (urgent && !b.reserved?.(b.site) && gap(b.site, neighbor) > 0.48 &&
      gap(b.site, mate) > 0.43 && gap(b.site, player) > 1.3) options.push({ site: b.site })
  for (const { site } of options) {
    // Also check the endpoint. A short hop can have no interior probe.
    if (!habitat.clear(site.x, site.y, site.z, 0.12)) continue
    const flight = excursion(b, site, t, habitat, mate, player)
    if (!flight) continue
    b.flight = flight
    b.cue = null
    b.insect = null
    b.state = flight.hop ? 'hop' : 'fly'
    b.events.moves++
    if (flight.hop) b.events.hops++
    if (b.small && !mate.flight && !escape && gap(site, mate) > 7)
      mate.next = min(mate.next, t + 0.62 + b.rand() * 1.1)
    return true
  }
  return false
}

function scan(b, t, dt) {
  if (b.cue && (b.cue.until < t || t < b.avoidUntil)) b.cue = null
  // Turn toward the bird that flushed, without inferring where a hidden
  // walker is or broadcasting a second warning.
  const warning = t - b.alarmAt > 3 && b.senses?.warning
  if (warning || b.cue) {
    const p = warning || b.cue.site
    b.targetLook = clamp(angle(b.yaw, heading(b, p)), -1.17, 1.17)
    b.targetNod = clamp(Math.atan2(b.y - p.y, distance(b, p)), -0.54, 0.8)
    b.scan = t
  } else if (t >= b.scan) {
    b.scan = t + (b.small ? 0.21 + b.rand() * 0.87 : 2.6 + b.rand() * 6.7)
    b.targetLook = (b.rand() - 0.5) * (b.small ? 2.27 : 1.3)
    b.targetNod = (b.rand() - 0.26) * (b.small ? 0.81 : 0.54)
  }
  const k = min(1, dt * (b.small ? 27 : 17))
  b.look += (b.targetLook - b.look) * k
  b.nod += (b.targetNod - b.nod) * k
  b.crouch = 0.43 * smooth(0.17, 0, t - b.landed)
}

export function canopyFlock(habitat) {
  // Keep both eastern pairs. The western shelf supports a second pair
  // of each species; only the tanagers use the low coastal scrub.
  const stands = [habitat.tanager, habitat.trogon]
  const lowland = [...new Set(habitat.lowland)]
  if (lowland.length >= 8) {
    stands.push(lowland)
    // Four distinct supports guarantee two even after both tanagers claim theirs.
    const woodland = lowland.filter(p => !p.scrub)
    if (woodland.length >= 4) stands.push(woodland)
  }
  const birds = Array.from({ length: 2 * stands.length }, (_, id) => ({
    id, small: id % 4 < 2, female: !!(id % 2), species: id % 4 < 2 ? 'tanager' : 'trogon',
  }))
  // Preserve seeded starts. The two western pairs can later use the
  // same woodland footholds, while the trogons still avoid scrub.
  const routes = stands.map((sites, i) => {
    const extra = habitat.grips?.[i === 0 ? 'tanager' : i === 1 ? 'trogon' : 'lowland']
    return extra?.length ? sites.concat(extra) : sites
  })
  for (const b of birds) Object.defineProperty(b, 'sites', { value: routes[b.id >> 1] })
  // Both lowland pairs share the same grips. Reserve a landing even
  // before the other bird is close enough to register as crowding.
  for (const bird of birds.slice(4)) {
    bird.reserved = site => {
      for (let i = 4; i < birds.length; i++) {
        const other = birds[i]
        if (other === bird) continue
        const grip = other.flight?.to ?? other.site
        if (grip === site || gap(grip, site) < 0.48) return true
      }
      return false
    }
  }
  const crop = crops([...habitat.tanager, ...habitat.trogon])
  const calls = canopyCalls(birds)

  function reset(t = 0, preserveCrop = false, first = 0, end = birds.length) {
    calls.reset(t, first, end)
    if (!preserveCrop) crop.reset()
    for (let i = first; i < end; i++) {
      const b = birds[i]
      b.active = true
      const rand = rng(1173 + 7919 * b.id + 73 * floor(t / 63))
      Object.assign(b, {
        rand, visited: new Map(), trees: new Map(), site: null, wet: 0,
        phase: 6 * rand(), crouch: 0, look: 0, nod: 0,
        blink: 0, blinkAt: t + 1 + rand() * 3, alertAt: Infinity, alarmAt: -Infinity,
        roosted: false, heardUntil: -Infinity, startledUntil: -Infinity,
        danger: null, avoidUntil: t, fedUntil: t, senseAt: t, carry: null, gulp: 0, hunted: false, cue: null,
        events: { alarms: 0, moves: 0, hops: 0, strikes: 0, figs: 0, swallowed: 0 },
      })
      // Independent of viewpoint. Start the second bird of each pair on
      // another support within answering distance, never on the first.
      const stand = stands[b.id >> 1]
      const sites = b.id < 6 ? stand : stand.filter(site => site !== birds[4].site &&
        site !== birds[5].site)
      const mate = b.female && birds[b.id - 1]
      const choices = mate ? sites.filter(p => gap(p, mate) > (b.small ? 1.1 : 9)
        && gap(p, mate) < (b.small ? 9 : 27)) : sites
      const pool = choices.length ? choices : sites.filter(p => p !== mate.site)
        .sort((a, b) => gap(a, mate) - gap(b, mate)).slice(0, 2)
      watch(b, pool[floor(rand() * pool.length)], t, 0)
    }
  }

  function update(b, mate, t, dt, player, night, lull, dusk) {
    if (t > b.blinkAt + 0.07) b.blinkAt = t + 1.6 + b.rand() * 4.7
    b.blink = max(0, 1 - abs(b.blinkAt - t) / 0.062)
    const check = t >= b.senseAt
    if (check) b.senseAt = t + 0.115
    if (b.flight) {
      const f = b.flight
      // A physical interception outranks alarm cooldown, visibility and
      // a hunting target. Never snap back to the old curve after pulling up.
      if (f.refused || intercepted(b, f, t - dt, player)) {
        if (!f.refused || check) {
          notice(b, mate, t, player, calls)
          if (transfer(b, mate, t, player, habitat, crop, true, false, true)) return
          f.refused = true
          b.insect = null
          b.state = 'fly'
          b.aim = b.feed = b.crouch = 0
        }
        const yaw = breakAway(b, player, dt, (x, y, z) => habitat.clear(x, y, z, 0.12))
        b.yaw += clamp(angle(b.yaw, yaw), -16 * dt, 16 * dt)
        b.phase += dt * 2 * Math.PI * (b.small ? 11.9 : 7.5)
        b.open = b.air = 1
        return
      }
      // Recheck an exposed landing after the player moves under it.
      if (check && f.end - t < 0.68 && f.end - t > 0.12 && gap(f.to, player) < 5.4 &&
          t - b.alarmAt > 3 && habitat.visible(f.to, player)) {
        notice(b, mate, t, player, calls)
        if (transfer(b, mate, t, player, habitat, crop, true)) return
      }
      const pursuing = f.hunt && !b.carry
      fly(b, t, dt)
      if (pursuing && b.carry) crop.hunted.set(b.site.tree, t)
      if (t >= f.end) watch(b, f.to, t, lull)
      return
    }
    // A sleeping bird wakes to an immediate disturbance, not a distant
    // walker. Let it finish swallowing rather than freezing with a full bill.
    if (night && check && gap(b, player) < 2.75) b.startledUntil = t + 4
    if (night && t >= b.startledUntil && !b.carry) {
      b.state = 'sleep'
      b.cue = null
      b.bite = 0
      b.look += (1.41 - b.look) * dt * 3
      b.nod = 0.25
      b.feed = 0
      b.blink = 1
      b.crouch = 0.6
      return
    }
    if (b.state === 'sleep') watch(b, b.site, t, lull)
    if (check) {
      const warned = t >= b.alertAt
      if (warned) b.alertAt = Infinity
      const direct = danger(b, player, habitat)
      const heard = !direct && !warned && t > b.heardUntil && (b.senses?.alarm ?? 0) > 0.32
      if (heard) {
        // An alarm conveys risk, not the unseen walker's precise location.
        // Do not rebroadcast or manufacture a new direct detection.
        b.heardUntil = t + 9
        b.avoidUntil = max(b.avoidUntil, t + 7)
        b.cue = null
        b.next = min(b.next, t + 0.24 + 0.7 * b.rand())
      }
      if (direct || (warned && distance(b, b.danger) < 14)) {
        if (direct) notice(b, mate, t, player, calls)
        if (transfer(b, mate, t, player, habitat, crop, true)) {
          b.bite = 0
          return
        }
        b.senseAt = t + 0.52
      }
    }
    if (b.state === 'handle') {
      const age = t - b.landed
      // A tanager works a fig in the bill before tipping it back.
      // Trogons take the captured insect straight down.
      const fruit = b.small && b.carry === 'fig'
      b.bite = fruit ? smooth(0, 0.05, age) * smooth(0.32, 0.26, age) *
        (0.5 - 0.5 * Math.cos(12 * Math.PI * age)) : 0
      b.gulp = fruit ? smooth(0.31, 0.59, age) : smooth(0.14, 0.48, age)
      b.nod = 0.27 * b.bite - 0.54 * sin(Math.PI * b.gulp)
      b.look *= 0.76
      if (b.gulp === 1) {
        b.events.swallowed++
        b.carry = null
        b.gulp = 0
        b.state = 'watch'
      }
      return
    }
    if (b.state === 'feed') {
      const u = (t - b.feeding) / 0.69
      b.feed = smooth(0, 0.46, u) * smooth(1, 0.59, u)
      if (u >= 0.48 && !b.carry && crop.pick(b.site, t)) {
        b.carry = 'fig'
        b.events.figs++
        b.senses?.feed()
        // A nearby partner can see a successful pluck. Check for
        // another ripe fruit when it actually chooses a landing.
        if (b.small && mate.state === 'watch' && t >= mate.avoidUntil && t >= mate.fedUntil) {
          const span = gap(b, mate)
          if (span < 11 && habitat.visible(b, mate)) {
            mate.cue = { site: b.site, until: t + 3 }
            mate.next = min(mate.next, t + 0.46 + 0.075 * span)
          }
        }
      }
      if (u >= 1) watch(b, b.site, t, lull)
      return
    }
    scan(b, t, dt)
    if (night) return
    if (dusk && t >= b.avoidUntil) {
      if (!b.roosted) {
        b.roosted = true
        if (b.site.cover < 0.65) transfer(b, mate, t, player, habitat, crop, false, true)
      }
      return
    }
    b.roosted = false
    if (t < b.next) return
    const calm = t >= b.avoidUntil && t >= b.fedUntil
    if (calm && crop.ripeness(b.site, t) > 0.8) {
      b.cue = null
      b.feeding = t
      b.fedUntil = t + 8 + 8 * b.rand()
      b.state = 'feed'
      return
    }
    // Snow & Snow (1971): Blue-gray Tanagers flutter up to take
    // insects from foliage. Trogons wait much longer before a sortie.
    const hunting = b.small ? (b.site.species === 'lowland' ? 0.28 : 0) : 0.68
    const visibility = 1 - 0.55 * (b.senses?.mist ?? 0) - 0.24 * (b.senses?.wind ?? 0)
    if (calm && hunting && !b.hunted && b.rand() < hunting * visibility * crop.insects(b.site, t)) {
      const sally = excursion(b, b.site, t, habitat, mate, player, true)
      if (sally) {
        b.flight = sally
        b.insect = { ...sally.prey }
        b.hunted = true
        b.state = 'hunt'
        b.fedUntil = t + 8
        return
      }
    }
    if (!transfer(b, mate, t, player, habitat, crop, false)) b.next = t + 2.2
  }

  function step(t, dt, player, hour) {
    const night = isNight(hour), lull = daylightLull(hour)
    const h = wrapHour(hour)
    for (const b of birds) {
      if (!b.active) continue
      const light = b.senses?.daylight ?? 1
      const resting = night || (h < 6.04 + 0.016 * b.id && b.state === 'sleep')
      const dusk = h > 17.68 + 0.019 * b.id || (h > 17 && light < 0.07)
      update(b, birds[b.id ^ 1], t, dt, player, resting, lull, dusk)
    }
    calls.step(t, player, hour)
    for (const b of birds) {
      b.gape = max(b.gape, 0.38 * b.feed, b.carry ? (0.28 + 0.27 * b.bite) * (1 - b.gulp) : 0)
    }
  }
  reset()
  return { birds, reset, step, crop }
}
