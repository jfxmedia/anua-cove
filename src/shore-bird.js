import { clamp, land, rng, shore, smooth } from './coast.js'
import {
  angle,
  heading,
  distance,
  inCove,
  planFlight,
  positionAt,
  fly,
  supportAt,
  rethinkGap,
  lowPass,
} from './grackle-flight.js'
import { breakAway, pathBlocked } from './bird-clearance.js'
import { indexObstacles, nearby } from './collisions.js'
import { canopyIndex } from './grackle-canopy.js'
import { observePeer, peerClear } from './grackle-social.js'
import { canSee, observeWalker, inspectFruit, inspectGrips } from './grackle-sight.js'
import { initialHour } from './day.js'
import { settleBeat } from './grackle-landing.js'
import { activity, disturbance, landingRoom } from './grackle-day.js'
import { crossesPlayer, destinations, givingUp, probe, prySide, screened } from './grackle-choice.js'
import { inRange, rangeRadius, rangePerches, rangePatches } from './grackle-range.js'
import { inspectBank, leaveWater, resetWater, visitStream, waterNeeds } from './grackle-stream.js'
import { resetVoice, vocalize } from './grackle-voice.js'

const TAU = Math.PI * 2
const STEP = 1 / 60
const mix = (a, b, t) => a + (b - a) * t

// Initial feeding area if the beach is vacant. An occupied start uses
// a more distant surveyed ledge or feeding patch.
const home = { x: -3.22, z: 0.45 }

export function birdHabitat(colliders, branches, bed = land, expanded = null) {
  const contains = expanded ? inRange : inCove
  const trunks = expanded?.trunks
  if (trunks) indexObstacles(trunks)
  function overlaps(o, x, z) {
    const c = Math.cos(o.a),
      s = Math.sin(o.a)
    const dx = x - o.x,
      dz = z - o.z
    return ((dx * c - dz * s) / (o.rx + 0.14)) ** 2 + ((dz * c + dx * s) / (o.rz + 0.14)) ** 2 < 1
  }
  function blocked(x, y, z) {
    for (const o of nearby(colliders, x, z)) {
      if (o.kind !== 'tree' && (trunks || o.kind !== 'palm')) continue
      if (o.top < y - 0.12 || o.bottom > y + 0.12) continue
      if (overlaps(o, x, z)) return true
    }
    if (trunks)
      for (const o of nearby(trunks, x, z)) {
        if (o.top >= y - 0.12 && o.bottom <= y + 0.12 && overlaps(o, x, z)) return true
      }
    return false
  }
  function surface(x, z) {
    let y = bed(x, z)
    for (const o of nearby(colliders, x, z)) if (o.shape) y = Math.max(y, o.shape.height(x, z))
    return y
  }

  function clearGround(x, z, y = bed(x, z)) {
    if (!contains(x, z) || z < shore(x) - 0.4) return false
    if (expanded && y > 4) return false
    for (const o of nearby(colliders, x, z)) {
      if (o.shape) {
        if (o.shape.height(x, z) > y + 0.015) return false
      } else if ((o.kind === 'tree' || o.kind === 'palm') && (o.bottom ?? y) < y + 0.22) {
        if (overlaps(o, x, z)) return false
      }
    }
    return true
  }

  const perches = branches.filter(({ x, z, type }) => contains(x, z, type === 'palm' ? 0.16 : 0))
  const neighbors = [
    [-0.035, 0],
    [0.035, 0],
    [0, -0.035],
    [0, 0.035],
  ]
  for (const o of colliders) {
    if (o.kind !== 'rock' || !o.shape || !contains(o.x, o.z)) continue
    let best = null
    for (const u of [-0.35, 0, 0.35])
      for (const v of [-0.35, 0, 0.35]) {
        const x = o.x + u * o.rx,
          z = o.z + v * o.rz,
          y = o.shape.height(x, z)
        if (!contains(x, z) || !Number.isFinite(y) || y < bed(x, z) + 0.19 || surface(x, z) > y) continue
        // A broad enough ledge for both feet, clear of overlapping stone.
        if (neighbors.some(([dx, dz]) => Math.abs(surface(x + dx, z + dz) - y) > 0.026)) continue
        if (!best || y > best.y) best = { x, y, z, type: 'rock' }
      }
    if (best) perches.push(best)
  }
  if (!expanded) return { bed, surface, clearGround, perches }
  const discoverable = []
  return {
    bed,
    surface,
    clearGround,
    blocked,
    spring: expanded.spring,
    canopy: expanded.canopy?.length ? canopyIndex(expanded.canopy) : null,
    perches: rangePerches(perches, blocked, bed, discoverable),
    discoverable,
    patches: rangePatches(clearGround, bed, blocked, branches, true),
    range: rangeRadius,
    largeAnimals: new Set(),
  }
}

export class ShoreBird {
  constructor(habitat, level, seed = 28417, profile = null) {
    this.habitat = habitat
    this.level = level
    this.seed = seed
    this.profile = profile
    this.peers = []
    this.reset()
  }

  get peer() {
    return this.peers[0] ?? null
  }

  set peer(other) {
    this.peers = other ? [other] : []
  }

