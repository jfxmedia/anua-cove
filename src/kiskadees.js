import * as T from 'three'
import { contour, surface } from './sanderling-model.js'
import { clamp, rng, smooth } from './coast.js'
import { angle, distance, heading, supportAt } from './grackle-flight.js'
import { crossesPlayer } from './bird-clearance.js'
import { intercepted, pullUp } from './river-flight.js'
import { clearLine } from './grackle-sight.js'
import { fishingDepth, fishingView } from './river-overlook.js'
import { section } from './spring-layout.js'
import { callGape, riverCall } from './river-calls.js'

const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
const mix = (a, b, k) => a + k * (b - a)
const turn = (b, yaw, step) => b.yaw += clamp(angle(b.yaw, yaw), -step, step)
const position = (b, p) => {
  b.x = p.x
  b.y = p.y
  b.z = p.z
}

function grip(b, t) {
  b.site = supportAt(b.perch, t)
  position(b, b.site)
}

function resident(id, perch) {
  const rand = rng(84112 + 4871 * id)
  const b = {
    id, species: 'kiskadee', perch, site: perch, rand, state: 'perch', route: null,
    preen: false, fleeAt: -Infinity, next: 0, singAt: 0, phase: id * 3.1, pitch: 0, bank: 0, air: 0, open: 0, nod: 0, look: 0,
    crouch: 0, gape: 0, shake: 0, blink: 0, wet: 0, swallow: 0, catchId: null,
    callAt: -Infinity, voice: null, answerAt: Infinity, threatAt: -Infinity,
    displayAt: -Infinity, display: 0,
    sightAt: -Infinity, visible: false, vigilAt: Infinity, wakeUntil: -Infinity,
    visits: new Map(), roostAttempt: -Infinity, hunger: 0.48,
    moveAt: 0, previous: null, warned: Infinity, followAt: Infinity, danger: null,
    glance: 0, tilt: 0, scanAt: -Infinity, blinkAt: -Infinity, landed: -Infinity,
    insect: null, events: { calls: 0, replies: 0, sallies: 0, strikes: 0, fish: 0, flights: 0, alarms: 0, diversions: 0 },
  }
  position(b, perch)
  b.yaw = perch.yaw ?? heading(b, { x: section(perch.z), z: perch.z - 0.6 })
  return b
}

// Distance to the walker, including the space below their eye. A quiet
// walker can pass under a high limb without disturbing its occupants.
function room(p, player) {
  const height = p.y - (player.y ?? 1.6)
  return Math.hypot(p.x - player.x, p.z - player.z, Math.max(0, height, -height - 1.6))
}

function approach(p, player, d = room(p, player)) {
  const speed = ((player.vx || 0) * (p.x - player.x) + (player.vz || 0) * (p.z - player.z)) /
    (d || 1)
  return clamp(speed, 0, 3.5)
}

// Never follow a person through a rock or tree. Footfalls very close to
// a low branch are enough to startle a bird even out of sight.
function seesWalker(b, h, player, d, t) {
  if (d < 2.35) return true
  if (t >= b.sightAt) {
    b.sightAt = t + 0.13
    b.visible = clearLine(h, { x: b.x, y: b.y + 0.09, z: b.z },
      { x: player.x, y: player.y ?? 1.6, z: player.z }, t)
  }
  return b.visible
}

function reserved(site, neighbors) {
  return neighbors?.some(n => n.site === site || n.flight?.to === site ||
    gap(n.position ?? n, site) < 0.54 || (n.flight?.to && gap(n.flight.to, site) < 0.54))
}

// The arc has a different approach and return track. Slow down into a
// hover with the breast still facing the target before turning back.
function arc(start, end, u, bend, rise) {
  const k = smooth(0, 1, u), a = 4 * k * (1 - k)
  const side = a * bend / Math.max(0.2, distance(start, end))
  return {
    x: mix(start.x, end.x, k) + (end.z - start.z) * side,
    y: mix(start.y, end.y, k) + a * rise,
    z: mix(start.z, end.z, k) - (end.x - start.x) * side,
  }
}

