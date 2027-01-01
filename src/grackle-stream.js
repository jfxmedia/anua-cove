import { clamp, rng, smooth } from './coast.js'
import { section } from './spring-layout.js'
import { landingRoom } from './grackle-day.js'
import { peerClear } from './grackle-social.js'

// The lower freshwater bends are inside the western home range. Find a
// dry place to land first, with a short, walkable approach to the shallows.
// The spring's surface is extrapolated over dry cells, so also require a
// connected wet cell at the bill. Never infer drinkable water from height.
export function waterAccess(b, x, z, t, side) {
  const { spring } = b.habitat
  const bill = x + side * 0.08
  const i = spring.index(bill, z)
  if (i < 0 || spring.solid[i]) return false
  const { depth, c, u, v } = spring.model
  if (depth[i] < 0.008 || c[i] < 0.9 || Math.hypot(u[i], v[i]) > 0.38) return false
  const y = b.habitat.bed(x, z)
  const level = b.level(bill, z, t)
  return level > b.habitat.surface(bill, z) + 0.006 && level > y && level - y <= 0.055
}

// A disturbed visitor may resume probing on the bank. Keep a stable
// patch per bank even as the waterline shifts back and forth.
const shores = []
for (let i = 0; i <= 8; i++) {
  const z = 7.5 + i * 1.05
  const center = section(z)
  for (const side of [-1, 1]) {
    const x = center - side * (section(z, side > 0 ? 2 : 3) + 0.2)
    shores.push({ side, center, patch: { x, z, radius: 0.36 } })
  }
}

export function streamBanks(b, player, t) {
  const sites = []
  if (!b.habitat.spring || b.day.roost || b.day.dusk > 0.5 || t < b.nextWater ||
      b.alarm > 0.1 || t - b.lastScare < 8) return sites
  const bath = b.bathNeed >= 0.8 && b.wet < 0.1 && b.thirst < 0.95
  if (!bath && b.thirst < 0.75) return sites
  for (const { side, center, patch } of shores) {
    // No remote knowledge of today's waterline from the lee shore.
    const { z } = patch
    if ((patch.x - b.position.x) ** 2 + (z - b.position.z) ** 2 > 20 ** 2) continue
    // +side points into the stream. Seek a foothold suitable for the
    // breast or just the ankles, accounting for tide and upstream flow.
    let outer = 1.95, inner = 0.48
    const desired = bath ? 0.033 : 0.013
    for (let j = 0; j < 9; j++) {
      const r = (inner + outer) / 2
      if (b.water(center - side * r, z, t) > desired) inner = r
      else outer = r
    }
    const toe = center - side * outer
    const depth = b.water(toe, z, t)
    if (Math.abs(depth - desired) > 0.005 || !waterAccess(b, toe, z, t, side)) continue
    const x = toe - side * 0.21
    const site = { x, z, y: b.habitat.bed(x, z), type: 'sand', patch, edge: { toe, side, bath } }
    if (b.water(x, z, t) > -0.012 || !peerClear(b, site) ||
        landingRoom(b, site, player, 2, 0.6) < 0 ||
        !peerClear(b, { x: toe, z, y: b.habitat.bed(toe, z) })) continue
    let clear = true, y = site.y
    for (let j = 0; j <= 7; j++) {
      const px = x + side * j * 0.03
      const floor = b.habitat.bed(px, z)
      if (Math.abs(floor - y) > 0.021 || !b.habitat.clearGround(px, z) ||
          b.habitat.blocked?.(px, floor + 0.1, z) ||
          Math.abs(b.habitat.surface(px, z + 0.035) - floor) > 0.026 ||
          Math.abs(b.habitat.surface(px, z - 0.035) - floor) > 0.026) {
        clear = false
        break
      }
      y = floor
    }
    if (clear) sites.push(site)
  }
  return sites
}

export function resetWater(b) {
  b.wash = rng(b.seed ^ 0xd432)
  b.thirst = 0.28 + b.wash() * 0.51
  b.bathNeed = 0.18 + b.wash() * 0.67
  b.nextWater = 5 + 14 * b.wash()
  b.bathPhase = b.wet = 0
  b.bankVisit = null
  b.drink = b.bathe = b.flutter = b.shake = b.waterDepth = 0
}

export function waterNeeds(b, dt) {
  b.wet = Math.max(0, b.wet - dt * (0.012 + (b.flight ? 0.005 : 0) + 0.012 * Math.abs(b.preen)))
  if (b.day.roost || !b.habitat.spring) return
  b.thirst = Math.min(1, b.thirst + dt * (1 + 0.6 * b.day.shade + (b.flight ? 0.35 : 0)) / 130)
  b.bathNeed = Math.min(1, b.bathNeed + dt * (1 + 0.48 * b.day.shade - 0.8 * b.day.dusk) / 228)
}