  reset() {
    this.random = rng(this.seed)
    // Gestures and gait can change without reseeding the feeding choices.
    this.motion = rng(this.seed ^ 0x4326)
    this.gaze = rng(this.seed ^ 0x9e37)
    this.balance = rng(this.seed ^ 0x5515)
    resetWater(this)
    resetVoice(this)
    this.landing = null
    this.routes = rng(this.seed ^ 0xb84)
    this.patches = new Map()
    this.patch = home
    this.lastScare = -Infinity
    this.scare = null
    this.day = activity(initialHour)
    this.night = false
    this.preen = this.groomSide = 0
    this.groomAt = this.vigilAt = Infinity
    this.roost = null
    this.pivot = this.bound = this.tilt = this.aim = this.lookTilt = this.lookPitch = 0
    this.blink = this.display = this.flick = this.hopLift = 0
    this.sleep = 0
    this.blinkIn = 1.3
    this.flickIn = 2
    this.sinceLanding = 1
    this.search = rng(this.seed ^ 0x677e)
    this.handling = rng(this.seed ^ 0x5381)
    this.pry = this.rake = 0
    this.food = new Map()
    this.effort = this.offGround = 0
    this.intent = 'forage'
    this.probed = this.found = false
    this.support = null
    this.watching = false
    this.displayAt = this.hesitate = Infinity
    this.pecks = 0
    this.pace = 0.48
    this.time = null
    this.accumulator = 0
    this.alarm = 0
    this.crowded = 0
    this.social = this.now = null
    this.visitors = []
    this.sightings = new Map()
    this.crop = new Map()
    this.grips = new Map()
    this.gripCursor = 7 * (this.profile?.id ?? 0)
    this.scanGripsAt = null
    this.inspectAt = this.retryAt = -Infinity
    this.nextRoute = this.exit = null
    this.missedRoutes = 0
    this.landingFold = 0
    this.sightAt = -Infinity
    this.seesPlayer = true
    this.target = this.site = this.flight = null
    this.visits = new Map()
    this.crowns = new Map()
    this.ripeAt = new Map()
    this.hunger = 0.52
    this.feedAt = Infinity
    this.bite = this.swallow = this.gape = 0
    this.yaw = 0.75
    this.pitch = this.bank = this.speed = this.travel = this.phase = 0
    this.anchor = null
    this.headYaw = this.headPitch = this.lookYaw = this.headTimer = 0
    this.position = { ...home, y: this.habitat.bed(home.x, home.z) }
    this.events = {
      ground: 0,
      calls: 0,
      sips: 0,
      baths: 0,
      flee: 0,
      swash: 0,
      launches: 0,
      landings: 0,
      branch: 0,
      rock: 0,
      palm: 0,
      hops: 0,
      pecks: 0,
      pries: 0,
      displays: 0,
      fruit: 0,
      finds: 0,
      transfers: 0,
      preens: 0,
      diversions: 0,
    }
    // Give the first resident a short pause while its neighbors
    // start looking around and feeding on individual schedules.
    if (this.profile?.id) {
      this.blinkIn += this.gaze() * 1.4
      this.flickIn += this.motion() * 2.1
      this.hunger = 0.38 + 0.34 * this.search()
    }
    this.setState('scan', this.profile?.id ? 0.45 + this.motion() * 1.6 : 1.2)
  }

  setState(state, time) {
    if (state === 'walk' || state === 'hop' || state === 'retreat') this.headTimer = 0
    if (this.pry) this.pry = this.rake = this.gape = 0
    this.state = state
    this.nextRoute = null
    this.age = 0
    this.decision = time
    if (state === 'peck') {
      this.events.pecks++
      this.probed = this.found = false
      this.pry = prySide(this, this.now)
      if (this.pry) this.decision += 0.19
    }
  }

  water(x, z, t) {
    return this.level(x, z, t) - this.habitat.bed(x, z)
  }

  ground(x, z, t, y = this.habitat.bed(x, z)) {
    return (
      this.habitat.clearGround(x, z, y) &&
      this.level(x, z, t) - y < 0.006 &&
      peerClear(this, { x, y, z })
    )
  }

  chooseGround(player, t, panic = false, wet = false) {
    const p = this.position
    // Pick a landing area first. Ground steps only search within the
    // current bout, so a bird never walks across the bay to a distant one.
    const origin = this.site ? this.patch : p
    const occupied = this.site && distance(origin, player) < 1.6
    let best = null,
      score = -Infinity
    for (let i = 0; i < 20; i++) {
      const a = this.random() * TAU
      const r = panic || wet || occupied ? 0.6 + this.random() * 1.8 : 0.2 + this.random() * 0.95
      const x = origin.x + Math.sin(a) * r,
        z = origin.z + Math.cos(a) * r
      const y = this.habitat.bed(x, z)
      if (!this.ground(x, z, t, y)) continue
      if (this.habitat.range && this.patch !== home && !wet && y < 0.16) continue
      const d = Math.hypot(x - player.x, z - player.z)
      if (d < (panic ? 2.1 : 1.55)) continue
      if (this.habitat.range && !wet && landingRoom(this, { x, y, z }, player, 0.75, -0.6) < 0) continue
      const safety = panic ? Math.min(d, 4) : wet ? (y - p.y) * 4 : 0
      const s =
        safety -
        Math.hypot(x - this.patch.x, z - this.patch.z) * 0.29 +
        this.random() * 0.48 -
        (crossesPlayer(p, x, z, player) ? 4 : 0)
      if (s > score) {
        score = s
        best = { x, z, y, type: 'sand' }
      }
    }
    return best
  }

