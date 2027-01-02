import { cascadeFilm } from './cascade-film.js'
import { fallsDrips } from './falls-drips.js'
import { cascadeFluid, slide } from './cascade-fluid.js'
import { churn, drain, sheetFroth } from './cascade-froth.js'
import { falls, discharge, creekAt, pool } from './jungle-creek.js'
import { ledgeBack, ledgeFront, ledgeHeight, sprayHitsRock } from './falls-rock.js'
import { advect, divert, firstContact, insideBody, poolContact, receiver, sprayApproach, sweepBodies, sweptBounds } from './cascade-contact.js'
import { rng, land } from './coast.js'
import { maxFrameSeconds } from './day.js'
import { flowFraction } from './rain-cycle.js'

// Follow each parcel from the spring to the pool so even a free jet
// across a gap delivers the right volume and momentum.
export const rate = 60, strands = 16, rows = 154, maxFans = 64
// A display interval capped at 180 ms can cross eleven 60 Hz boundaries.
// The initial landing history is shorter and is not a live frame limit.
export const warmTicks = 8, maxLiveTicks = Math.ceil(maxFrameSeconds * rate)
export const startRange = 16, stopRange = startRange + .5

// During a short step back the solver still owns a live tick. Keep the
// same event cursor and bubble ages until it parks, even outside startRange.
export function activeCascade(flow, player) {
  return flow.tick !== undefined && Math.hypot(player.x - pool.x, player.z - pool.z) <= stopRange
}

const g = 9.81, span = falls.width / strands
const { min, max, abs, cos, sin, sqrt, hypot } = Math
const clamp = (v, a, b) => max(a, min(b, v))
const dropTime = (h, vy) => (sqrt(vy * vy + 2 * g * h) + vy) / g
const seedAt = (seed, i) => rng(seed ^ Math.imul(i, 0x9e3779b1))

// Residual cross-current and convergence at the narrow spring throat.
const lateralSpeed = a => -.07 - .108 * a.across

function surveyLip() {
  return Array.from({ length: strands }, (_, j) => {
    const across = (j + .5 - strands / 2) * span
    const z = falls.z + across
    const lip = creekAt(falls.x, z)
    const depth = max(0, lip.level - land(falls.x, z))
    const lateral = across / falls.width
    // Ridges on either side and smaller grooves in the lip concentrate
    // the discharge. Thin marginal tongues can pinch off in flight.
    const low = ledgeHeight(0, 15, z)
    const channel = clamp(.32 + .54 * (1.79 - low) + .61 * Math.exp(-((across + .064) ** 2) / .012) +
      .39 * Math.exp(-((across - .289) ** 2) / .004) - .21 * Math.exp(-((across - .17) ** 2) / .006), .045, 1)
    const speed = -lip.vx * (.95 + .11 * channel - .72 * lateral ** 2)
    return { across, z, speed, channel, area: depth * span }
  })
}

// Trace the first intersection of a falling stream with a block crown.
// Distinct stones can end on different sides of the same trajectory.
// Crossing a notch without hitting stone preserves the entire free arc.
function contact(a) {
  const { stage, x, y, z, vx, vy, vz } = a
  let t = dropTime(y - falls.y, vy)
  if (stage < 2) {
    // Bound the contact by the pool and work backwards from each
    // trial height. Refine only the cases near a change of facet.
    t = dropTime(max(0, y - ledgeHeight(stage, x, z)), vy)
    for (let n = 0; n < 7; n++) {
      const h = ledgeHeight(stage, x - vx * t, z + vz * t)
      const next = dropTime(max(0, y - h), vy)
      if (abs(next - t) < .00008) break
      t = next
    }
  }
  a.hx = x - vx * t
  a.hz = z + vz * t
  a.hy = stage === 2 ? falls.y : ledgeHeight(stage, a.hx, a.hz)
  if (stage < 2 && (a.hx < ledgeFront(stage, a.hz) || t <= 0 ||
      abs(y + t * (vy - .5 * g * t) - a.hy) > .006)) return false
  a.hit = a.start + t
  return true
}