export function leaveWater(b, t, flight) {
  if (!b.bankVisit) return
  b.bankVisit = null
  b.nextWater = t + 12 + 14 * b.wash()
  for (const key of ['drink', 'bathe', 'flutter', 'bathPhase', 'shake', 'waterDepth']) {
    if (flight) flight[key] = b[key]
    b[key] = 0
  }
  b.swallow = b.gape = b.speed = 0
}

export function inspectBank(b, site) {
  b.bankVisit = { ...site.edge, cycles: 2 + Math.floor(b.wash() * 2), rate: 4.8 + 0.9 * b.wash() }
  b.setState('bank', 0.65 + 0.55 * b.wash())
}

const pulse = (t, a, c, d, e) => smooth(a, c, t) * (1 - smooth(d, e, t))

// An alert or a rising stream can interrupt every phase, including a
// partially completed sip. Returning false hands control to normal retreat.
export function visitStream(b, dt, t, player) {
  const visit = b.bankVisit
  const { toe, side, bath } = visit
  const p = b.position
  const depth = b.water(p.x, p.z, t)
  if (b.day.roost || b.alarm > 0.12 || depth > 0.055 ||
      !waterAccess(b, toe, p.z, t, side) || !peerClear(b, p) ||
      landingRoom(b, p, player, 0.4, -0.7) < 0) {
    leaveWater(b, t)
    b.setState('scan', 0.2)
    return false
  }
  if (b.state === 'bank') {
    const turn = side * Math.PI / 2 - b.yaw
    const change = clamp(Math.atan2(Math.sin(turn), Math.cos(turn)), -dt * 7, dt * 7)
    b.turnBy(change)
    b.pivot = Math.abs(change) / (dt * 7)
    if (b.age >= b.decision) b.setState('wade', 1.3)
    return true
  }
  if (b.state === 'wade') {
    const step = Math.min(Math.abs(toe - p.x), dt * 0.32)
    const x = p.x + side * step
    const y = b.habitat.bed(x, p.z)
    if (!peerClear(b, { x, y, z: p.z }) || !b.habitat.clearGround(x, p.z) ||
        b.water(x, p.z, t) > 0.055 || b.age > b.decision) {
      leaveWater(b, t)
      b.setState('scan', 0.3)
      return false
    }
    p.x = x
    p.y = y
    b.speed = step / dt
    b.travel += step
    if (Math.abs(p.x - toe) < 1e-5) {
      b.speed = 0
      b.setState(bath ? 'bathe' : 'drink', bath ? 3.45 : 1.16 * visit.cycles)
    }
    return true
  }
  b.waterDepth = b.level(p.x + side * 0.08, p.z, t) - p.y
  if (depth < (bath ? 0.017 : 0.001)) {
    leaveWater(b, t)
    b.setState('scan', 0.3)
    return false
  }
  if (bath) {
    // Two short bouts separated by an upright look. Match the Blender
    // downstroke to the impact, never a frame-rate-dependent emitter.
    const a = b.age
    b.bathe = pulse(a, 0.07, 0.36, 0.94, 1.26) + pulse(a, 1.52, 1.86, 2.45, 2.72)
    b.flutter = pulse(a, 0.2, 0.42, 0.85, 1.11) + pulse(a, 1.68, 1.93, 2.37, 2.57)
    const cycle = a * visit.rate
    b.bathPhase = cycle % 1
    b.shake = pulse(a, 2.75, 2.91, 3.12, 3.39)
    if (b.flutter > 0.35 && Math.floor(cycle + 0.5) > Math.floor(cycle - dt * visit.rate + 0.5)) {
      if (!visit.soaked) {
        b.events.baths++
        b.bathNeed = 0
        visit.soaked = true
      }
      b.wet = Math.min(1, b.wet + 0.28)
      const amplitude = 0.095 * b.flutter * clamp(depth / 0.034)
      b.habitat.impact?.(p.x + side * 0.065, p.z, t, amplitude)
      b.splashAt = t
    }
  } else {
    const a = b.age % 1.16
    b.drink = pulse(a, 0.08, 0.36, 0.46, 0.62)
    b.gape = 0.28 * pulse(a, 0.31, 0.37, 0.41, 0.49)
    b.swallow = pulse(a, 0.53, 0.74, 0.83, 1.08)
    if (a >= 0.46 && a - dt < 0.46) {
      b.thirst = Math.max(0, b.thirst - 0.48)
      b.events.sips++
    }
  }
  if (b.age < b.decision) return true
  leaveWater(b, t)
  b.setState('scan', 0.25)
  if (b.depart(player, t, 'dry')) return true
  return false
}