  ripe(site, t) {
    return !!site.fruit && t >= (this.ripeAt.get(site) ?? -Infinity)
  }

  depart(player, t, reason) {
    if (t < this.retryAt) return false
    // Spread routine flight planning across fixed ticks. A single dense
    // crown used to trigger up to 15 swept routes in one render frame.
    // Immediate escapes still preempt the queue and try all five choices.
    const routine = reason === 'move' && this.habitat.canopy
    const choices = routine && this.nextRoute ? this.nextRoute :
      destinations(this, player, t, reason).slice(0, 5)
    // If foliage boxes us in, consider our last proven way out of the
    // tree, not just the best feeding sites. Never return to a wet patch.
    if (routine && !this.nextRoute && this.missedRoutes && this.exit) {
      const site = this.exit.site
      if ((!this.day.roost || site.type === 'palm') &&
        (site.type !== 'sand' || this.ground(site.x, site.z, t)))
        choices.unshift({ site, goal: this.day.roost ? 'roost' : site.type === 'sand' ? 'forage' : 'watch' })
    }
    this.nextRoute = null
    while (choices.length) {
      const { site, goal } = choices.shift()
      // Another bird may claim a grip while we consider the previous one.
      if (routine && (!peerClear(this, site) || landingRoom(this, site, player, 2) < 0 ||
        (this.senses?.crowding(site.x, site.y, site.z, 0.9) ?? 0) > 0.5 ||
        this.level(site.x, site.z, t) > site.y + 0.006)) continue
      if (this.launch(site, player)) {
        this.intent = goal
        return true
      }
      if (routine && choices.length) {
        this.nextRoute = choices
        return false
      }
    }
    if (routine) this.missedRoutes++
    else if (this.habitat.canopy) this.retryAt = t + 0.22
    return false
  }

  launch(to, player) {
    if (!to) return false
    const flight = planFlight(this, to, player)
    if (!flight) {
      // Try a different perch on the next decision if no clear route exists.
      if (to.type !== 'sand') this.visits.set(to, this.time ?? 0)
      return false
    }
    flight.landingRisk = this.senses?.risk?.(to.x, to.y, to.z) ?? 0
    // Blend out the current stance even if startled in mid-strike.
    flight.dip = this.state === 'peck' ? clamp(-this.headPitch / 0.78) ** 2 : 0
    flight.display = this.display
    flight.preen = this.preen
    this.preen = 0
    this.groomAt = Infinity
    flight.flick = this.flick
    flight.stride = this.speed
    this.feedAt = Infinity
    // A startle interrupts a reach without straightening the neck in one tick.
    flight.bite = this.bite
    flight.swallow = this.swallow
    flight.gape = this.gape
    flight.rake = this.rake
    leaveWater(this, this.now ?? 0, flight)
    this.bite = this.swallow = this.gape = 0
    flight.pivot = this.pivot
    flight.age = this.age
    flight.grip = this.support ?? this.site
    this.pivot = 0
    this.flight = flight
    this.nextRoute = null
    this.missedRoutes = 0
    this.target = this.site = this.support = this.anchor = null
    if (!this.display && this.sinceLanding > 0.16 && !this.landing) this.phase = 0
    this.headPitch = this.bound = this.hopLift = 0
    this.setState('flight', flight.duration)
    this.events.launches++
    return true
  }

  // A fixation has an island bearing. The neck counter-rotates as the
  // chest catches up, until a new glance or the limit of a comfortable turn.
  turnBy(change) {
    this.yaw += change
    this.headYaw = clamp(this.headYaw - change, -1.42, 1.42)
    this.lookYaw -= change
    if (Math.abs(this.lookYaw) > 1.4) this.headTimer = 0
  }

  // Keep the site identity for visit memory, even while its support moves.
  pin(t) {
    const p = supportAt(this.site, t)
    if (this.support) this.turnBy(angle(this.support.yaw, p.yaw))
    this.support = p
    Object.assign(this.position, { x: p.x, y: p.y, z: p.z })
  }