// Follow the cross grade over the broken surface. The parcels in a
// shallow groove keep their lateral momentum as they leave its end.
// Store a short, reusable polyline to replay the same turns on the mesh.
const step = .035
function runout(a, cross, swirl) {
  const normal = (a.hit - a.start) * g - a.vy
  let x = a.hx, z = a.hz, h = a.hy
  let vx = clamp(.61 * a.vx + .128 * normal + .047 * swirl, .82, 1.41)
  let vz = .59 * a.vz + .10 * cross
  const path = a.path ??= new Float32Array(66)
  let n = 0
  path[0] = x
  path[1] = z
  for (; n < 32; n++) {
    const grade = (ledgeHeight(a.stage, x, z + .026) - ledgeHeight(a.stage, x, z - .026)) / .052
    vz = clamp(.85 * vz - .037 * clamp(grade, -.83, .83), -.44, .44)
    const nextZ = clamp(z + step * vz / vx, falls.z - .69, falls.z + .69)
    const edge = ledgeFront(a.stage, nextZ)
    const nextX = min(x, max(x - step, edge))
    if (x - nextX < .0002) break
    const y = ledgeHeight(a.stage, nextX, nextZ)
    // A submerged seam carries a film. A sharp drop releases it.
    if (h - y > .055) break
    if (y - h > .038) {
      vz *= -.58
      if (x - step < ledgeFront(a.stage, z)) break
      x -= step
      h = ledgeHeight(a.stage, x, z)
    } else {
      vx = clamp(.965 * vx + .031 + 1.35 * (h - y), .79, 1.43)
      x = nextX
      z = nextZ
      h = y
    }
    path[2 * n + 2] = x
    path[2 * n + 3] = z
    if (x <= edge + .0002) { n++; break }
  }
  if (!n) { path[2] = x; path[3] = z }
  a.count = n
  a.exitX = x
  a.exitZ = z
  a.exitY = h + .033
  a.speed = vx
  a.turn = vz
  a.transit = max(.0001, (a.hx - x) / vx)
}

function trace(p, source, swirl, cross) {
  let x = falls.x, y = falls.y + falls.drop, z = source.z, start = 0
  let vx = p.vx, vy = p.vy, vz = p.vz, air = 0, froth = 0, support = -1
  for (let stage = 0; stage < 3; stage++) {
    const a = p.arcs[stage]
    a.stage = stage
    a.air = air
    a.froth = froth
    a.churn = 0
    a.x = x
    a.y = y
    a.z = z
    a.start = start
    a.vx = vx
    a.vy = vy
    a.vz = vz
    a.support = support
    a.skip = !contact(a)
    if (a.skip) {
      a.hit = start
      continue
    }
    if (stage === 2) break
    runout(a, cross, swirl)
    const normalSpeed = g * (a.hit - start) - vy
    a.churn = churn(drain(froth, a.hit - start, false), normalSpeed, p.rough)
    froth = drain(a.churn, a.transit, true)
    const entrain = min(.8, normalSpeed ** 2 * (.019 + .04 * p.rough))
    air = (air + (1 - air) * entrain) * Math.exp(-a.transit * .96)
    start = a.hit + a.transit
    x = a.exitX
    y = a.exitY
    z = a.exitZ
    vx = a.speed
    vy = -.14 * vx
    vz = a.turn
    support = stage
  }
}

// Survey the undisturbed flow for the long-term stain on the stone.
// Keep this independent of the session seed and any temporary obstacles.
export function wetTracks() {
  const tracks = []
  for (const a of surveyLip()) {
    const p = { arcs: [{}, {}, {}], vx: max(a.speed, 1.3), vy: 0, vz: lateralSpeed(a), rough: .42 }
    trace(p, a, 0, 0)
    for (const arc of p.arcs) {
      if (arc.skip || arc.stage === 2) continue
      for (let j = 0; j <= arc.count; j++) {
        const x = arc.path[2 * j], z = arc.path[2 * j + 1]
        tracks.push({ x, z, y: ledgeHeight(arc.stage, x, z),
          radius: .104 + .096 * a.channel + (j ? 0 : .084), lip: j === arc.count })
      }
    }
    tracks.push({ x: falls.x, z: a.z, y: falls.y + falls.drop - .1, radius: .25, lip: true })
  }
  return tracks
}