function clear(h, a, to, start, duration, bend, rise, support, dest, player, king, now) {
  const n = Math.ceil((gap(a, to) + Math.abs(bend) + rise) / 0.14)
  const margin = player ? Math.min(1.95, room(a, player) - 0.02) : 0
  const radius = player && Math.min(1.1, distance(a, player) * 0.9)
  for (let i = 1; i <= n; i++) {
    const p = arc(a, to, i / n, bend, rise)
    if (h.blocked?.(p.x, p.y + 0.07, p.z) ||
        (!h.aboveSurface?.(p.x, p.y, p.z) && h.surface(p.x, p.z) > p.y + 0.005)) return false
    if (king && gap(p, king) < 0.4) return false
    const lead = start - now + i / n * duration
    if (player && (room(p, player) < margin ||
        crossesPlayer(p, p, player, lead, lead, radius))) return false
    const perch = gap(p, a) < 0.23 ? support : gap(p, to) < 0.23 ? dest : null
    if (h.canopy?.clearance(p.x, p.y + 0.08, p.z, start + i / n * duration, perch) < (perch ? 0.055 : 0.14))
      return false
  }
  return true
}

// The grasp point on the unbanked flight rig is 63 mm up, 94 mm
// forward. Pitch the head and body down together for a surface pluck.
// A flycatcher keeps its feet above water while the bill enters it.
function aim(f, target, level) {
  const pitch = f.fish
    ? Math.atan2(0.063, 0.094) + Math.asin(clamp((level + 0.04 - target.y) / 0.1132, 0.1, 0.78))
    : 0
  const reach = 0.094 * Math.cos(pitch) + 0.063 * Math.sin(pitch)
  f.pitch = pitch
  f.goal.x = target.x - Math.sin(f.yaw) * reach
  f.goal.z = target.z - Math.cos(f.yaw) * reach
  f.goal.y = target.y - 0.063 * Math.cos(pitch) + 0.094 * Math.sin(pitch)
}

// Select only live fish close to the surface. The other bird can take
// the target first. A fish is never removed when a route is planned.
function nearSurface(b, king, hunting, t, habitat) {
  let best = 3.9, choice
  for (const fish of hunting.fish) {
    if (!fish.active || (king && distance(fish, king) < 0.94)) continue
    const d = distance(b, fish)
    if (d < 0.65 || d > best) continue
    if (fishingDepth(fish, hunting, habitat, t, false) == null ||
        !clearLine(habitat, { x: b.x, y: b.y + 0.09, z: b.z }, fish, t)) continue
    best = d
    choice = fish
  }
  return choice
}

function insect(b, t, level, high) {
  // From the canopy, hawk in the clearing by this tree. Descend to the
  // creek only after finding an accessible feeding perch there.
  if (high) {
    const a = (b.perch.crown ? heading(b.perch.crown, b) : b.yaw) + (b.rand() - 0.5) * 3.4
    const d = 1.35 + b.rand() * 2.3
    return { x: b.x + d * Math.sin(a), z: b.z + d * Math.cos(a), y: b.y + 1.45 * (b.rand() - 0.5) }
  }
  const z = clamp(b.z + (b.rand() - 0.5) * 4.4, 4.5, 21.9)
  const x = (z > 18 ? 7 + (z - 18) * 1.02 : section(z)) + (b.rand() - 0.5) * 1.1
  return { x, y: level(x, z, t) + 0.38 + b.rand() * 0.96, z }
}