  land(t, player) {
    const { to } = this.flight
    const p = this.position
    this.site = to.type === 'sand' ? null : to
    this.exit = null
    if (to.type === 'branch' && this.habitat.canopy && !this.flight.diverted) {
      const { from, source, a, b, rise } = this.flight
      this.exit = { site: source ?? { ...from, type: 'sand', patch: this.patch }, a: b, b: a, rise }
    }
    this.headTimer = 0
    if (to.sample) {
      this.pin(t)
      this.anchor = { ...p }
    } else Object.assign(p, { x: to.x, y: to.y, z: to.z })
    // Keep the wings open through a touch-and-go if the ledge has flooded
    // or a walker reached the landing spot first.
    this.landing = this.flight.landing
    this.landingFold = this.bound
    this.speed = this.sinceLanding = this.bound = 0
    const flooded = this.site ? this.level(p.x, p.z, t) > p.y - 0.02 : !this.ground(p.x, p.z, t)
    if (
      (flooded ||
        (this.habitat.range
          ? landingRoom(this, p, player, 0.45, -0.5) < 0
          : distance(p, player) < 1.05)) &&
      this.depart(player, t, 'escape')
    )
      return
    if (this.site) this.visits.set(to, t)
    if (to.fruit) this.crop.set(to, { ripe: this.ripe(to, t), time: t })
    if (to.patch) {
      this.patch = to.patch
      this.patches.set(to.patch, t)
    }
    if (to.crown) {
      if (this.flight.source?.crown && to.crown !== this.flight.source.crown) this.events.transfers++
      this.crowns.set(to.crown, t)
    }
    if (!this.site) this.offGround = this.effort = 0
    this.events.landings++
    this.events[this.site ? to.type : 'ground']++
    this.flight = null
    this.feedAt =
      !this.night && this.ripe(to, t) && this.hunger > 0.22 ? 0.55 + 0.42 * this.motion() : Infinity
    this.displayAt =
      !this.peers.length && !Number.isFinite(this.feedAt) && this.motion() < 0.62
        ? 0.55 + this.motion() * 0.72
        : Infinity
    this.setState(
      this.site ? 'perch' : 'scan',
      this.site ? 2.3 + this.motion() * 2.8 : 0.4 + this.motion(),
    )
    if (to.edge && !flooded && !this.day.roost) inspectBank(this, to)
    if (this.site) {
      const shelter = to.shade > 0.38 || to.type === 'palm'
      if (shelter && this.day.roost) this.roost = to
      if (!this.day.roost && !Number.isFinite(this.feedAt) && shelter) {
        // A frightened bird waits in cover before resuming normal trips.
        if (this.intent === 'escape' && t - this.lastScare < 8)
          this.decision += 6 + 8 * (1 - (this.profile?.boldness ?? 0.5))
        this.decision += this.day.shade * (7 + this.routes() * 13)
        if (this.wet > 0.2 || this.routes() < 0.27 + 0.56 * this.day.shade) {
          this.groomAt = 1 + this.routes()
          this.groomSide = this.routes() < 0.5 ? -1 : 1
          this.displayAt = Infinity
          this.decision = Math.max(this.decision, this.groomAt + 1.95)
        }
      }
    }
  }

  // Inspect the raceme, jab, pinch off a morsel and lift the bill to
  // swallow. Only mark the site depleted at contact, never on approach.
  feed(t) {
    if (!Number.isFinite(this.feedAt)) return
    const time = this.age - this.feedAt
    this.bite = smooth(0, 0.17, time) * (1 - smooth(0.23, 0.42, time))
    this.swallow = smooth(0.32, 0.49, time) * (1 - smooth(0.58, 0.78, time))
    this.gape =
      smooth(0.07, 0.15, time) * (1 - smooth(0.17, 0.225, time)) +
      0.55 * smooth(0.37, 0.48, time) * (1 - smooth(0.49, 0.55, time))
    if (time >= 0.17 && this.ripe(this.site, t)) {
      this.hunger = 0.05
      this.ripeAt.set(this.site, t + 54 + this.motion() * 32)
      this.crop.set(this.site, { ripe: false, time: t })
      this.events.fruit++
      this.senses?.feed()
    }
    if (time > 0.78) this.feedAt = Infinity
  }

  // On a short change of direction the legs push off together. Check the
  // intervening sand before committing to a ballistic step.
  startHop() {
    const p = this.position,
      to = this.target
    if (distance(p, to) > 0.46 || Math.abs(p.y - to.y) > 0.07) return false
    for (let i = 1; i < 5; i++) {
      if (!this.habitat.clearGround(mix(p.x, to.x, i / 5), mix(p.z, to.z, i / 5))) return false
    }
    this.hopFrom = { ...p, yaw: this.yaw }
    this.setState('hop', 0.24 + this.motion() * 0.095)
    this.events.hops++
    return true
  }

  hop() {
    const from = this.hopFrom,
      to = this.target
    const seconds = this.decision - 0.08
    const s = clamp((this.age - 0.05) / seconds)
    const facing = from.yaw + angle(from.yaw, heading(from, to)) * smooth(0, 1, this.age / this.decision)
    this.turnBy(angle(this.yaw, facing))
    const p = this.position
    p.x = mix(from.x, to.x, s)
    p.z = mix(from.z, to.z, s)
    this.hopLift = 4 * s * (1 - s)
    p.y = Math.max(
      this.habitat.bed(p.x, p.z),
      mix(from.y, to.y, s) + 4.905 * seconds * seconds * s * (1 - s),
    )
    if (this.age >= this.decision) {
      this.target = null
      this.setState('scan', 0.22 + this.motion() * 0.52)
    }
  }

