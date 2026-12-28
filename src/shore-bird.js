import { clamp, land, rng, shore, smooth } from './coast.js'
import { angle, heading, distance, inCove, planFlight, fly, supportAt } from './grackle-flight.js'
import { nearby } from './collisions.js'

const TAU = Math.PI * 2
const STEP = 1 / 60
const mix = (a, b, t) => a + (b - a) * t

// The dry shoulder of the opening beach, in view even in portrait. Keep every
// route inside the same convex patch, including the bend of an escape flight.
const home = { x: -3.22, z: 0.45 }

// Prefer a clear line past the walker even when the far end of a route
// looks safe. Leave room for the sideways bend in the actual flight.
function crossesPlayer(from, x, z, player) {
  const dx = x - from.x,
    dz = z - from.z
  const u = clamp(((player.x - from.x) * dx + (player.z - from.z) * dz) / (dx * dx + dz * dz || 1))
  // At very close range a side step can already start within a metre.
  // Judge whether the path makes that gap appreciably smaller.
  const clearance = Math.min(1, 0.9 * distance(from, player))
  return u > 0 && Math.hypot(from.x + u * dx - player.x, from.z + u * dz - player.z) < clearance
}

export function birdHabitat(colliders, branches, bed = land) {
  function surface(x, z) {
    let y = bed(x, z)
    for (const o of nearby(colliders, x, z)) if (o.shape) y = Math.max(y, o.shape.height(x, z))
    return y
  }

  function clearGround(x, z) {
    if (!inCove(x, z) || z < shore(x) - 0.4) return false
    const y = bed(x, z)
    for (const o of nearby(colliders, x, z)) {
      if (o.shape) {
        if (o.shape.height(x, z) > y + 0.015) return false
      } else if ((o.kind === 'tree' || o.kind === 'palm') && (o.bottom ?? y) < y + 0.22) {
        const c = Math.cos(o.a),
          s = Math.sin(o.a)
        const dx = x - o.x,
          dz = z - o.z
        if (((dx * c - dz * s) / (o.rx + 0.14)) ** 2 + ((dz * c + dx * s) / (o.rz + 0.14)) ** 2 < 1)
          return false
      }
    }
    return true
  }

  const perches = branches.filter(({ x, z, type }) => inCove(x, z, type === 'palm' ? 0.16 : 0))
  const neighbors = [
    [-0.035, 0],
    [0.035, 0],
    [0, -0.035],
    [0, 0.035],
  ]
  for (const o of colliders) {
    if (o.kind !== 'rock' || !o.shape || !inCove(o.x, o.z)) continue
    let best = null
    for (const u of [-0.35, 0, 0.35])
      for (const v of [-0.35, 0, 0.35]) {
        const x = o.x + u * o.rx,
          z = o.z + v * o.rz,
          y = o.shape.height(x, z)
        if (!inCove(x, z) || !Number.isFinite(y) || y < bed(x, z) + 0.19 || surface(x, z) > y) continue
        // A broad enough ledge for both feet, clear of overlapping stone.
        if (neighbors.some(([dx, dz]) => Math.abs(surface(x + dx, z + dz) - y) > 0.026)) continue
        if (!best || y > best.y) best = { x, y, z, type: 'rock' }
      }
    if (best) perches.push(best)
  }
  return { bed, surface, clearGround, perches }
}

export class ShoreBird {
  constructor(habitat, level, seed = 28417) {
    this.habitat = habitat
    this.level = level
    this.seed = seed
    this.reset()
  }