function depart(b, to, t, h, player, king, hunting, target, escape = false) {
  const airborne = !!b.route && t > b.route.launch
  const launch = airborne ? t : t + (escape ? 0.09 : target ? 0.38 : 0.19)
  const from = airborne ? { x: b.x, y: b.y, z: b.z } : supportAt(b.perch, launch)
  const dest = supportAt(to, launch)
  if (target && room(target, player) < 3.1 + 0.53 * approach(target, player)) return false
  if (target && b.danger && room(target, b.danger) < 4.35) return false
  const fish = target?.id != null ? target : null
  const f = {
    to, from, target, fish, airborne, escape, launch, hit: false,
    targetStart: fish && { x: fish.x, z: fish.z }, yaw: heading(from, target || dest),
    glance: b.look, tilt: b.nod, goal: {}, pitch: 0,
    rise: target ? 0.24 : 0.53 + 0.4 * Math.abs(from.y - dest.y), bend: 0.33 * (b.id ? -1 : 1),
  }
  if (target) {
    aim(f, target, fish ? hunting.level(target.x, target.z, t) : 0)
    if (gap(f.goal, from) < 0.65) return false
  } else position(f.goal, dest)
  const out = 0.18 + (gap(from, f.goal) + (target ? 0 : 0.75 * f.rise)) / 5.95
  f.approach = launch + out
  f.contact = f.approach + (fish ? 0.17 : 0.025)
  f.leave = f.contact + (fish ? 0.19 : 0.087)
  f.end = target ? f.leave + 0.19 + gap(f.goal, dest) / 5.3 : f.approach
  const end = supportAt(to, f.end)
  if (!target) position(f.goal, end)
  // A stem on the inside bend can block a straight drop. Look for
  // open air on both legs before committing to the low approach.
  const bends = target ? [f.bend, -f.bend, 0.15, -0.15, 0.57, -0.57] : [f.bend, -0.84, 0.84]
  // Banking around a frond while descending can expose a creek fork
  // that the direct route would miss. Keep the bank in wing-safe limits.
  if (!target && dest.y < from.y - 2) bends.push(-1.76, 1.76)
  const support = airborne && gap(b, b.perch) > 0.24 ? null : b.perch
  const bend = bends.find(k =>
    clear(h, from, f.goal, launch, out, k, f.rise, support, target ? null : to, player, king, t) &&
    (!target || clear(h, f.goal, end, f.leave, f.end - f.leave, k, 0.41, null, to, player, king, t)))
  if (bend == null) return false
  f.bend = bend
  b.route = f
  b.state = airborne ? 'fly' : 'watch'
  b.insect = target && !fish ? { ...target } : null
  b.shake = b.swallow = 0
  if (airborne) b.events.diversions++
  b.events.flights++
  if (fish) b.events.strikes++
  else if (target) b.events.sallies++
  return true
}

function sally(b, f, hunting, t, u) {
  if (f.hit) return
  const fish = f.fish
  const until = f.contact - t
  if (fish) {
    const strike = smooth(0.15, 0.02, until)
    b.pitch = mix(b.pitch, f.pitch, strike)
    if (until > 0) b.open *= 1 - 0.54 * strike
    b.bank *= 1 - strike
    b.gape = smooth(0.094, 0.023, until)
  } else {
    const insect = b.insect
    const k = 1 - smooth(0.48, 1, u)
    insect.x = f.target.x + k * 0.28 * Math.sin(t * 7)
    insect.y = f.target.y + k * 0.105 * Math.sin(t * 14)
    insect.z = f.target.z + k * 0.24 * Math.cos(t * 8.3)
    b.gape = smooth(0.11, 0.035, until)
  }
  if (until > 0) return
  f.hit = true
  b.insect = null
  b.gape = 0.08
  if (!fish) {
    b.hunger = Math.max(0, b.hunger - 0.18)
    b.senses?.feed?.(f.target)
    return
  }
  const r = 0.094 * Math.cos(f.pitch) + 0.063 * Math.sin(f.pitch)
  const x = f.goal.x + r * Math.sin(f.yaw), z = f.goal.z + r * Math.cos(f.yaw)
  const y = f.goal.y + 0.063 * Math.cos(f.pitch) - 0.094 * Math.sin(f.pitch)
  if (hunting.level(x, z, t) < y) return
  hunting.impact(x, z, t, 0.072, { kind: 'bird', vx: 0.16 * Math.sin(f.yaw), vz: 0.16 * Math.cos(f.yaw) })
  b.wet = 0.22
  // Use the same contact volume as the kingfisher. A turning fish may
  // still have its tail in reach when its centre has started to dive.
  if (fish.active && Math.hypot(fish.x - x, fish.y - y, fish.z - z) < 0.038 && hunting.catchFish(fish.id)) {
    b.catchId = fish.id
    b.gape = 0.35
    b.events.fish++
    b.hunger = Math.max(0, b.hunger - 0.45)
    b.senses?.feed?.(fish)
  }
}

function flightPoint(f, t, u = clamp((t - f.launch) / (f.approach - f.launch)),
  v = clamp((t - f.leave) / (f.end - f.leave))) {
  const returning = f.target && t >= f.leave
  const p = returning ? arc(f.goal, supportAt(f.to, t), v, f.bend, 0.41)
    : arc(f.from, f.goal, u, f.bend, f.rise)
  if (f.fish) {
    // Stay above the shoal while hovering. Only the final peck drops
    // through the last 30 cm, giving a startled fish time to escape.
    const lunge = smooth(0.11, 0.018, Math.abs(t - f.contact))
    p.y += 0.3 * (1 - lunge) * smooth(0, 1, u) * (1 - v)
  }
  return p
}