  walk(dt, t, wet, player) {
    const p = this.position,
      d = distance(p, this.target)
    const retreat = this.state === 'retreat'
    if (d < 0.03 || this.age >= this.decision) {
      this.target = null
      this.speed = 0
      if (retreat || wet || this.day.roost) this.setState('scan', 0.55 + this.random())
      else this.setState('peck', 0.26 + this.random() * 0.15)
      return
    }
    const turn = angle(this.yaw, heading(p, this.target))
    const pivot = clamp(turn, -10 * dt, 10 * dt)
    this.turnBy(pivot)
    // Shift weight from foot to foot when pivoting on the spot.
    this.pivot = mix(this.pivot, Math.abs(pivot) / (dt * 10), 0.52)
    // Accelerate in brief bouts, with a check before the final steps.
    const check = 1 - 0.82 * (1 - smooth(0, 0.14, Math.abs(this.age - this.hesitate)))
    const desired =
      (retreat ? 1.25 : this.pace * check) * Math.max(0, Math.cos(turn)) * smooth(0, 0.13, d)
    this.speed = mix(this.speed, desired, 1 - Math.exp(-18 * dt))
    const step = Math.min(d, this.speed * dt)
    const x = p.x + Math.sin(this.yaw) * step,
      z = p.z + Math.cos(this.yaw) * step
    const depth = this.water(x, z, t)
    if (
      this.habitat.clearGround(x, z) &&
      (wet || !this.habitat.range || landingRoom(this, { x, y: p.y, z }, player, 0.3, -0.95) >= 0) &&
      peerClear(this, { x, y: p.y, z }) &&
      (wet ? depth <= this.water(p.x, p.z, t) + 0.006 : depth < 0.01)
    ) {
      p.x = x
      p.z = z
      p.y = this.habitat.bed(x, z)
      this.travel += step
    } else {
      this.target = null
      this.setState('scan', 0.22)
      this.speed = 0
    }
  }

  // One fixed simulation clock for both render profiles. Camera inspection
  // never calls advance, and replaying a frame cannot advance the pose twice.
  advance(time, player, night = false, hour = night ? 0 : initialHour) {
    if (this.time !== null && time < this.time - 1e-9) this.reset()
    this.updateDay(time, player, hour)
    // Interleave decisions in resident order. A landing reservation must
    // be visible to the next bird even during a frame with multiple ticks.
    for (const peer of this.peers) {
      peer.updateDay(time, player, hour)
      peer.time = time
    }
    this.accumulator += Math.min(0.35, time - this.time)
    this.time = time
    while (this.accumulator + 1e-9 >= STEP) {
      this.accumulator -= STEP
      this.tick(STEP, time - this.accumulator, player)
      for (const peer of this.peers) peer.tick(STEP, time - this.accumulator, player)
    }
    // The frond is displaced at the exact frame time, also between fixed ticks.
    if (this.site?.sample) this.pin(time)
    for (const peer of this.peers) if (peer.site?.sample) peer.pin(time)
  }

  // Select the first daytime position from the existing survey. Do this
  // only on world entry, before the birds can be seen moving. A player
  // walking into the same space later has to be detected normally.
  settleIn(player, time) {
    const { perches, patches, largeAnimals } = this.habitat
    const visitors = [player, ...largeAnimals]
    const occupied = (p) => visitors.some((a) => landingRoom(this, p, a, 1, 0.25) < 0)
    const { x, y, z } = this.position
    if (!occupied(this.position) && peerClear(this, this.position) && this.level(x, z, time) < y - 0.08)
      return
    let best = null,
      cost = Infinity
    for (const p of [...perches, ...patches]) {
      if (p.type && p.type !== 'rock') continue
      if (occupied(p) || !peerClear(this, p) || this.level(p.x, p.z, time) >= p.y - 0.08) continue
      const cover = 4 * (p.shade ?? 0) + (screened(this.habitat, p, player, time) ? 5 : 0)
      const score = distance(this.patch, p) - cover
      if (score < cost) {
        best = p
        cost = score
      }
    }
    if (!best) return
    this.position = { x: best.x, y: best.y, z: best.z }
    this.yaw = heading(best, home)
    if (best.type === 'rock') {
      this.site = best
      this.visits.set(best, time)
      this.intent = 'watch'
      this.setState('perch', 2.2 + this.motion() * 2)
    } else this.patch = best
  }

  updateDay(time, player, hour) {
    const wasRoosting = this.day.roost
    this.day = activity(hour)
    // Cloud cover reduces midday shade seeking and the length of the rest.
    this.day.shade *= 1 - 0.6 * (this.senses?.overcast ?? 0)
    this.night = this.day.dark
    if (this.time === null) {
      this.nextCall += time
      this.nextWater += time
      this.time = time
      // Loading a sleeping island should reveal an already occupied roost.
      if (!this.day.roost && this.habitat.largeAnimals) this.settleIn(player, time)
      if (this.day.roost && this.habitat.range) {
        const roost = destinations(this, player, time, 'roost')[0]?.site
        if (roost) {
          this.intent = 'roost'
          this.site = this.roost = roost
          this.pin(time)
          this.yaw = this.support.yaw ?? this.yaw
          this.anchor = { ...this.position }
          this.sleep = this.blink = this.night ? 1 : 0
          this.setState('perch', 1)
        }
      }
    }
    if (wasRoosting && !this.day.roost) {
      this.nextCall = time + 1 + 12 * this.chatter()
      this.nextWater = time + 5 + 14 * this.wash()
    }
    if (wasRoosting !== this.day.roost && this.state !== 'flight') {
      this.nextRoute = null
      this.missedRoutes = 0
      this.groomAt = Infinity
      // Unfold from sleep before taking off, even after a clock jump.
      if (this.site || this.state === 'scan')
        this.decision = this.age + 0.7 + (this.profile?.id ? this.motion() * 1.6 : 0)
    }
  }

