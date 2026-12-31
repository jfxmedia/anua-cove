import * as T from 'three'
import { contour, surface } from './sanderling-model.js'
import { clamp, rng, smooth } from './coast.js'
import { angle, distance, heading, supportAt } from './grackle-flight.js'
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

function resident(id, perch) {
  const rand = rng(84112 + 4871 * id)
  const b = {
    id, species: 'kiskadee', perch, rand, state: 'perch', route: null,
    preen: false, fleeAt: -Infinity, next: 0, singAt: 0, phase: id * 3.1, pitch: 0, bank: 0, air: 0, open: 0, nod: 0, look: 0,
    crouch: 0, gape: 0, shake: 0, blink: 0, wet: 0, swallow: 0, catchId: null,
    callAt: -Infinity, voice: null, answerAt: Infinity, threatAt: -Infinity,
    glance: 0, tilt: 0, scanAt: -Infinity, blinkAt: -Infinity, landed: -Infinity,
    insect: null, events: { calls: 0, replies: 0, sallies: 0, strikes: 0, fish: 0, flights: 0 },
  }
  position(b, perch)
  b.yaw = perch.yaw ?? heading(b, { x: section(perch.z), z: perch.z - 0.6 })
  return b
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

function clear(h, a, to, start, duration, bend, rise, support, dest, player, king) {
  const n = Math.ceil((gap(a, to) + Math.abs(bend) + rise) / 0.14)
  for (let i = 1; i <= n; i++) {
    const p = arc(a, to, i / n, bend, rise)
    if (h.surface(p.x, p.z) > p.y + 0.005 || h.blocked?.(p.x, p.y + 0.07, p.z)) return false
    if (king && gap(p, king) < 0.4) return false
    if (player && distance(p, player) < 0.53 && p.y < player.y + 0.25 &&
        distance(p, player) < distance(a, player)) return false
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
function nearSurface(b, king, hunting, t) {
  let best = 3.9, choice
  for (const fish of hunting.fish) {
    if (!fish.active || (king && distance(fish, king) < 0.94)) continue
    const d = distance(b, fish)
    if (d < 0.65 || d > best) continue
    const depth = hunting.level(fish.x, fish.z, t) - fish.y
    if (depth < 0 || depth > 0.043) continue
    best = d
    choice = fish
  }
  return choice
}

function insect(b, t, level) {
  const z = clamp(b.z + (b.rand() - 0.5) * 4.4, 4.5, 21.9)
  const x = (z > 18 ? 7 + (z - 18) * 1.02 : section(z)) + (b.rand() - 0.5) * 1.1
  return { x, y: level(x, z, t) + 0.38 + b.rand() * 0.96, z }
}

function depart(b, to, t, h, player, king, hunting, target, escape = false) {
  const launch = t + (escape ? 0.09 : target ? 0.38 : 0.19)
  const from = supportAt(b.perch, launch)
  const dest = supportAt(to, launch)
  const fish = target?.id != null ? target : null
  const f = {
    to, from, target, fish, targetStart: fish && { x: fish.x, z: fish.z }, launch, hit: false, yaw: heading(from, target || dest),
    glance: b.look, tilt: b.nod, goal: {}, pitch: 0, rise: target ? 0.24 : 0.45, bend: 0.33 * (b.id ? -1 : 1),
  }
  if (target) {
    aim(f, target, hunting.level(target.x, target.z, t))
    if (gap(f.goal, from) < 0.65) return false
  } else position(f.goal, dest)
  const out = 0.18 + gap(from, f.goal) / 5.95
  f.approach = launch + out
  f.contact = f.approach + (fish ? 0.17 : 0.025)
  f.leave = f.contact + (fish ? 0.19 : 0.087)
  f.end = target ? f.leave + 0.19 + gap(f.goal, dest) / 5.3 : f.approach
  const end = supportAt(to, f.end)
  if (!target) position(f.goal, end)
  // A stem on the inside bend can block a straight drop. Look for
  // open air on both legs before committing to the low approach.
  const bend = [f.bend, -f.bend, 0.15, -0.15, 0.57, -0.57].find(k =>
    clear(h, from, f.goal, launch, out, k, f.rise, b.perch, target ? null : to, player, king) &&
    (!target || clear(h, f.goal, end, f.leave, f.end - f.leave, k, 0.41, null, to, player, king)))
  if (bend == null) return false
  f.bend = bend
  b.route = f
  b.state = 'watch'
  if (target && !fish) b.insect = { ...target }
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
    // Track a nearby fish during the hover, then commit. A fast escape
    // or a deep dive can beat the strike even in the final two frames.
    if (until > 0.038 && fish.active && distance(f.targetStart, fish) < 0.32) {
      const level = hunting.level(fish.x, fish.z, t)
      if (level - fish.y < 0.045) aim(f, fish, level)
    }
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
  if (!fish) return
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
  }
}

function flight(b, t, dt, hunting) {
  const f = b.route
  const returning = f.target && t >= f.leave
  const u = clamp((t - f.launch) / (f.approach - f.launch))
  const v = clamp((t - f.leave) / (f.end - f.leave))
  const flare = smooth(f.end - 0.21, f.end, t)
  const lift = smooth(f.launch, f.launch + 0.13, t)
  b.air = lift * (1 - flare)
  b.open = smooth(f.launch - 0.048, f.launch + 0.072, t) * smooth(f.end + 0.046, f.end - 0.069, t)
  b.crouch = smooth(f.launch - 0.12, f.launch, t) * (1 - lift) * 0.9
  b.phase += dt * 2 * Math.PI * (7.4 + 2.6 * smooth(f.approach - 0.12, f.approach, t) * (1 - v))
  b.gape = Math.max(b.catchId != null ? 0.35 : 0, callGape(b, t))
  b.pitch = mix(0.16 * (1 - flare), -0.29, flare) * lift
  b.bank = Math.sin((returning ? v : u) * Math.PI) * f.bend * (returning ? 1.4 : 0.78)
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
    position(b, supportAt(b.perch, t))
    turn(b, f.yaw, dt * 14)
    return
  }
  b.look *= 1 - lift
  b.nod *= 1 - lift
  if (!f.target && f.end - f.launch > 1) {
    const glide = smooth(0.22, 0.37, u) * smooth(0.74, 0.62, u)
    b.open *= 1 - 0.42 * glide
  }
  const p = returning ? arc(f.goal, supportAt(f.to, t), v, f.bend, 0.41)
    : arc(f.from, f.goal, u, f.bend, f.rise)
  if (f.fish) {
    // Stay above the shoal while hovering. Only the final peck drops
    // through the last 30 cm, giving a startled fish time to escape.
    const lunge = smooth(0.11, 0.018, Math.abs(t - f.contact))
    p.y += 0.3 * (1 - lunge) * smooth(0, 1, u) * (1 - v)
  }
  let yaw = heading(b, p)
  if (f.target && !returning && t >= f.approach - 0.16)
    yaw = t <= f.contact + dt ? f.yaw : heading(b, f.to)
  if (distance(b, p) > 1e-5 || (f.target && !returning)) turn(b, yaw, dt * 19)
  b.bank += clamp((prev - b.yaw) * 1.1, -0.28, 0.28) * b.air
  position(b, p)
  b.state = returning ? 'return' : !f.target ? 'fly' : f.fish ? 'strike' : 'sally'
  if (t >= f.end) {
    b.route = null
    b.perch = f.to
    position(b, supportAt(f.to, t))
    b.state = 'perch'
    b.open = b.air = b.bank = 0
    b.landed = t
    b.preen = !!f.fish && b.wet > 0
    b.next = t + 2.4 + b.rand() * 4.5
    b.scanAt = t
  }
}

function watch(b, mate, player, t, dt, awake, alert) {
  const since = t - b.landed
  if (b.perch.yaw != null && since > 0.07) turn(b, b.perch.yaw, 9 * dt)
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
  }
  const rate = 1 - Math.exp(-19 * dt)
  b.look += (look - b.look) * rate
  b.nod += (nod - b.nod) * rate
}