function flight(b, t, dt, hunting) {
  const f = b.route
  const returning = f.target && t >= f.leave
  const u = clamp((t - f.launch) / (f.approach - f.launch))
  const v = clamp((t - f.leave) / (f.end - f.leave))
  const flare = smooth(f.end - 0.21, f.end, t)
  const lift = f.airborne ? 1 : smooth(f.launch, f.launch + 0.13, t)
  b.air = lift * (1 - flare)
  b.open = (f.airborne ? 1 : smooth(f.launch - 0.048, f.launch + 0.072, t)) *
    smooth(f.end + 0.046, f.end - 0.069, t)
  b.crouch = smooth(f.launch - 0.12, f.launch, t) * (1 - lift) * 0.9
  b.phase += dt * 2 * Math.PI * (7.4 + 2.6 * smooth(f.approach - 0.12, f.approach, t) * (1 - v))
  b.gape = Math.max(b.catchId != null ? 0.35 : 0, callGape(b, t))
  b.pitch = mix(0.16 * (1 - flare), -0.29, flare) * lift
  b.bank = Math.sin((returning ? v : u) * Math.PI) * clamp(f.bend, -0.86, 0.86) * (returning ? 1.4 : 0.78)
  if (f.target) {
    sally(b, f, hunting, t, u)
    if (f.fish && f.hit) {
      const pull = 1 - smooth(f.contact, f.leave, t)
      b.pitch = mix(b.pitch, f.pitch, pull)
      b.open *= 1 - 0.54 * pull
    }
    if (!f.fish) b.pitch *= smooth(1, 0.72, u) + smooth(0, 0.3, v)
  }
  const prev = b.yaw
  if (t < f.launch) {
    const face = smooth(f.launch - 0.12, f.launch, t)
    const tilt = Math.atan2(f.from.y - f.goal.y, distance(f.from, f.goal))
    b.look = mix(f.glance, clamp(angle(b.yaw, f.yaw), -1.2, 1.2), face)
    b.nod = mix(f.tilt, tilt, face)
    grip(b, t)
    turn(b, f.yaw, dt * 14)
    return
  }
  b.look *= 1 - lift
  b.nod *= 1 - lift
  if (!f.target && f.end - f.launch > 1) {
    const glide = smooth(0.22, 0.37, u) * smooth(0.74, 0.62, u)
    b.open *= 1 - 0.42 * glide
  }
  const p = flightPoint(f, t, u, v)
  let yaw = heading(b, p)
  if (f.target && !returning && t >= f.approach - 0.16)
    yaw = t <= f.contact + dt ? f.yaw : heading(b, f.to)
  if (distance(b, p) > 1e-5 || (f.target && !returning)) turn(b, yaw, dt * 19)
  b.bank += clamp((prev - b.yaw) * 1.1, -0.28, 0.28) * b.air
  position(b, p)
  b.state = returning ? 'return' : !f.target ? 'fly' : f.fish ? 'strike' : 'sally'
  if (t >= f.end) {
    b.route = null
    if (b.perch !== f.to) {
      b.previous = b.perch
      b.visits.set(b.perch, t)
    }
    b.perch = f.to
    grip(b, t)
    b.state = 'perch'
    b.open = b.air = b.bank = 0
    b.landed = t
    b.preen = b.wet > 0.09 && (f.fish != null || b.catchId != null)
    b.next = t + 2.4 + b.rand() * 4.5
    b.scanAt = t
  }
}