  look(dt, player, threat, companion = null) {
    const random = this.gaze
    const flying = this.state === 'flight'
    const peck = this.state === 'peck'
    const resting = this.night && (this.site?.type === 'palm' ||
      (this.site?.type === 'branch' && this.intent === 'roost'))
    // A recent close approach can leave a bird quietly watching from
    // overhead. Only extend the pause if the visitor is still visible
    // near the abandoned patch. Hunger and boldness shorten the wait.
    const guard = this.intent === 'escape' && this.site?.type === 'palm' && this.seesPlayer &&
      !this.day.roost && this.scare && this.hunger < 0.9 &&
      this.now - this.lastScare < 27 - 10 * (this.profile?.boldness ?? 0.5) &&
      distance(this.scare, player) < 8
    if (guard) this.decision = Math.max(this.decision, this.age + 1.6)
    if (resting && !Number.isFinite(this.vigilAt)) this.vigilAt = this.age + 28 + random() * 62
    if (!resting) this.vigilAt = Infinity
    const watch = this.age - this.vigilAt
    if (watch > 1.9) this.vigilAt = this.age + 36 + random() * 91
    const asleep = resting && watch < 0 && this.day.dawn < 0.32 && this.alarm < 0.1
    const groom = this.age - this.groomAt
    if (this.alarm > 0.08 || this.day.roost) this.groomAt = Infinity
    const strength = Number.isFinite(this.groomAt)
      ? smooth(0, 0.4, groom) * (1 - smooth(1.24, 1.73, groom))
      : 0
    if (strength > 0 && this.preen === 0) this.events.preens++
    this.preen += clamp(this.groomSide * strength - this.preen, -6 * dt, 6 * dt)
    this.headTimer -= dt
    this.blinkIn -= dt
    this.flickIn -= dt
    if (this.site && this.age >= this.feedAt - 0.28 && this.age < this.feedAt + 0.78) {
      this.lookYaw = 0
      this.lookPitch = 0.39
      this.lookTilt = this.age < this.feedAt ? -0.23 : 0
      this.headTimer = 0
    } else if (flying || peck || asleep || this.preen || this.bankVisit) {
      this.lookYaw = this.lookPitch = this.lookTilt = this.headTimer = 0
    } else if (companion && (threat > 5 || !this.seesPlayer)) {
      this.watching = false
      this.lookYaw = clamp(angle(this.yaw, heading(this.position, companion)), -1.32, 1.32)
      this.lookPitch = clamp(
        Math.atan2(this.position.y - companion.y, distance(this.position, companion)),
        -0.6,
        0.6,
      )
      this.lookTilt = 0.15
      this.headTimer = 0
    } else if (this.headTimer <= 0 || (this.alarm > 0 && !this.watching)) {
      this.watching = (guard && random() < 0.67) ||
        (threat < 18 && (this.alarm > 0 || (threat < 4 && random() < 0.29)))
      const scanning = this.state === 'scan' || this.state === 'perch'
      const direction = this.watching
        ? heading(this.position, player)
        : this.target
          ? heading(this.position, this.target)
          : this.yaw
      const look = clamp(
        angle(this.yaw, direction) + (this.watching ? 0 : (random() - 0.5) * (scanning ? 2.45 : 0.6)),
        -1.32,
        1.32,
      )
      if (Math.abs(look - this.lookYaw) > 0.72 && this.blinkIn > 0.22 && random() < 0.58)
        this.blinkIn = 0
      this.lookYaw = look
      this.lookPitch = this.watching
        ? this.site?.type === 'palm'
          ? clamp(Math.atan2(this.position.y - (player.y ?? 1.62), distance(this.position, player)), 0.1, 0.93)
          : -0.21
        : random() * 0.32 - (scanning ? 0.14 : 0.03)
      this.lookTilt = (random() - 0.5) * (this.watching ? 0.54 : 0.27)
      this.headTimer = random() < 0.19 ? 0.65 + random() * 0.86 : 0.16 + random() * 0.39
    } else if (
      this.watching &&
      Math.abs(angle(this.yaw + this.lookYaw, heading(this.position, player))) > 0.34
    ) {
      this.headTimer = 0
    }
    if (this.blinkIn < -0.105) this.blinkIn = 1.5 + random() * 3.6
    this.sleep = clamp(this.sleep + dt * (asleep ? 1.5 : -2.1))
    this.blink =
      this.sleep > 0 ? smooth(0, 1, this.sleep) : Math.sin(Math.PI * clamp(-this.blinkIn / 0.105))
    if (this.flickIn < -0.27) this.flickIn = 0.85 + random() * 3.6
    this.flick = asleep || flying ? 0 : Math.sin(Math.PI * clamp(-this.flickIn / 0.27)) ** 2
    this.aim = mix(this.aim, this.lookPitch, 0.28)
    this.tilt = mix(this.tilt, this.lookTilt, 0.31)
    if (!flying) {
      const change = this.lookYaw - this.headYaw
      this.headYaw += Math.abs(change) < 0.009 ? change : clamp(change * 0.68, -0.62, 0.62)
    }
    const display = this.site && !resting && !this.preen ? clamp((this.age - this.displayAt) / 0.78) : 0
    if (display > 0 && this.display === 0 && display < 1) this.events.displays++
    this.display = display >= 1 ? 0 : Math.sin(Math.PI * display) ** 2
  }

  escape(player, t, wet) {
    this.lastScare = t
    this.scare = { ...this.position }
    if (
      this.depart(player, t, 'escape') ||
      (!this.habitat.range && this.launch(this.chooseGround(player, t, true, wet), player))
    ) {
      vocalize(this, t, true)
      this.events.flee++
      return true
    }
    return false
  }