// Shared by the particle skin and detached beads. Shelf films lie flat
// against the scanned profile. Airborne segments accelerate under gravity.
export function trajectory(out, p, age) {
  if (p.live) {
    const s = p.live
    const dt = clamp(age - s.age, 0, 1 / rate)
    // A live jet still falls between corrections. Leave supported
    // films and the brief submerged tail on their existing paths.
    const dv = s.run || p.stage === 3 ? 0 : g * dt
    out.x = s.x + s.vx * dt
    out.y = s.y + dt * (s.vy - .5 * dv)
    out.z = s.z + s.vz * dt
    out.vx = -s.vx
    out.vy = s.vy - dv
    out.vz = s.vz
    out.stage = s.stage
    out.progress = s.progress
    out.run = s.run
    return out
  }
  const stage = age < p.arcs[1].start ? 0 : age < p.arcs[2].start ? 1 : 2
  const a = p.arcs[stage]
  const dt = age - a.start
  out.stage = stage
  out.run = stage < 2 && age > a.hit
  if (out.run) {
    const u = min(1, (age - a.hit) / a.transit)
    const r = u * a.count, i = min(max(0, a.count - 1), Math.floor(r)), f = r - i
    const path = a.path
    out.x = path[i * 2] * (1 - f) + path[i * 2 + 2] * f
    out.z = path[i * 2 + 1] * (1 - f) + path[i * 2 + 3] * f
    out.y = ledgeHeight(stage, out.x, out.z) + .028 + .005 * u
    out.vx = a.speed
    out.vy = -.14 * a.speed
    out.vz = (path[i * 2 + 3] - path[i * 2 + 1]) * a.count / a.transit
    out.progress = 1 - .74 * u
  } else {
    out.x = a.x - a.vx * dt
    out.y = a.y + dt * (a.vy - .5 * g * dt)
    out.z = a.z + a.vz * dt
    out.vx = a.vx
    out.vy = a.vy - g * dt
    out.vz = a.vz
    out.progress = dt / (a.hit - a.start)
  }
  return out
}

// Resolve half the ballistic drops. Immutable launch data keeps the same
// choice for a drop's whole lifetime, including its point and mesh passes.
// Quantize time because detached beads recover it by subtracting their age.
export function showDrop(start, seed) {
  const key = Math.round(start * 60000) ^ Math.round(seed * 1e9)
  return Math.imul(key, 0x9e3779b1) < 0
}

// Bits 1, 2, 4 are the same three positions on the moving rim in the
// solver and the mesh. A knot follows its own arc, not the fan centre.
function rimSide(c, bit) {
  return bit === 2 ? c.bias : (bit === 1 ? -.72 : .72) + .31 * c.bias
}

export function rimLaunch(c, bit, out) {
  const side = rimSide(c, bit), s = side * c.width
  out.x = c.x
  out.y = c.y
  out.z = c.z
  out.vx = c.vx - c.vz * s
  out.vz = c.vz + c.vx * s
  out.vy = c.lift * (1.14 - .24 * side * side + .26 * c.bias * side)
}

export function beadLife(t, e, flow) {
  // A splash deflected down by a moving obstacle is still point spray.
  // Only shed beads have a remaining flight to bound their mesh lifetime.
  if (e.vy >= 0 || e.r < .0025 || !(e.remaining > 0)) return
  const age = t - e.t, life = age / min(.23, e.remaining)
  if (age <= 0 || life >= 1) return
  // Fractional frames can cross the receiver before the next fixed
  // tick. Only the live owner tests it. Worker packets are prefiltered.
  if (flow?.landed?.(e, age)) return
  return life
}