function watch(b, mate, player, t, dt, awake, alert) {
  const since = t - b.landed
  if (b.site.yaw != null && since > 0.07) turn(b, b.site.yaw, 9 * dt)
  const answering = b.answerAt >= t && b.answerAt < t + 1.6
  const attention = alert || t - b.threatAt < 1.7
  const recent = t - b.callAt
  const mouth = callGape(b, t)
  if (b.catchId != null) {
    b.swallow = smooth(0.58, 0.91, since)
    if (since > 0.91) {
      b.catchId = null
      b.swallow = 0
    }
  }
  const drying = since - 1.05
  b.shake = b.preen ? smooth(0, 0.08, drying) * smooth(0.48, 0.29, drying) : 0
  b.crouch = awake ? 0.43 * smooth(0.17, 0, since) : 0.54
  b.pitch = -0.29 * smooth(0.13, 0, since) - 0.06 * mouth
  b.gape = b.catchId != null ? 0.35 + 0.61 * b.swallow : mouth
  if (t >= b.scanAt) {
    b.glance = (b.rand() - 0.5) * 1.86
    b.tilt = 0.055 + b.rand() * (b.perch.y > 1 ? 0.6 : 0.29)
    b.scanAt = t + 0.28 + 0.86 * b.rand()
  }
  let look = b.glance, nod = b.tilt
  if (!awake) {
    look = b.id ? 1.42 : -1.42
    nod = 0.37
  } else if (b.catchId != null) {
    look = 0
    nod = 0.22 - 0.98 * b.swallow
  } else if (attention || answering || recent < 0.61) {
    const at = attention ? player : mate
    look = clamp(angle(b.yaw, heading(b, at)), -1.23, 1.23)
    nod = attention ? 0.02 : -0.21 - 0.17 * mouth
  } else if (mate.route?.target && gap(b, mate) < 15) {
    // One lookout follows the other's sortie, even through the turn
    // back to its grip. A warning always takes priority.
    look = clamp(angle(b.yaw, heading(b, mate)), -1.23, 1.23)
    nod = clamp(Math.atan2(b.y - mate.y, distance(b, mate)), -0.62, 0.88)
  }
  const rate = 1 - Math.exp(-19 * dt)
  b.look += (look - b.look) * rate
  b.nod += (nod - b.nod) * rate
}

// Separate feeding ledges from covered or high lookout sites. Use the whole
// reach, including its upper pool. The supports still belong to their actual
// trees so wind, clearance tests and other birds see the same grips.
function territory(perches, h) {
  const sites = [], refuges = new Set()
  for (const site of perches) {
    const { x, y, z } = site
    const at = clamp(z, 4, 22)
    const bank = at > 18 ? 7 + (at - 18) * 1.08 : section(at)
    const offset = Math.hypot(at - z, x - bank)
    // The pair can hawk insects from trees anywhere on the surveyed
    // lowland. Keep bare stone tied to actual water and avoid the ridge.
    if (site.type === 'rock' && offset > 3.6) continue
    if (site.tx == null && h.bed?.(x, z) > 4) continue
    if (h.blocked?.(x, y + 0.08, z) || h.canopy?.clearance(x, y + 0.1, z, 0, site) < 0.085) continue
    if (site.tx == null && (y > 4 || offset > 3.6)) refuges.add(site)
    sites.push(site)
  }
  return { sites, refuges }
}