  // Recheck a low approach before committing the feet. A walker may have
  // entered the clearing since takeoff. Bank away without resetting the beat.
  checkApproach(t, player, blocked, intercept) {
    const f = this.flight,
      left = f.duration - this.age
    if (
      !blocked &&
      !intercept &&
      (f.diverted || left < 0.33 || this.age < f.push + 0.26 || this.bound > 0.12 || t < f.checkAfter)
    )
      return
    if (f.refused && t < f.checkAfter) return
    f.checkAfter = t + 0.12
    const safe =
      !blocked &&
      !intercept &&
      !lowPass(this, f, this.age, Math.min(this.age + 0.76, f.duration)) &&
      (left > 1.35 ||
        (landingRoom(this, f.to, player, left + 0.3, -0.35) >= 0 &&
          this.level(f.to.x, f.to.z, t) <= f.to.y + 0.006))
    // A newly heard flush beside the destination warrants a single
    // search for a quieter landing. Never displace a physical avoidance.
    const risk = this.senses?.risk
    if (safe) {
      if (!this.senses?.warning || !risk) return
      const danger = risk(f.to.x, f.to.y, f.to.z)
      if (danger < 0.32 || danger < (f.landingRisk ?? 0) + 0.2) return
      f.landingRisk = danger
    }
    const quieter = (site) => !safe || risk(site.x, site.y, site.z) < f.landingRisk - 0.18
    let redirect
    for (const { site } of destinations(this, player, t, 'divert').slice(0, 4)) {
      if (!quieter(site)) continue
      redirect = planFlight(this, site, player, true)
      if (redirect) break
    }
    const back = f.refuge ?? f.source ?? { ...f.from, type: 'sand' }
    if (!redirect) {
      // If the opening disappears and no forward refuge is clear, turn
      // back toward the departure support or a nearby dry landing.
      if (
        blocked &&
        !f.diverted &&
        peerClear(this, back) &&
        landingRoom(this, back, player, 1) >= 0 &&
        this.level(back.x, back.z, t) < back.y + 0.006
      )
        redirect = planFlight(this, back, player, true)
      if (!redirect)
        for (const { site } of destinations(this, player, t, 'escape').slice(0, 4)) {
          if (!quieter(site)) continue
          redirect = planFlight(this, site, player, true)
          if (redirect) break
        }
    }
    // A second interception can leave no site outside the normal
    // comfort distance. Keep body, terrain and flock clearance mandatory.
    if (!redirect && intercept) {
      for (const site of [back, f.to]) {
        if (!peerClear(this, site) || this.level(site.x, site.z, t) >= site.y + 0.006) continue
        redirect = planFlight(this, site, player, true, true)
        if (redirect) break
      }
      if (!redirect) f.refused = true
    }
    if (!redirect) return
    redirect.refuge = back
    this.intent = 'escape'
    if (!blocked && !safe) {
      this.lastScare = t
      this.scare = f.to
    }
    this.flight = redirect
    this.setState('flight', redirect.duration)
    this.events.diversions++
    return true
  }