export function cascadeFlow(seed = 413993) {
  const nozzle = surveyLip()
  const film = cascadeFilm(rate)
  const drips = fallsDrips(seed, rate)
  const history = Array.from({ length: rows }, () => nozzle.map(() => ({
    arcs: [{}, {}, {}],
  })))
  const swirl = new Float32Array(strands), turn = new Float32Array(strands)
  const events = [], beads = [], strikes = [], crowns = [], inflow = []
  let tick, poolLevel, pressure = 0, obstacles = [], bounds, fluid, primedUntil
  function sweep(bodies, steps) {
    obstacles = bodies.length ? sweepBodies(obstacles, bodies, steps) : []
    bounds = obstacles.length ? sweptBounds(obstacles) : null
  }
  const slot = i => ((i % rows) + rows) % rows
  const row = i => history[slot(i)]
  const arrivals = Array.from({ length: rows }, () => [])

  function enableFluid(gpu) {
    fluid?.dispose()
    reset()
    fluid = cascadeFluid(rate, rows, row, film, gpu)
  }

  function reset() {
    fluid?.reset()
    primedUntil = undefined
    for (const queue of arrivals) queue.length = 0
    tick = poolLevel = undefined
    obstacles = []
    bounds = null
    pressure = 0
    film.reset()
    drips.reset()
    events.length = beads.length = crowns.length = inflow.length = strikes.length = 0
    swirl.fill(0)
    turn.fill(0)
  }

  function disturb(x, z, power) {
    if (tick === undefined || x < falls.x || x > falls.x + 1.6) return
    const source = creekAt(x, z)
    if (!source || source.bank >= 0) return
    // Remaining travel in full-current ticks. A disturbance upstream
    // slows down or speeds up with the water carrying it to the brink.
    const remaining = rate * ((x - falls.x) / -source.vx)
    inflow.push({ remaining, z, power: min(1, power) })
  }

  function launch(i, random) {
    const layer = row(i)
    // Relative head at an ideal broad crest (unit flow ~ head^1.5).
    // Use the surveyed grooves to partition that flow, not as a measured
    // rating curve. The two low notches outlast the shoulders and saddle.
    const fraction = flowFraction(i / rate)
    const drawdown = 1 - fraction ** (2 / 3)
    pressure = .94 * pressure + .19 * (random() - .5)
    for (let k = inflow.length - 1; k >= 0; k--) {
      const d = inflow[k]
      d.remaining -= fraction
      if (d.remaining >= -.5 * fraction) continue
      for (let j = 0; j < strands; j++) {
        const offset = nozzle[j].z - d.z
        const push = Math.exp(-18 * offset * offset) * d.power
        swirl[j] = min(1.3, swirl[j] + .85 * push)
        turn[j] += 2 * offset * push
      }
      inflow.splice(k, 1)
    }
    let total = 0
    for (let j = 0; j < strands; j++) {
      const p = layer[j], a = nozzle[j]
      const s = swirl[j] = .94 * swirl[j] + .32 * (random() - .5)
      const c = turn[j] = .96 * turn[j] + .19 * (random() - .5)
      const grain = random() - .5
      // Keep the noise sequence and fixed row layout even when a lane
      // dries. Retire the slot before any pressure, film or spray work.
      const head = 1 - drawdown / (.36 + .64 * a.channel)
      p.live = null
      if (head < .01) {
        p.volume = p.load = p.radius = 0
        p.stage = 3
        p.end = -Infinity
        continue
      }
      p.vx = clamp(a.speed * (1 + .052 * pressure + .068 * s), .89, 1.48)
      p.vy = .075 * s + .028 * grain
      p.vz = lateralSpeed(a) + .087 * c
      // The stream is still supported on the sloped rear of the chute
      // until it clears the back of the receiving shelf.
      const endZ = a.z + .34 * p.vz
      const limit = ledgeBack(endZ) - .018
      const time = dropTime(falls.y + falls.drop - ledgeHeight(0, limit, endZ), p.vy)
      p.vx = max(p.vx, (falls.x - limit) / time)
      p.load = clamp(.29 + .76 * a.channel + .58 * s + .15 * grain, .028, 1.54) * sqrt(head)
      p.rough = min(1, abs(s) + .56 * abs(c) + .26 * abs(grain))
      p.volume = a.area * p.vx * p.load * head
      total += p.volume
      p.stage = 0
      p.released = 0
      p.side = Math.sign(a.across)
      if (fluid && tick !== undefined) {
        p.live = { x: falls.x, y: falls.y + falls.drop, z: a.z, vx: -p.vx, vy: p.vy, vz: p.vz,
          stage: 0, progress: 0, age: 0, run: false, air: 0, froth: 0, touch: null }
        p.end = Infinity
      } else {
        trace(p, a, s, c)
        while (p.arcs[p.stage].skip) p.stage++
        p.end = p.arcs[2].hit
      }
    }
    // Normalize only at birth. Parcels already in flight, clinging to
    // stone or landing in the pool keep the volume they left with.
    const scale = discharge * fraction / (rate * total)
    for (const p of layer) {
      if (!p.volume) continue
      p.volume *= scale
      p.radius = clamp(sqrt(p.volume * rate / (Math.PI * 2.6)), .01, .042)
    }
  }

  function splash(p, a, i, t, x, y, z, vy, random, hit, secondary = false) {
    if (tick === undefined) return
    if (hit) {
      // The solver stores a contact on the body's end-of-step pose.
      // Emit from that material point at impact, before it moves on.
      const lag = 1 - hit.u, b = hit.obstacle
      t = (i - lag) / rate
      x = hit.x - lag * b.dx
      y = hit.y - lag * b.dy
      z = hit.z - lag * b.dz
    }
    const { stage, vx, vz } = a
    const { volume, rough } = p
    const strike = { i, t, stage, x, y, z, vx: -vx, vy: -vy, vz, volume, rough }
    if (secondary) Object.assign(strike, { secondary, wall: p.wall, speed: vy })
    if (hit) {
      const { obstacle, nx, ny, nz } = hit
      Object.assign(strike, { obstacle, nx, ny, nz, speed: vy })
    }
    strikes.push(strike)
    // At each collision, incoming energy ejects a fan. The strongest
    // jets split at the rim while slower ones feed the clinging film.
    const energy = .5 * volume * vy * vy * (1 + 1.7 * rough)
    if (!hit) drips.strike(stage, x, y, z, energy)
    const pool = stage === 2 && !hit
    if (random() >= (pool ? 194 : secondary ? 720 : 156) * energy) return
    const angle = (random() - .5) * 4.75
    const fine = secondary ? .72 : 1
    const launchSpeed = sprayApproach(hit, vy, rate)
    // The ejected volume inherits its parent air and gains a separate
    // optical tracer from the resolved normal impact. A slow graze
    // cannot make white spray merely by passing the stochastic gate.
    const incoming = secondary ? p.froth : p.live?.froth ??
      (a.churn || drain(a.froth ?? 0, max(0, a.hit - a.start), false))
    const froth = churn(incoming, launchSpeed, rough)
    const radial = fine * launchSpeed * (.19 + .4 * random())
    let dx = -.37 * vx - radial * cos(angle)
    let dz = vz + radial * sin(angle)
    // A glancing hit on a slope spreads sideways across the stone.
    // Point the ejecta downhill, preserving the arriving cross-current.
    let lift = fine * vy * (.26 + .09 * rough + .51 * random() ** 2)
    if (!hit && !pool) {
      const grade = (ledgeHeight(stage, x, z + .018) - ledgeHeight(stage, x, z - .018)) / .036
      dz -= .32 * vy * clamp(grade, -.83, .83)
      dx -= min(.62, .13 * vy)
      lift *= 1 - .24 * min(1, abs(grade))
    }
    const plume = pool && !secondary && random() < (.081 + .09 * rough) * p.load
    const mist = lift > 1.95 && random() < (plume ? .65 : .052) * (.7 + rough)
    if (hit) {
      // Keep the full impact energy for selection and the seeded mist
      // draw above. Only the outgoing velocity uses the transfer limit.
      if (launchSpeed < vy) lift *= launchSpeed / vy
      // Use the full normal, including beneath a descending stone.
      const outward = max(0, .31 * launchSpeed - dx * hit.nx - dz * hit.nz - lift * hit.ny)
      dx += hit.nx * outward
      lift += hit.ny * outward
      dz += hit.nz * outward
      x += .014 * hit.nx
      y += .014 * hit.ny
      z += .014 * hit.nz
    } else y += .014
    events.push({ i, stage, x, y, z, t, vx: dx, vz: dz, vy: lift, r: fine * (.0023 + .0035 * random()),
      plume, mist: mist && lift > 0 })
    const fan = random() < .26 + .36 * rough
    if (!fan) return
    const width = fine * (.15 + .42 * random()), bias = random() - .5
    if (lift > 0 && crowns.length < maxFans) {
      const c = { stage, x: strike.x, y: strike.y, z: strike.z, t,
        vx: dx, vz: dz, lift: .78 * lift, width, bias, knots: 0, froth }
      for (let bit = 1; bit <= 4; bit *= 2) if (showDrop(t, rimSide(c, bit))) c.knots |= bit
      crowns.push(c)
    }
    const count = 2 + Math.floor(4 * random() * (.5 + rough))
    for (let j = 0; j < count; j++) {
      const side = 2 * (j + random()) / count - 1
      const spread = side * width
      const speed = .76 + .43 * random()
      let sx = (dx - dz * spread) * speed, sz = (dz + dx * spread) * speed
      let sy = lift * (.76 + .31 * random() + .22 * bias * side)
      if (hit) {
        const outward = max(0, .1 * launchSpeed - sx * hit.nx - sy * hit.ny - sz * hit.nz)
        sx += hit.nx * outward
        sy += hit.ny * outward
        sz += hit.nz * outward
      }
      events.push({ i, stage, x, y, z, t, vx: sx, vz: sz, vy: sy, r: .0016 + .0027 * random() })
    }
  }

  const from = {}, to = {}
  function redirect(p, i, age, level, impact, random) {
    const dt = 1 / rate
    let s = p.live
    const before = s?.stage, running = s?.run
    if (s) {
      from.x = s.x
      from.y = s.y
      from.z = s.z
      s.froth = drain(s.froth, dt, s.run)
      if (fluid && tick !== undefined) fluid.move(s)
      else {
        advect(s, dt)
        s.progress = min(1, s.progress + dt * 3)
      }
    } else {
      // Unobstructed arcs stay analytic. Only sections inside a body's
      // swept X range need the more expensive shelf and flight samples.
      const stage = age < p.arcs[1].start ? 0 : age < p.arcs[2].start ? 1 : 2
      const a = p.arcs[stage]
      const run = age > a.hit && stage < 2
      const reach = p.radius + .065
      // The sampled shelf path never reverses X. Its ends bound the
      // whole run, including Float32 path rounding inside the margin.
      if (run && (a.hx + reach < bounds.left || a.exitX - reach > bounds.right)) return false
      const x = run ? trajectory(to, p, age).x : a.x - a.vx * (age - a.start)
      if (x + reach < bounds.left || x - reach > bounds.right) return false
      let near = false
      for (const b of obstacles) {
        if (abs(x - b.x) <= reach + b.rx + abs(b.dx) + abs(b.dhx ?? 0)) {
          near = true
          break
        }
      }
      if (!near) return false
      trajectory(from, p, age - dt)
      if (!run) trajectory(to, p, age)
    }
    let hit = bounds && firstContact(from, s ?? to, obstacles, p.radius, bounds)
    // A submerged obstacle cannot deflect water that reached the pool
    // earlier in the tick. Keep the endpoint for the post-deflection test.
    const coupled = fluid && tick !== undefined
    let fraction = hit && coupled && before === 2 ? poolContact(from, s, level, rate, hit.u) : undefined
    if (fraction !== undefined) hit = null
    if (!s && !hit) return false
    if (hit) {
      if (!s) {
        const froth = sheetFroth(p, from.stage, age - dt)
        s = p.live = { ...from, since: age, vx: -from.vx, air: p.arcs[from.stage].air,
          froth: drain(froth, dt, from.run) }
        p.end = Infinity
      }
      const dx = hit.x - hit.obstacle.x, dz = hit.z - hit.obstacle.z
      const side = Math.sign(dz - dx * s.vz / max(.1, -s.vx)) || p.side
      const speed = divert(s, hit, dt, side)
      if (speed > .25 && s.touch !== hit.obstacle.id) {
        s.froth = churn(s.froth, speed, p.rough)
        const a = { stage: s.stage, vx: -s.vx, vz: s.vz }
        splash(p, a, i, i / rate, s.x, s.y, s.z, speed, random, hit)
      }
      s.touch = hit.obstacle.id
    } else {
      s.touch = null
    }
    let y
    if (!coupled || hit || s.stage < 2) y = receiver(s, level, fluid && !hit ? from : null)
    if (coupled) {
      if (s.stage === 2 && !hit) {
        // A fast parcel can also clear the last shelf this tick.
        fraction ??= poolContact(from, s, level, rate)
        if (fraction !== undefined) y = s.y
      }
      p.stage = s.stage
      if (!s.run) {
        const bed = s.stage === 2 ? falls.y : ledgeHeight(s.stage, s.x, s.z)
        s.progress = max(0, -s.vy) / sqrt(max(.01, s.vy ** 2 + 2 * g * max(0, s.y - bed)))
      }
    }
    if (running && before < s.stage && tick !== undefined && !hit) {
      // Intersect the skewed lip. Either endpoint of a fast substep can
      // be too far from its edge to supply the adhering layer.
      let x = from.x, z = from.z
      if (fluid) {
        const start = from.x - ledgeFront(before, from.z)
        const end = s.x - ledgeFront(before, s.z)
        if (start >= 0 && end < 0) {
          const u = start / (start - end)
          x += u * (s.x - x)
          z += u * (s.z - z)
        }
      }
      film.feed(p, before, x, z, hypot(s.vx, s.vz), s.air, s.froth)
    }
    if (y !== undefined) {
      const vy = max(.15, -s.vy)
      const a = { stage: s.stage, vx: -s.vx, vz: s.vz }
      if (s.stage === 2) {
        impact(s.x, s.z, p.volume * vy, p.rough, s.air, p.volume * s.vx, p.volume * s.vz, p.volume)
        p.end = age
        p.stage = 3
        s.y = y
      } else {
        s.air += (1 - s.air) * min(.8, vy ** 2 * (.019 + .04 * p.rough))
        s.froth = churn(s.froth, vy, p.rough)
        if (fluid && tick !== undefined) slide(s, .72)
        else {
          s.vx = clamp(.66 * s.vx - .13 * vy, -1.67, -.45)
          s.vz *= .76
          s.vy = .14 * s.vx
        }
      }
      const contactTime = fraction === undefined ? i / rate : (i - 1 + fraction) / rate
      splash(p, a, i, contactTime, s.x, y, s.z, vy, random)
    }
    s.age = age
    return true
  }

  // Debit the parent only once it reaches the edge, after any collision
  // upstream has had a chance to change which crack gets the water.
  function release(p, a) {
    const b = p.arcs[a.support]
    film.feed(p, b.stage, b.exitX, b.exitZ, b.speed, a.air, a.froth)
    p.released = a.stage
  }

  const bead = {}, ignore = () => {}
  function landed(e, age, descending = true) {
    const x = e.x + age * e.vx, z = e.z + age * e.vz, y = e.y + age * (e.vy - .5 * g * age)
    const a = max(0, age - 1 / rate, descending ? min(age, e.vy / g) : 0)
    if (age > 0 && sprayHitsRock(x, y, z, e.x + a * e.vx, e.y + a * (e.vy - .5 * g * a), e.z + a * e.vz)) return true
    if (descending && y <= poolLevel(x, z, falls.y)) return true
    for (const b of obstacles) if (insideBody(b, x, y, z)) return true
    return false
  }

  // Retire each returning drop even on skipped display ticks. Between
  // solves, only filter the draw: a camera frame must not mutate history.
  const rim = {}
  function rimMask(c, t) {
    const age = t - c.t
    let mask = c.knots
    for (let bit = 1; bit <= mask; bit *= 2) {
      if (!(mask & bit)) continue
      rimLaunch(c, bit, rim)
      // A crest may rise out of the pool, not through a body or ledge.
      const descending = rim.vy < g * age
      if (rim.vy <= .5 * g * age || landed(rim, age, descending)) mask &= ~bit
    }
    return mask
  }

  // Archive incoming paths and their runoff in chronological order. A release
  // is consumed before its parent slot can be reused. Do not send historical
  // impulses, pressure work, spray or bubbles into the live pool.
  function surveyRow(n, level, first) {
    launch(n, seedAt(seed, n))
    for (const p of row(n)) {
      if (p.stage === 3) continue
      if (obstacles.length) {
        // A stone left on a shelf must have its wake on the first visible tick.
        for (let j = 1; j < first - n && p.stage < 3; j++) {
          if (!p.live && j / rate > p.end) break
          redirect(p, n + j, j / rate, level, ignore)
        }
      }
      for (const a of p.arcs) {
        if (a.skip || a.support < 0 || (p.live && a.start >= p.live.since)) continue
        const delay = Math.ceil(a.start * rate)
        if (delay < rows - 1) arrivals[slot(n + delay)].push(p, a)
      }
    }
    const queue = arrivals[slot(n)]
    for (let j = 0; j < queue.length; j += 2) release(queue[j], queue[j + 1])
    queue.length = 0
    film.step(n, level, obstacles, ignore, bounds)
  }

  // Roll the same survey forward as the player approaches. Nothing is live
  // until advance() consumes the archive at the actual time of arrival.
  function prepare(first, budget, level, lead = 0) {
    const oldest = first - rows + 1
    if (tick !== undefined) return
    if (primedUntil === undefined || primedUntil < oldest || primedUntil > first) {
      reset()
      primedUntil = oldest - lead
    }
    const end = min(first, primedUntil + budget)
    while (primedUntil < end) surveyRow(primedUntil++, level, first)
  }

  function advance(i, level, impact, bodies = [], steps = 1, withPool = false) {
    if (tick === i) return
    if (tick !== i - 1) {
      // A seek or an obstacle in the chute needs a fresh, complete survey.
      if (bodies.length || primedUntil === undefined || primedUntil < i - rows + 1 || primedUntil > i)
        reset()
      if (bodies.length) sweep(bodies)
      for (let n = primedUntil ?? i - rows + 1; n < i; n++) surveyRow(n, level, i)
      primedUntil = undefined
      for (let k = 1; k < rows; k++) for (const p of row(i - k)) {
        if (p.live) continue
        const age = (k - 1) / rate
        while (p.stage < 3 && p.arcs[p.stage].hit <= age) p.stage++
        if (!fluid || p.stage === 3) continue
        const s = trajectory({}, p, age)
        s.age = age
        s.vx = -s.vx
        s.air = p.arcs[s.stage].air
        s.froth = sheetFroth(p, s.stage, age)
        p.live = s
        p.stage = s.stage
        p.end = Infinity
      }
    }
    fluid?.solve(i)
    sweep(bodies, steps)
    tick = i
    const random = seedAt(seed, i)
    launch(i, random)
    for (const list of [events, strikes]) {
      let expired = 0
      while (expired < list.length && i - list[expired].i > 14) expired++
      if (expired) list.splice(0, expired)
    }
    // Retire just the mesh at its first receiver, even on intermediate
    // ticks. Keep the launch for the spray pass that owns re-entry forces.
    poolLevel = level
    const t = i / rate
    let flying = 0
    for (const e of beads) {
      if (beadLife(t, e) === undefined) continue
      if (landed(e, t - e.t)) e.remaining = 0
      else beads[flying++] = e
    }
    beads.length = flying
    for (let j = crowns.length - 1; j >= 0; j--) {
      const c = crowns[j]
      if (i / rate - c.t > 2 * c.lift / g) crowns.splice(j, 1)
    }
    for (let k = 1; k < rows; k++) {
      const age = k / rate
      for (const p of row(i - k)) {
        if (p.stage === 3) continue
        if ((p.live || obstacles.length) && redirect(p, i, age, level, impact, random)) continue
        const a = p.arcs[p.stage]
        if (p.released < a.stage && a.support >= 0 && age >= a.start) release(p, a)
        if (age < a.hit - .05) continue
        let y = a.hy, x = a.hx, z = a.hz, contact = a.hit
        if (a.stage === 2) {
          y = level(x, z, falls.y)
          const dt = dropTime(a.y - y, a.vy)
          contact = a.start + dt
          x = a.x - a.vx * dt
          z = a.z + a.vz * dt
        }
        if (age < contact) continue
        const vy = (contact - a.start) * g - a.vy
        if (a.stage === 2) {
          // Ballistic arcs store positive travel towards decreasing X.
          // Deliver world-space horizontal momentum just like a deflected jet.
          impact(x, z, p.volume * vy, p.rough, a.air, -p.volume * a.vx, p.volume * a.vz, p.volume)
          p.end = contact
        }
        splash(p, a, i, (i - k) / rate + contact, x, y, z, vy, random)
        p.stage++
        if (p.arcs[p.stage]?.skip) p.stage++
      }
    }
    const splashRandom = seedAt(seed ^ 0x145ac9, i)
    film.step(i, level, obstacles, (p, speed, body, fraction = 1) => {
      const { stage, x, y, z, volume, rough, air } = p
      if (stage === 2 && !body)
        impact(x, z, volume * speed, rough, min(.95, air + .04), volume * p.vx, volume * p.vz, volume)
      splash(p, { stage, vx: -p.vx, vz: p.vz }, i, (i - 1 + fraction) / rate, x, y, z, speed, splashRandom, body, true)
    }, bounds)
    if (fluid) {
      for (const p of row(i + 1)) if (p.stage !== 3) {
        film.retain(p, i)
        p.stage = 3
        p.end = -Infinity
      }
      if (!withPool && steps === 1) fluid.predict(i + 1)
    }
    drips.step(t, level)
    for (const c of crowns) c.knots = rimMask(c, t)
    // Necking at low discharge sheds a moving bead in the same
    // trajectory as its parent, including on the two lower falls.
    for (let j = 0; j < strands; j++) {
      const k = 6 + Math.floor(random() * (rows - 6))
      const p = row(i - k)[j]
      if (p.stage >= 3 || random() > .09 + .29 * p.rough) continue
      trajectory(bead, p, k / rate)
      if (bead.run || bead.progress < .29) continue
      const { x, y, z, stage } = bead
      const remaining = p.live ? .23 : p.arcs[stage].hit - k / rate
      const drop = { i, stage, x, y, z, t: i / rate, froth: sheetFroth(p, stage, k / rate), remaining, vx: -bead.vx - random() * .54,
        vy: bead.vy, vz: bead.vz + (random() - .5) * .96, r: .0014 + random() * .0042 }
      events.push(drop)
      // Only these launches can supply mesh beads. Keep the same objects
      // in launch order so a receiver retires a bead in both mesh paths.
      beads.push(drop)
    }
  }
  return {
    seed, row, film, drips, events, beads, crowns, strikes, landed, rimMask, advance, reset, disturb, enableFluid, prepare,
    get fluid() { return fluid },
    get obstacles() { return obstacles },
    get tick() { return tick },
  }
}