  reset() {
    this.random = rng(this.seed)
    // Gestures and gait can change without reseeding the feeding choices.
    this.motion = rng(this.seed ^ 0x4326)
    this.gaze = rng(this.seed ^ 0x9e37)
    this.night = false
    this.pivot = this.bound = this.tilt = this.aim = this.lookTilt = this.lookPitch = 0
    this.blink = this.display = this.flick = this.hopLift = 0
    this.sleep = 0
    this.blinkIn = 1.3
    this.flickIn = 2
    this.sinceLanding = 1
    this.departIn = 8.5 + 3 * this.motion()
    this.support = null
    this.watching = false
    this.displayAt = this.hesitate = Infinity
    this.pecks = 0
    this.pace = 0.48
    this.time = null
    this.accumulator = 0
    this.alarm = 0
    this.target = this.site = this.flight = null
    this.visits = new Map()
    this.crowns = new Map()
    this.lastClimb = null
    this.ripeAt = new Map()
    this.treeStops = 0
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
      flee: 0,
      swash: 0,
      launches: 0,
      landings: 0,
      branch: 0,
      rock: 0,
      palm: 0,
      hops: 0,
      pecks: 0,
      displays: 0,
      fruit: 0,
      transfers: 0,
    }
    this.setState('scan', 1.2)
  }

  setState(state, time) {
    if (state === 'walk' || state === 'hop' || state === 'retreat') this.headTimer = 0
    this.state = state
    this.age = 0
    this.decision = time
    if (state === 'peck') this.events.pecks++
  }

  water(x, z, t) {
    return this.level(x, z, t) - this.habitat.bed(x, z)
  }

  ground(x, z, t) {
    return this.habitat.clearGround(x, z) && this.water(x, z, t) < 0.006
  }

  chooseGround(player, t, panic = false, wet = false) {
    const p = this.position
    // Fly back toward the feeding patch from a perch. Walk to nearby patches
    // on the sand, with longer, uphill steps to escape a wash.
    const origin = this.site ? home : p
    const occupied = this.site && distance(home, player) < 1.6
    let best = null,
      score = -Infinity
    for (let i = 0; i < 20; i++) {
      const a = this.random() * TAU
      const r = panic || wet || occupied ? 0.6 + this.random() * 1.8 : 0.2 + this.random() * 0.95
      const x = origin.x + Math.sin(a) * r,
        z = origin.z + Math.cos(a) * r
      if (!this.ground(x, z, t)) continue
      const d = Math.hypot(x - player.x, z - player.z)
      if (d < (panic ? 2.1 : 1.55)) continue
      const y = this.habitat.bed(x, z)
      const safety = panic ? Math.min(d, 4) : wet ? (y - p.y) * 4 : 0
      const s =
        safety -
        Math.hypot(x - home.x, z - home.z) * 0.29 +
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

  pickPerch(player, t, panic, high = false) {
    let best = null,
      score = -Infinity
    for (const site of this.habitat.perches) {
      const palm = site.type === 'palm'
      // An overhead transfer can pass over a walker. Insist on a
      // different tree on this leg, even if the closest rib is unused.
      const transfer = this.site?.type === 'palm' && high && !panic
      if (transfer && (!palm || (site.crown && site.crown === this.site.crown))) continue
      const d = distance(site, this.position),
        safe = distance(site, player)
      if (
        site === this.site ||
        d < 1.2 ||
        (!palm && safe < 2.3) ||
        this.level(site.x, site.z, t) > site.y - 0.04
      )
        continue
      const recent = Math.max(0, 12 - (t - (this.visits.get(site) ?? -100)))
      const lastTree = this.crowns.get(site.crown) ?? -100
      const familiar = site.crown ? 3.6 * (1 - smooth(0, 32, t - lastTree)) : 0
      const repeat = !panic && !this.site && site.crown && site.crown === this.lastClimb
      const food = !panic && !high && this.ripe(site, t) ? 7 * this.hunger : 0
      const s =
        (palm ? (high ? 14 : -1.15) : 0) +
        food -
        familiar -
        (repeat ? 2.8 : 0) -
        0.12 * d +
        (panic ? Math.min(5, safe) * 0.45 + Math.min(2, site.y) * 0.4 : 0) -
        recent * 0.15 -
        (!transfer && crossesPlayer(this.position, site.x, site.z, player) ? 4 : 0) +
        this.random() * 1.6
      if (s > score) {
        score = s
        best = site
      }
    }
    return best
  }

  launch(to, player) {
    if (!to) return false
    const flight = planFlight(this, to, player)
    if (!flight) return false
    // Blend out the current stance even if startled in mid-strike.
    flight.dip = this.state === 'peck' ? clamp(-this.headPitch / 0.78) ** 2 : 0
    flight.display = this.display
    flight.flick = this.flick
    flight.stride = this.speed
    this.feedAt = Infinity
    // A startle interrupts a reach without straightening the neck in one tick.
    flight.bite = this.bite
    flight.swallow = this.swallow
    flight.gape = this.gape
    this.bite = this.swallow = this.gape = 0
    flight.pivot = this.pivot
    flight.age = this.age
    flight.grip = this.support ?? this.site
    this.pivot = 0
    this.flight = flight
    this.target = this.site = this.support = this.anchor = null
    if (!this.display && this.sinceLanding > 0.16) this.phase = 0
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
    this.headTimer = 0
    if (to.sample) {
      this.pin(t)
      this.anchor = { ...p }
    } else Object.assign(p, { x: to.x, y: to.y, z: to.z })
    // Keep the wings open through a touch-and-go if the ledge has flooded
    // or a walker reached the landing spot first.
    this.speed = this.sinceLanding = this.bound = 0
    const flooded = this.site ? this.level(p.x, p.z, t) > p.y - 0.02 : !this.ground(p.x, p.z, t)
    if (
      (flooded || (to.type !== 'palm' && distance(p, player) < 1.05)) &&
      this.launch(this.pickPerch(player, t, true), player)
    )
      return
    if (this.site) this.visits.set(to, t)
    if (!this.flight.source && to.type === 'palm') this.lastClimb = to.crown
    if (to.crown) {
      if (this.flight.source?.crown && to.crown !== this.flight.source.crown) this.events.transfers++
      this.crowns.set(to.crown, t)
    }
    this.treeStops = this.site ? this.treeStops + 1 : 0
    this.events.landings++
    this.events[this.site ? to.type : 'ground']++
    this.flight = null
    this.feedAt =
      !this.night && this.ripe(to, t) && this.hunger > 0.22 ? 0.55 + 0.42 * this.motion() : Infinity
    this.displayAt =
      !Number.isFinite(this.feedAt) && this.motion() < 0.62 ? 0.55 + this.motion() * 0.72 : Infinity
    this.departIn = 5 + this.motion() * 9
    this.setState(
      this.site ? 'perch' : 'scan',
      this.site ? 2.3 + this.motion() * 2.8 : 0.4 + this.motion(),
    )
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
      this.events.fruit++
    }
    if (time > 0.78) this.feedAt = Infinity
  }

  leavePerch(player, t, high) {
    // Use the crown as a lookout. A moving observer on the feeding patch
    // or a recent scare favours another high refuge before descending.
    const guarded = distance(player, home) < 1.85 || this.alarm > 0.1
    const explore = this.treeStops === 1 && this.motion() < 0.74
    let next
    if (high && (guarded || explore) && this.treeStops < 3) next = this.pickPerch(player, t, false, true)
    if (!next && high && this.treeStops < 3 && this.hunger > 0.32 && !guarded) {
      const candidate = this.pickPerch(player, t, false)
      if (candidate?.fruit && this.ripe(candidate, t)) next = candidate
    }
    if (!next && this.treeStops < 3 && guarded && !high) next = this.pickPerch(player, t, false, true)
    if (next && this.launch(next, player)) return
    if (!this.launch(this.chooseGround(player, t) ?? this.pickPerch(player, t, false), player))
      this.decision += 1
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

  walk(dt, t, wet) {
    const p = this.position,
      d = distance(p, this.target)
    const retreat = this.state === 'retreat'
    if (d < 0.03 || this.age >= this.decision) {
      this.target = null
      this.speed = 0
      if (retreat || wet) this.setState('scan', 0.55 + this.random())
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
  advance(time, player, night = false) {
    if (this.time !== null && time < this.time - 1e-9) this.reset()
    this.night = night
    if (this.time === null) this.time = time
    this.accumulator += Math.min(0.35, time - this.time)
    this.time = time
    while (this.accumulator + 1e-9 >= STEP) {
      this.accumulator -= STEP
      this.tick(STEP, time - this.accumulator, player)
    }
    // The frond is displaced at the exact frame time, also between fixed ticks.
    if (this.site?.sample) this.pin(time)
  }

  look(dt, player, threat) {
    const random = this.gaze
    const flying = this.state === 'flight'
    const peck = this.state === 'peck'
    const asleep = this.night && this.site?.type === 'palm'
    this.headTimer -= dt
    this.blinkIn -= dt
    this.flickIn -= dt
    if (this.site && this.age >= this.feedAt - 0.28 && this.age < this.feedAt + 0.78) {
      this.lookYaw = 0
      this.lookPitch = 0.39
      this.lookTilt = this.age < this.feedAt ? -0.23 : 0
      this.headTimer = 0
    } else if (flying || peck || asleep) {
      this.lookYaw = this.lookPitch = this.lookTilt = this.headTimer = 0
    } else if (this.headTimer <= 0 || (this.alarm > 0 && !this.watching)) {
      this.watching = this.alarm > 0 || (threat < 4 && random() < 0.29)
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
          ? 0.44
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
    this.sleep = clamp(this.sleep + dt * (asleep ? 4 : -8))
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
    const display = this.site && !asleep ? clamp((this.age - this.displayAt) / 0.78) : 0
    if (display > 0 && this.display === 0 && display < 1) this.events.displays++
    this.display = display >= 1 ? 0 : Math.sin(Math.PI * display) ** 2
  }

  tick(dt, t, player) {
    this.age += dt
    this.sinceLanding += dt
    this.departIn -= dt
    if (!this.night) this.hunger = Math.min(1, this.hunger + dt / 49)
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
    const threat = high ? Math.hypot(distance(p, player), p.y - (player.y ?? 0)) : distance(p, player)
    const closing =
      ((p.x - player.x) * (player.vx || 0) + (p.z - player.z) * (player.vz || 0)) /
      Math.max(0.01, threat)
    this.alarm = clamp(this.alarm + dt * (threat < 1.1 || (closing > 0.45 && threat < 2.75) ? 3 : -0.8))
    this.look(dt, player, threat)
    if (this.state === 'flight') {
      if (fly(this, dt, t)) this.land(t, player)
      return
    }
    if (this.state === 'hop') return this.hop()
    this.bank = mix(this.bank, 0, dt * 15)
    this.pitch = mix(this.pitch, 0, dt * 15)
    const progress = clamp(this.age / this.decision)
    if (!this.target) this.pivot *= 0.55
    this.headPitch =
      this.state === 'peck' ? -0.78 * smooth(0, 0.42, progress) * (1 - smooth(0.51, 1, progress)) : 0
    const wet = this.site ? this.level(p.x, p.z, t) > p.y - 0.02 : this.water(p.x, p.z, t) > 0.007
    const flee = threat < 1.1 || (threat < 2.1 && closing > 0.45)
    if (flee && this.alarm > 0.2) {
      if (
        this.launch(
          this.pickPerch(player, t, true, !high) ?? this.chooseGround(player, t, true, wet),
          player,
        )
      ) {
        this.events.flee++
        return
      }
    }
    if (wet && this.state !== 'retreat') {
      this.events.swash++
      const target = this.chooseGround(player, t, false, true)
      if (this.site || !target) {
        if (this.launch(this.pickPerch(player, t, true) ?? target, player)) return
      } else {
        this.target = target
        this.headPitch = 0
        this.setState('retreat', 1.8)
      }
    }
    if (this.site) this.feed(t)
    if (this.target) return this.walk(dt, t, wet)
    if (this.age < this.decision) return
    if (this.night && high) return
    if (this.night || (!this.site && this.departIn <= 0)) {
      const preferPalm = this.night || !this.events.palm || this.motion() < 0.46
      const site = this.pickPerch(player, t, false, preferPalm)
      if (site && (!this.night || site.type === 'palm') && this.launch(site, player)) return
      this.departIn = 1.6
    }
    if (this.site) {
      this.leavePerch(player, t, high)
    } else if (this.state === 'peck') {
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