  tick(dt, t, walker) {
    this.now = t
    waterNeeds(this, dt)
    vocalize(this, t)
    const player = observeWalker(this, walker, t)
    if (this.habitat.canopy && !this.night) {
      if (t >= this.inspectAt) inspectFruit(this, t)
      // Spread the five residents' sight checks across simulation ticks.
      this.scanGripsAt ??= t + (this.profile?.id ?? 0) * 0.075
      if (t >= this.scanGripsAt) {
        inspectGrips(this, t)
        this.scanGripsAt = t + 0.38
      }
    }
    this.age += dt
    this.sinceLanding += dt
    if (!this.flight && this.landing) settleBeat(this, dt)
    if (this.site) this.offGround = Math.min(32, this.offGround + dt)
    else if (!this.flight) this.effort += dt
    if (!this.night) this.hunger = Math.min(1, this.hunger + (dt * (this.flight ? 1.35 : 1)) / 49)
    if (this.site?.sample) {
      this.pin(t)
      // The feet follow even the fast gusts. Let the neck take up a few
      // millimetres of sway around a slower moving reference.
      if (this.anchor) {
        this.anchor.x = mix(this.anchor.x, this.position.x, 0.1)
        this.anchor.y = mix(this.anchor.y, this.position.y, 0.1)
        this.anchor.z = mix(this.anchor.z, this.position.z, 0.1)
      }
    }
    const p = this.position
    // A person passing beneath a crown is well out of reach.
    const high = this.site?.type === 'palm'
    const { threat, flee } = disturbance(this, player, t, dt)
    const social = observePeer(this, t, canSee)
    // A nearby flush raises vigilance, including a brief waking watch,
    // but doesn't supply a hidden player's location or relay the alarm.
    this.alarm = Math.max(clamp(this.alarm + social.alert), 0.38 * (this.senses?.alarm ?? 0))
    this.look(dt, player, threat, social.look ?? this.senses?.warning)
    if (this.state === 'flight') {
      const f = this.flight
      // A sighting can be stale or the strongest threat may be another
      // animal. Check the walker's body even during a flare or a go-around.
      const intercept =
        f.refused ||
        pathBlocked(p, walker, Math.min(0.56, f.duration - this.age + dt), (lead) =>
          positionAt(f, this.age - dt + lead, t - dt + lead),
        )
      if (intercept || this.habitat.range) {
        const blocked = !intercept && rethinkGap(this, t)
        if (this.checkApproach(t, intercept ? walker : player, blocked, intercept)) this.age = dt
        else if (f.refused) {
          const h = this.habitat
          const yaw = breakAway(
            p,
            walker,
            dt,
            (x, y, z) =>
              !h.blocked?.(x, y + 0.08, z) &&
              h.surface(x, z) < y &&
              !(h.canopy?.clearance(x, y + 0.08, z, t) < 0.14),
          )
          this.turnBy(clamp(angle(this.yaw, yaw), -14 * dt, 14 * dt))
          this.bound = 0
          this.phase += 2 * Math.PI * dt * f.rate
          this.pitch = mix(this.pitch, -0.32, 0.24)
          return
        }
      }
      if (fly(this, dt, t)) this.land(t, player)
      return
    }
    if (this.state === 'hop') return this.hop()
    this.bank = mix(this.bank, 0, dt * 15)
    this.pitch = mix(this.pitch, 0, dt * 15)
    const progress = clamp(this.age / this.decision)
    if (!this.target) this.pivot *= 0.55
    if (this.pry) {
      // Spread the jaws only once the tip is low, sweep, then close
      // around the exposed item before lifting or returning to a scan.
      this.headPitch = -0.78 * smooth(0, 0.3, progress) * (1 - smooth(0.59, 0.97, progress))
      this.gape = 0.9 * smooth(0.28, 0.4, progress) * (1 - smooth(0.46, 0.55, progress))
      this.rake = this.pry * smooth(0.31, 0.52, progress) * (1 - smooth(0.6, 0.87, progress))
    } else {
      this.headPitch =
        this.state === 'peck' ? -0.78 * smooth(0, 0.42, progress) * (1 - smooth(0.51, 1, progress)) : 0
    }
    const wet = this.site ? this.level(p.x, p.z, t) > p.y - 0.02 : this.water(p.x, p.z, t) > 0.007
    if (flee || social.flee) {
      if (this.escape(player, t, wet)) {
        if (flee) this.senses?.flush()
        return
      }
    }
    if (this.bankVisit && visitStream(this, dt, t, player)) return
    if (wet && this.state !== 'retreat') {
      this.events.swash++
      const target = this.chooseGround(player, t, false, true)
      if (this.site || !target) {
        if (this.depart(player, t, 'escape') || this.launch(target, player)) return
      } else {
        this.target = target
        this.headPitch = 0
        this.setState('retreat', 1.8)
      }
    }
    if (this.state === 'peck' && !this.probed && progress >= (this.pry ? 0.55 : 0.42)) {
      this.probed = true
      if (this.pry) this.events.pries++
      this.found = probe(this, t)
    }
    if (this.state === 'peck' && this.found)
      this.swallow = 0.57 * smooth(this.pry ? 0.68 : 0.55, 0.8, progress) * (1 - smooth(0.84, 0.99, progress))
    else if (!this.site) this.swallow = 0
    if (this.site) this.feed(t)
    if (this.target) return this.walk(dt, t, wet, player)
    if (this.age < this.decision) return
    // A blocked path to the communal stand needn't leave a bird awake
    // all night if it is already sheltered on a sturdy elevated branch.
    const refuge = this.day.roost && this.missedRoutes >= 2 && this.site?.type === 'branch' &&
      (this.intent === 'roost' || p.y > this.habitat.bed(p.x, p.z) + 0.8)
    if (this.day.roost && (high || refuge)) {
      this.roost = this.site
      this.intent = 'roost'
      return
    }
    if (this.site || this.day.roost || givingUp(this, t)) {
      if (this.day.roost && this.state === 'peck') this.setState('scan', 0.25)
      if (this.depart(player, t, 'move')) return
      if (this.nextRoute) {
        this.decision = this.age + 0.07
        return
      }
      // A blocked ascent under dense leaves calls for a different launch
      // point. Take a few safe steps, not endless retries from the same spot.
      if (!this.site && this.day.roost && this.missedRoutes >= 2 && !wet) {
        this.target = this.chooseGround(player, t, true)
        if (this.target) {
          this.pace = 0.8
          this.hesitate = Infinity
          this.setState('walk', 2.6)
          return
        }
      }
      if (this.site || this.day.roost) {
        this.decision = this.age + 0.75 + Math.min(6, this.missedRoutes * 0.85)
        return
      }
      this.effort *= 0.55
    }
    if (this.state === 'peck') {
      if (!this.pecks && this.motion() < 0.33) {
        this.pecks = 1
        this.yaw += 0.16 * (this.motion() - 0.5)
        this.setState('peck', 0.22 + this.motion() * 0.12)
      } else {
        this.pecks = 0
        this.setState('scan', 0.29 + this.random() * 1.32)
      }
    } else {
      if (this.random() < 0.28) this.setState('peck', 0.28 + this.random() * 0.13)
      else {
        this.target = this.chooseGround(player, t)
        this.pace = 0.35 + 0.46 * this.motion()
        this.hesitate = this.motion() < 0.5 ? 0.26 + this.motion() * 0.57 : Infinity
        if (this.target && this.travel > 0.15 && this.motion() < 0.55 && this.startHop()) return
        this.setState(this.target ? 'walk' : 'scan', this.target ? 2.6 : 0.5)
      }
    }
  }
}