export function kiskadees(perches, habitat) {
  const { sites, refuges } = territory(perches, habitat)
  const birds = []
  const random = rng(1796)
  const quality = p => -(p.shade ?? 0) * 0.6 - (p.type === 'rock' ? 1.38 : 0) - Math.abs(p.slope ?? 0)
  // One bird forages while its partner watches from a nearby crown. Neither
  // the chosen grips nor the first bout depends on the player's entry.
  for (const high of [false, true]) {
    let perch, best = -Infinity
    for (const p of sites) {
      const d = birds.length ? gap(birds[0], p) : 0
      if (birds.length && d < 0.75) continue
      const score = quality(p) + random() + (refuges.has(p) === high ? 3 : 0) - 0.13 * d
      if (score > best) {
        perch = p
        best = score
      }
    }
    if (perch) birds.push(resident(birds.length, perch))
  }
  const homes = birds.map(b => b.perch)
  let last = null
  function reset() {
    last = null
    for (const b of birds) Object.assign(b, resident(b.id, homes[b.id]))
  }

  function settle(b, t) {
    const retreat = refuges.has(b.perch)
    const crossing = retreat && !b.danger && refuges.has(b.previous)
    b.moveAt = t + (crossing ? 7 + 9 * b.rand() : retreat ? 21 + 28 * b.rand() : 11 + 14 * b.rand())
  }

  // Both members avoid the disturbed patch, even if the walker has left.
  // Reserve a partner's outward and return grips during its entire flight.
  function move(b, mate, player, king, t, hunting, escape) {
    const candidates = []
    const lowMate = mate && !refuges.has(mate.route?.to ?? mate.perch)
    const shelter = hunting?.dusk || (b.senses?.wind ?? 0.5) > 0.82
    // After a successful bout the pair can move on to the next clearing
    // instead of always being pulled back to the same three creek forks.
    const explore = !escape && !shelter && !b.danger && b.hunger < 0.42 && refuges.has(b.perch)
    const high = escape || shelter || explore || !!b.danger || !refuges.has(b.perch) || lowMate
    const memory = b.senses?.food
    const overlooks = !escape && !shelter && !b.danger && !explore && fishingView(b, hunting, habitat, t, king)
    for (const site of sites) {
      if (Math.abs(b.x - site.x) > 20 || Math.abs(b.z - site.z) > 20) continue
      const p = supportAt(site, t)
      const d = gap(b, p), space = room(p, player)
      if (d < 0.75 || d > 19 || space < 4.4 + 0.52 * approach(p, player, space)) continue
      if ((king && gap(p, king) < 0.59) || reserved(site, hunting?.neighbors)) continue
      if (mate && (mate.perch === site || mate.route?.to === site || gap(p, mate) < 0.62)) continue
      if (b.danger && room(p, b.danger) < 5.8) continue
      const crowd = b.senses?.crowding?.(p.x, p.y, p.z, 1.5) ?? 0
      if (crowd > 0.62 || (hunting?.dusk && !refuges.has(site))) continue
      const known = memory && !shelter ? memory.strength * Math.max(0, 1 - gap(p, memory) / 8) : 0
      const cover = shelter ? 2.4 * (site.shade ?? 0) - 0.18 * Math.abs(site.y - 5) : 0
      const recent = Math.max(0, 1 - (t - (b.visits.get(site) ?? -Infinity)) / 65)
      const far = mate ? Math.max(0, gap(p, mate.route?.to ?? mate) - 9) : 0
      const view = overlooks && !refuges.has(site) && overlooks(p)
      const risk = b.senses?.risk?.(p.x, p.y, p.z) ?? 0
      const travel = explore ? 0.16 * Math.min(d, 13) - 0.12 * far : -0.078 * d - 0.16 * far
      const score = quality(site) + b.rand() * 2.8 + travel
        + (refuges.has(site) === high ? 4.6 : 0) - (site === b.previous ? 1.4 : 0)
        + (escape ? 0.2 * Math.min(space, 11) : 0)
        + cover + 2.1 * known * b.hunger - 1.6 * crowd - 2.8 * recent
        + (view ? 3.2 * b.hunger : 0) - 5 * risk
      candidates.push({ site, score })
    }
    candidates.sort((a, b) => b.score - a.score)
    for (const { site } of candidates.slice(0, 5))
      if (depart(b, site, t, habitat, player, king, hunting, null, escape)) return true
    return false
  }

  function alarm(b, mate, t, player) {
    b.threatAt = t
    b.followAt = b.answerAt = Infinity
    if (b.danger && t - b.danger.at < 3) return
    b.danger = { x: player.x, y: player.y, z: player.z, at: t, until: t + 23 + 19 * b.rand() }
    b.events.alarms++
    b.senses?.flush?.()
    if (b.catchId == null && t - b.callAt > 1) {
      riverCall(b, t, 'alarm')
      b.events.calls++
    }
    if (mate && gap(b, mate) < 19) {
      mate.threatAt = t
      mate.answerAt = Infinity
      mate.danger = b.danger
      if (room(mate, player) < 7.6) mate.followAt = t + 0.22 + 0.59 * mate.rand()
    }
  }

  function step(t, dt, player, king, day, hunting) {
    if (last != null && t <= last) return
    if (last == null) {
      for (const b of birds) {
        b.next = t + 2.1 + b.rand() * 5.4
        b.singAt = t + 0.9 + b.rand() * 10
        settle(b, t)
      }
    }
    last = t
    for (const b of birds) {
      const mate = birds[1 - b.id]
      const social = (b.senses?.alarm ?? 0) > 0.2
      if (day) b.hunger = Math.min(1, b.hunger + dt * (b.route ? 0.027 : 0.016))
      if (b.route || !day || social) b.displayAt = -Infinity
      const age = t - b.displayAt
      b.display = Math.max(0, b.display - dt * 10, smooth(0, 0.17, age) * smooth(0.68, 0.45, age))
      if (t > b.blinkAt + 0.08) b.blinkAt = t + 1.38 + b.rand() * 2.2
      b.blink = clamp(1 - Math.abs(t - b.blinkAt) / 0.052)
      b.wet = Math.max(0, b.wet - dt * (b.shake ? 0.24 : 0.015))
      if (b.danger && t >= b.danger.until) {
        b.danger = null
        b.followAt = Infinity
      }
      if (!b.route) grip(b, t)
      const d = room(b, player), speed = approach(b, player, d)
      const alert = d < (day ? 4.5 + 0.79 * speed : 1.8) && seesWalker(b, habitat, player, d, t)
      b.warned = alert ? Math.min(t, b.warned) : Infinity
      const flush = alert && (d < 2.95 + 0.82 * speed || (d < 3.85 && t - b.warned > 1.35))
      const f = b.route
      // Aim before testing the path. A fish can shift the last part of
      // the approach even if it is still within the bird's reach.
      if (f?.fish && !f.hit && f.contact - t > 0.038 && f.fish.active &&
          distance(f.targetStart, f.fish) < 0.32) {
        const level = hunting.level(f.fish.x, f.fish.z, t)
        if (level - f.fish.y < 0.045) aim(f, f.fish, level)
      }
      if (f && t > f.launch && (f.retry != null ||
          intercepted(b, player, t, f.end, time => flightPoint(f, time)))) {
        if (f.retry == null || t >= f.retry) {
          alarm(b, mate, t, player)
          if (!crossesPlayer(b, b, player) && move(b, mate, player, king, t, hunting, true)) continue
          b.insect = null
          f.retry = t + 0.18
        }
        pullUp(b, player, habitat, t, dt, 2 * Math.PI * 10)
        continue
      }
      const dest = f?.to ?? b.perch
      const unsafe = f && room(dest, player) < 3.65 + 0.69 * approach(dest, player)
      const conflict = reserved(dest, hunting?.neighbors)
      const approachRisk = f?.target && !f.hit && room(f.goal, player) < 2.68 + 0.55 * approach(f.goal, player)
      const splash = hunting?.startle
      const startled = splash && (gap(b, splash) < 5.4 || gap(dest, splash) < 4.5)
      const withdraw = startled || (f ? unsafe || (!f.escape && (flush || approachRisk)) : flush)
      if (!b.swallow && t >= b.fleeAt && (withdraw || t >= b.followAt || (day && conflict))) {
        if (withdraw) alarm(b, mate, t, startled ? splash : player)
        b.fleeAt = t + 0.52
        if (move(b, mate, player, king, t, hunting, true)) {
          b.followAt = Infinity
          continue
        }
        // Do not launch at a walker while a landing place is blocked.
        if (f && t <= f.launch && !f.airborne) {
          b.insect = b.route = null
          b.state = 'perch'
          b.open = 0
          b.next = t + 3
          grip(b, t)
          continue
        }
      }
      if (f) {
        flight(b, t, dt, hunting)
        if (!b.route && !f.target) settle(b, t)
        continue
      }
      // Sleep is interrupted by nearby calls or a brief individual watch,
      // not by a shared alarm that makes the entire canopy start calling.
      if (!day) {
        if (b.vigilAt === Infinity) b.vigilAt = t + 29 + 51 * b.rand()
        if (t >= b.vigilAt || social || alert || startled) {
          if (t >= b.vigilAt || t > b.wakeUntil) b.vigilAt = t + 29 + 51 * b.rand()
          b.wakeUntil = t + 1.25
        }
      } else b.vigilAt = Infinity
      const asleep = !day && t > b.wakeUntil && b.catchId == null
      if (asleep) b.blink = 1
      watch(b, mate ?? b, player, t, dt, !asleep, alert)
      if (!day || b.catchId != null || b.shake > 0 || social) continue
      if (hunting?.dusk) {
        if (!refuges.has(b.perch) && !mate?.route && t >= b.roostAttempt) {
          b.roostAttempt = t + 5
          move(b, mate, player, king, t, hunting, false)
        }
        continue
      }
      if (t - b.landed < 1.45 || t - b.threatAt < 3 || t - b.callAt < 0.71) continue
      const reply = t >= b.answerAt && t - b.answerAt < 0.67
      if (!alert && (reply || t >= b.singAt)) {
        riverCall(b, t)
        b.singAt = t + 16 + b.rand() * 24
        b.answerAt = Infinity
        b.events.calls++
        if (reply) {
          b.events.replies++
          if (mate && !mate.route?.escape && gap(b, mate) < 12) b.displayAt = t
        } else if (mate && t - mate.callAt > 4 && gap(b, mate) < 16) {
          mate.answerAt = t + 0.39 + 0.52 * b.rand()
          mate.singAt = Math.max(mate.singAt, t + 2)
        }
        continue
      }
      if (mate?.route || (b.answerAt > t && b.answerAt < t + 1.1)) continue
      if (t >= b.moveAt) {
        b.moveAt = t + 3.6 + 3.5 * b.rand()
        if (move(b, mate, player, king, t, hunting, false)) continue
      }
      if (t < b.next || alert || !hunting) continue
      const high = refuges.has(b.perch)
      // A sheltered, hungry bird can try again sooner than one that
      // just fed, or one watching a gusty, dim clearing.
      const wind = Math.max(0, (b.senses?.wind ?? 0.5) - 0.5)
      const dim = 1 - (b.senses?.daylight ?? 1) + (b.senses?.mist ?? 0)
      b.next = t + 3 + 4 * b.rand() + 8 * wind + 3 * dim + 4 * Math.max(0, 0.4 - b.hunger)
      const fish = !high && b.rand() < 0.43 ? nearSurface(b, king, hunting, t, habitat) : null
      if (fish && depart(b, b.perch, t, habitat, player, king, hunting, fish)) continue
      for (let i = 0; i < 3; i++) {
        const bug = insect(b, t, hunting.level, high)
        if (depart(b, b.perch, t, habitat, player, king, hunting, bug)) break
      }
    }
  }
  return { birds, step, reset }
}

