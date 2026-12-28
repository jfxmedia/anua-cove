import { clamp, land, rng, shore, smooth } from './coast.js'
import { nearby } from './collisions.js'

const TAU = Math.PI * 2
const STEP = 1 / 60
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
const angle = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a))
const heading = (a, b) => Math.atan2(b.x - a.x, b.z - a.z)
const mix = (a, b, t) => a + (b - a) * t

// The dry shoulder of the opening beach, in view even in portrait. Keep every
// route inside the same convex patch, including the bend of an escape flight.
const home = { x: -3.22, z: 0.45 }
const inCove = (x, z) => Math.hypot(x + 4.25, z - 2.25) <= 6.8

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

  const perches = branches.filter(({ x, z }) => inCove(x, z))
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
    this.time = null
    this.accumulator = 0
    this.alarm = 0
    this.target = this.site = this.flight = null
    this.visits = new Map()
    this.yaw = 0.75
    this.pitch = this.bank = this.speed = this.travel = this.phase = 0
    this.headYaw = this.headPitch = this.lookYaw = this.headTimer = 0
    this.position = { ...home, y: this.habitat.bed(home.x, home.z) }
    this.events = { ground: 0, flee: 0, swash: 0, launches: 0, landings: 0, branch: 0, rock: 0 }
    this.setState('scan', 1.2)
  }

  setState(state, time) {
    this.state = state
    this.age = 0
    this.decision = time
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

  pickPerch(player, t, panic) {
    let best = null,
      score = -Infinity
    for (const site of this.habitat.perches) {
      const d = distance(site, this.position),
        safe = distance(site, player)
      if (site === this.site || d < 1.2 || safe < 2.3 || this.level(site.x, site.z, t) > site.y - 0.04)
        continue
      const recent = Math.max(0, 12 - (t - (this.visits.get(site) ?? -100)))
      const s =
        -0.12 * d +
        (panic ? Math.min(5, safe) * 0.45 + site.y * 0.4 : 0) -
        recent * 0.15 -
        (crossesPlayer(this.position, site.x, site.z, player) ? 4 : 0) +
        this.random() * 1.6
      if (s > score) {
        score = s
        best = site
      }
    }
    return best
  }

  launch(to) {
    if (!to) return false
    const from = { ...this.position },
      d = distance(from, to)
    const bearing = heading(from, to)
    const bend = (this.random() - 0.5) * Math.min(1.6, d * 0.22)
    const mid = {
      x: (from.x + to.x) / 2 + Math.cos(bearing) * bend,
      z: (from.z + to.z) / 2 - Math.sin(bearing) * bend,
    }
    if (!inCove(mid.x, mid.z)) {
      mid.x = (from.x + to.x) / 2
      mid.z = (from.z + to.z) / 2
    }
    const route = (s) => ({
      x: mix(mix(from.x, mid.x, s), mix(mid.x, to.x, s), s),
      z: mix(mix(from.z, mid.z, s), mix(mid.z, to.z, s), s),
    })
    // Set one continuous arc over the actual curved track. Snapping each
    // frame to the surface below would pop the bird up at vertical faces.
    let rise = 0.48 + Math.abs(to.y - from.y) * 0.55
    // Sample more densely where the feet leave and meet the ledge.
    const samples = Math.max(24, Math.ceil(d * 12))
    for (let i = 1; i < samples; i++) {
      const s = smooth(0, 1, i / samples),
        { x, z } = route(s),
        arc = Math.sin(Math.PI * s)
      const obstacle = this.habitat.surface(x, z) - mix(from.y, to.y, s)
      rise = Math.max(rise, obstacle / arc + 0.28)
    }
    if (rise > 3.5) return false
    const duration = Math.max(0.72, d / 6.4 + 0.36, rise / 2.4 + 0.34)
    this.flight = { from, to, route, rise, duration }
    this.site = this.target = null
    this.headPitch = 0
    this.phase = 0
    this.setState('flight', duration)
    this.events.launches++
    return true
  }

  fly(dt, t, player) {
    const p = this.position
    const { from, to, route, duration, rise } = this.flight
    const u = clamp(this.age / duration)
    const s = smooth(0, 1, u),
      { x, z } = route(s)
    const y = mix(from.y, to.y, s) + Math.sin(Math.PI * s) * rise
    const step = Math.hypot(x - p.x, z - p.z)
    let dir = step > 0.0005 ? Math.atan2(x - p.x, z - p.z) : this.yaw
    if (Number.isFinite(to.yaw) && u > 0.75) {
      const aligned = Math.abs(angle(dir, to.yaw)) < Math.PI / 2 ? to.yaw : to.yaw + Math.PI
      dir += angle(dir, aligned) * smooth(0.75, 0.97, u)
    }
    const turn = angle(this.yaw, dir)
    this.yaw += clamp(turn, -dt * 12, dt * 12)
    this.bank = mix(this.bank, clamp(-turn * 1.5, -0.5, 0.5), dt * 8)
    const climb = clamp(-Math.atan2(y - p.y, Math.max(0.01, step)), -0.6, 0.35)
    this.pitch = mix(this.pitch, mix(climb, -0.24, smooth(0.72, 0.92, u)), dt * 15)
    this.speed = step / dt
    Object.assign(p, { x, z, y })
    this.phase += TAU * (u < 0.22 ? 11 : u > 0.78 ? 10 : 8.5) * dt
    if (u < 1) return
    Object.assign(p, { x: to.x, y: to.y, z: to.z })
    this.site = to.type === 'sand' ? null : to
    const flooded = this.site ? this.level(to.x, to.z, t) > to.y - 0.02 : !this.ground(to.x, to.z, t)
    if ((flooded || distance(p, player) < 1.05) && this.launch(this.pickPerch(player, t, true))) return
    if (this.site) this.visits.set(to, t)
    this.events.landings++
    this.events[this.site ? to.type : 'ground']++
    this.speed = 0
    this.flight = null
    this.setState(this.site ? 'perch' : 'scan', this.site ? 2 + this.random() * 3 : 0.5 + this.random())
  }

  walk(dt, t, wet) {
    const p = this.position,
      d = distance(p, this.target)
    const retreat = this.state === 'retreat'
    if (d < 0.03 || this.age >= this.decision) {
      this.target = null
      this.speed = 0
      if (retreat || wet) this.setState('scan', 0.55 + this.random())
      else this.setState('peck', 0.31 + this.random() * 0.15)
      return
    }
    const turn = angle(this.yaw, heading(p, this.target))
    this.yaw += clamp(turn, -12 * dt, 12 * dt)
    const desired = (retreat ? 1.48 : 0.48) * Math.max(0, Math.cos(turn)) * smooth(0, 0.145, d)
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
  advance(time, player) {
    if (this.time !== null && time < this.time - 1e-9) this.reset()
    if (this.time === null) this.time = time
    this.accumulator += Math.min(0.35, time - this.time)
    this.time = time
    while (this.accumulator + 1e-9 >= STEP) {
      this.accumulator -= STEP
      this.tick(STEP, time - this.accumulator, player)
    }
  }

  tick(dt, t, player) {
    const p = this.position
    this.age += dt
    const threat = distance(p, player)
    const closing =
      ((p.x - player.x) * (player.vx || 0) + (p.z - player.z) * (player.vz || 0)) /
      Math.max(0.01, threat)
    this.alarm = clamp(this.alarm + dt * (threat < 1.1 || (closing > 0.45 && threat < 2.75) ? 3 : -0.8))
    this.headTimer -= dt
    if (this.state === 'flight' || this.state === 'peck') {
      this.lookYaw = 0
      this.headTimer = 0
    } else if (this.headTimer <= 0) {
      const watching = this.alarm > 0 || (threat < 3.5 && this.random() < 0.32)
      this.lookYaw = watching
        ? clamp(angle(this.yaw, heading(p, player)), -1.15, 1.15)
        : (this.random() - 0.5) * 2.1
      this.headTimer = 0.26 + this.random() * 1.16
    }
    this.headYaw = mix(this.headYaw, this.lookYaw, 1 - Math.exp(-28 * dt))
    if (this.state === 'flight') return this.fly(dt, t, player)
    this.bank = mix(this.bank, 0, dt * 15)
    this.pitch = mix(this.pitch, 0, dt * 15)
    this.headPitch =
      this.state === 'peck' ? -0.78 * Math.sin(Math.PI * clamp(this.age / this.decision)) : 0
    const wet = this.site ? this.level(p.x, p.z, t) > p.y - 0.02 : this.water(p.x, p.z, t) > 0.007
    if ((threat < 1.1 || (threat < 2.1 && closing > 0.45)) && this.alarm > 0.2) {
      if (this.launch(this.pickPerch(player, t, true) ?? this.chooseGround(player, t, true, wet))) {
        this.events.flee++
        return
      }
    }
    if (wet && this.state !== 'retreat') {
      this.events.swash++
      const target = this.chooseGround(player, t, false, true)
      if (this.site || !target) {
        if (this.launch(this.pickPerch(player, t, true) ?? target)) return
      } else {
        this.target = target
        this.headPitch = 0
        this.setState('retreat', 1.8)
      }
    }
    if (this.target) return this.walk(dt, t, wet)
    if (this.age < this.decision) return
    if (this.site) {
      if (!this.launch(this.chooseGround(player, t) ?? this.pickPerch(player, t, false)))
        this.decision += 1
    } else if (this.state === 'peck') {
      this.setState('scan', 0.45 + this.random() * 1.45)
    } else {
      if (this.travel > 0.5 && this.random() < 0.16 && this.launch(this.pickPerch(player, t, false)))
        return
      if (this.random() < 0.28) this.setState('peck', 0.32 + this.random() * 0.14)
      else {
        this.target = this.chooseGround(player, t)
        this.setState(this.target ? 'walk' : 'scan', this.target ? 2.75 : 0.5)
      }
    }
  }
}