export function kiskadees(perches, habitat) {
  const birds = []
  const quality = p => 0.65 * Math.min(2.6, p.y) - (p.shade ?? 0) - (p.type === 'rock' ? 1 : 0)
  const initial = [9.5, 12.6].map(z => {
    const merit = p => quality(p) - Math.abs(p.z - z) * 0.58 - 0.29 * Math.abs(p.x - section(z))
    return perches.slice().sort((a, b) => merit(b) - merit(a))
  })
  for (const list of initial) {
    const perch = list.find(p => !birds.some(b => gap(p, b) < 0.52))
    if (perch) birds.push(resident(birds.length, perch))
  }
  let initialized = false
  const homes = birds.map(b => b.perch)
  function reset() {
    initialized = false
    for (const b of birds) Object.assign(b, resident(b.id, homes[b.id]))
  }

  // Check the best few grips only on a decision or an alarm. Reserve the
  // outward and return perches until landing, even during a food sally.
  function move(b, mate, player, king, t, hunting, escape) {
    const candidates = []
    for (const site of perches) {
      const p = supportAt(site, t)
      const d = gap(b, p), room = distance(p, player)
      if (d < 0.75 || d > 15 || room < 1.65 || (king && gap(p, king) < 0.59)) continue
      if (mate && (mate.perch === site || mate.route?.to === site || gap(p, mate) < 0.62)) continue
      const far = mate ? Math.max(0, distance(p, mate) - 6) : 0
      const merit = quality(site) + b.rand() * 2 - 0.105 * d - 0.13 * far
        + (escape ? 0.24 * Math.min(room, 6) : 0)
      candidates.push({ site, merit })
    }
    candidates.sort((a, b) => b.merit - a.merit)
    for (const { site } of candidates.slice(0, 4))
      if (depart(b, site, t, habitat, player, king, hunting, null, escape)) return true
    return false
  }

  function step(t, dt, player, king, day, hunting) {
    if (!initialized) {
      initialized = true
      for (const b of birds) {
        b.next = t + (b.id ? 2.29 : 4.85)
        b.singAt = t + (b.id ? 12 : 0.98)
      }
    }
    for (const b of birds) {
      const mate = birds[1 - b.id]
      if (t > b.blinkAt + 0.08) b.blinkAt = t + 1.38 + b.rand() * 2.2
      b.blink = !day && !b.route ? 1 : clamp(1 - Math.abs(t - b.blinkAt) / 0.052)
      b.wet = Math.max(0, b.wet - dt * (b.shake ? 0.24 : 0.015))
      if (b.route) {
        flight(b, t, dt, hunting)
        continue
      }
      position(b, supportAt(b.perch, t))
      const d = distance(b, player)
      const closing = ((player.vx || 0) * (b.x - player.x) + (player.vz || 0) * (b.z - player.z)) / (d || 1)
      const alert = day && d < 1.86 + clamp(closing, 0, 2.2) * 0.55 && player.y > b.y - 1.7
      if (alert) b.threatAt = t
      watch(b, mate ?? b, player, t, dt, day, alert)
      if (!day || b.catchId != null || b.shake > 0) continue
      if (alert && d < 1.04 + clamp(closing, 0, 2.2) * 0.39 && t >= b.fleeAt) {
        b.fleeAt = t + 1.5
        if (t - b.callAt > 2) {
          riverCall(b, t, 'alarm')
          b.events.calls++
          if (mate) mate.threatAt = t
        }
        if (move(b, mate, player, king, t, hunting, true)) continue
      }
      if (t - b.landed < 1.45 || t - b.threatAt < 1 || t - b.callAt < 0.71) continue
      const reply = t >= b.answerAt && t - b.answerAt < 0.67
      if (reply || t >= b.singAt) {
        riverCall(b, t)
        b.singAt = t + 13 + b.rand() * 12
        b.answerAt = Infinity
        b.events.calls++
        if (reply) b.events.replies++
        else if (mate && t - mate.callAt > 4 && gap(b, mate) < 16) {
          mate.answerAt = t + 0.39 + 0.52 * b.rand()
          mate.singAt = Math.max(mate.singAt, t + 2)
        }
        continue
      }
      if (t < b.next || mate?.route || (b.answerAt > t && b.answerAt < t + 1.1)) continue
      b.next = t + 1.7 + 0.75 * b.rand()
      if (b.rand() < 0.26 && move(b, mate, player, king, t, hunting, false)) continue
      if (!hunting) continue
      const fish = b.rand() < 0.43 ? nearSurface(b, king, hunting, t) : null
      if (fish && depart(b, b.perch, t, habitat, player, king, hunting, fish)) continue
      for (let i = 0; i < 3; i++) {
        const bug = insect(b, t, hunting.level)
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