// One indexed geometry for the four wings, eyes, thorax and striped
// abdomen. Only active prey use the optional moving instance batch.
export function kiskadeeInsects(world, material, birds) {
  const g = surface()
  const blue = [0.019, 0.36, 0.43], ebony = [0.013, 0.02, 0.026]
  const abdomen = [[-33, 0, 0, 0]]
  for (let i = 0; i < 8; i++) {
    const z = -32 + 3.5 * i
    abdomen.push([z, 0.92, -1, 1], [z + 2.7, 1.2, -1.2, 1.2])
  }
  contour(g, [...abdomen, [-5, 1.7, -1.3, 2], [0, 2.5, -2.4, 2.7], [4, 0, 0, 0]],
    6, (c, z) => z < -5 && (z + 32) % 3.5 === 0 ? ebony : blue, 0.25)
  for (const side of [-1, 1])
    contour(g, [[1, 0, 0, 0], [4.4, 1.85, -1, 2.35], [6.5, 0, 0, 0]], 6,
      () => ebony, -1, ([x, y, z]) => [x + side * 1.45, y, z])
  let first
  for (const side of [-1, 1]) {
    for (const fore of [false, true]) {
      let prior
      for (const [out, chord] of [[1, 1.4], [10, 3.1], [24, 2.23], [28, 0]]) {
        const z = fore ? 1 + out * 0.22 : -2.8 - out * 0.32
        const row = []
        for (const edge of chord ? [-1, 1] : [0]) {
          const i = g.vertex([side * out, 1, z + edge * chord],
            edge <= 0 ? [0.21, 0.34, 0.33] : [0.54, 0.68, 0.64], 0.41)
          first ??= i
          row.push(i)
        }
        if (prior) g.stitch(prior, row, false)
        prior = row
      }
    }
  }
  const geometry = g.finish()
  const vertices = geometry.attributes.position
  vertices.setUsage(T.DynamicDrawUsage)
  const mesh = new T.InstancedMesh(geometry, material, 2)
  mesh.name = 'Creek dragonflies'
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  mesh.instanceColor = new T.InstancedBufferAttribute(new Float32Array(6), 3)
  mesh.userData.moving = true
  mesh.layers.enable(1)
  mesh.layers.enable(2)
  mesh.visible = false
  world.add(mesh)
  const pose = new T.Object3D()
  function draw(t) {
    mesh.count = 0
    for (const b of birds) {
      if (!b.insect) continue
      pose.position.copy(b.insect)
      pose.rotation.set(0.08, 1.6 * Math.sin(t * 4.5), 0.27 * Math.cos(t * 7.2), 'YXZ')
      pose.updateMatrix()
      mesh.setMatrixAt(mesh.count++, pose.matrix)
    }
    mesh.visible = mesh.count > 0
    if (!mesh.visible) return
    const tilt = 0.48 * Math.sin(t * 165)
    for (let i = first; i < vertices.count; i++)
      vertices.setY(i, 0.001 + Math.abs(vertices.getX(i)) * (vertices.getZ(i) < 0 ? -tilt : tilt))
    vertices.needsUpdate = mesh.instanceMatrix.needsUpdate = true
    mesh.computeBoundingSphere()
  }
  return draw
}
