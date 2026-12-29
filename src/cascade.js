import { falls, discharge, creekAt } from './jungle-creek.js'
import { ledgeBack, ledgeFront, ledgeHeight } from './falls-rock.js'
import { advect, divert, firstContact, receiver, sweepBodies } from './cascade-contact.js'
import { rng, land } from './coast.js'

// Following each parcel through all three drops keeps the water that
// leaves a shelf linked to the strike and pressure pulse that fed it.
export const rate = 60, strands = 16, rows = 154, maxFans = 64
const g = 9.81, span = falls.width / strands
const { min, max, abs, cos, sin, sqrt } = Math
const clamp = (v, a, b) => max(a, min(b, v))
const dropTime = (h, vy) => (sqrt(vy * vy + 2 * g * h) + vy) / g
const seedAt = (seed, i) => rng(seed ^ Math.imul(i, 0x9e3779b1))

function surveyLip() {
  return Array.from({ length: strands }, (_, j) => {
    const across = (j + .5 - strands / 2) * span
    const z = falls.z + across
    const lip = creekAt(falls.x, z)
    const depth = max(0, lip.level - land(falls.x, z))
    const lateral = across / falls.width
    // Ridges on either side and smaller grooves in the lip concentrate
    // the discharge. Thin marginal tongues can pinch off in flight.
    const channel = .5 + .5 * cos(31 * across + .8 * sin(13 * across))
    const speed = -lip.vx * (.95 + .11 * channel - .72 * lateral ** 2)
    return { across, z, speed, channel, area: depth * span }
  })
}

// Solve for the first intersection of the parabola with the sloping
// ledge. The surface's small grade makes time-of-flight iteration contract.
function trace(p, source, swirl, cross) {
  let x = falls.x, y = falls.y + falls.drop, z = source.z, start = 0
  let vx = p.vx, vy = p.vy, vz = p.vz, air = 0
  for (let stage = 0; stage < 3; stage++) {
    const a = p.arcs[stage]
    a.stage = stage
    a.air = air
    a.x = x
    a.y = y
    a.z = z
    a.start = start
    a.vx = vx
    a.vy = vy
    a.vz = vz
    let target = stage === 2 ? falls.y : ledgeHeight(stage, x, z)
    let t = dropTime(y - target, vy)
    if (stage < 2) {
      for (let n = 0; n < 4; n++) {
        target = ledgeHeight(stage, x - vx * t, z + vz * t)
        t = dropTime(y - target, vy)
      }
    }
    a.hit = start + t
    a.hx = x - vx * t
    a.hy = target
    a.hz = z + vz * t
    if (stage === 2) break

    // Lose normal momentum on impact. A fraction turns into a spreading
    // film, steered by the cross-slope of the actual rock under the jet.
    const mid = (a.hx + ledgeFront(stage, a.hz)) * .5
    const grade = (ledgeHeight(stage, mid, a.hz + .036) - ledgeHeight(stage, mid, a.hz - .036)) / .072
    const normalSpeed = g * t - vy
    const push = .64 * vx + .125 * normalSpeed
    const turn = clamp(.24 * vz - .58 * grade + .11 * cross, -.29, .29)
    const side = clamp(a.hz - falls.z + turn * .33, -.61, .61)
    z = falls.z + side
    x = ledgeFront(stage, z)
    y = ledgeHeight(stage, x, z) + .038
    const run = a.hx - x
    const transit = run / max(1, push)
    start = a.hit + transit
    // Carry a bounded fraction of trapped air into the next free jet.
    // Rougher impacts entrain more, longer shelf transits let it drain.
    const entrain = min(.8, normalSpeed ** 2 * (.019 + .04 * p.rough))
    air = (air + (1 - air) * entrain) * Math.exp(-transit * .96)
    vx = clamp(push + .04 * swirl, .83, 1.31)
    vy = -.13 * vx
    vz = turn * .34
  }
}

// Shared by the particle skin and detached beads. Shelf films lie flat
// against the scanned profile. Airborne segments accelerate under gravity.
export function trajectory(out, p, age) {
  if (p.live) {
    const s = p.live
    const dt = clamp(age - s.age, 0, 1 / rate)
    out.x = s.x + s.vx * dt
    out.y = s.y + s.vy * dt
    out.z = s.z + s.vz * dt
    out.vx = -s.vx
    out.vy = s.vy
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
    const b = p.arcs[stage + 1]
    const u = (age - a.hit) / (b.start - a.hit)
    out.x = a.hx + (b.x - a.hx) * u
    out.z = a.hz + (b.z - a.hz) * u
    out.y = ledgeHeight(stage, out.x, out.z) + .029 + .009 * u
    out.vx = b.vx
    out.vy = -.14 * b.vx
    out.vz = (b.z - a.hz) / (b.start - a.hit)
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

export function cascadeFlow(seed = 413993) {
  const nozzle = surveyLip()
  const history = Array.from({ length: rows }, () => nozzle.map(() => ({
    arcs: [{}, {}, {}],
  })))
  const swirl = new Float32Array(strands), turn = new Float32Array(strands)
  const events = [], strikes = [], crowns = [], inflow = []
  let tick, pressure = 0, obstacles = []
  const row = i => history[((i % rows) + rows) % rows]

  function reset() {
    tick = undefined
    obstacles = []
    pressure = 0
    events.length = crowns.length = inflow.length = strikes.length = 0
    swirl.fill(0)
    turn.fill(0)
  }

  function disturb(x, z, power) {
    if (tick === undefined || x < falls.x || x > falls.x + 1.6) return
    const source = creekAt(x, z)
    if (!source || source.bank >= 0) return
    const delay = (x - falls.x) / -source.vx
    inflow.push({ arrival: tick + 1 + Math.round(rate * delay), z, power: min(1, power) })
  }

  function launch(i, random) {
    const layer = row(i)
    pressure = .94 * pressure + .19 * (random() - .5)
    for (let k = inflow.length - 1; k >= 0; k--) {
      const d = inflow[k]
      if (d.arrival > i) continue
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
      p.vx = clamp(a.speed * (1 + .052 * pressure + .068 * s), .89, 1.48)
      p.vy = .075 * s + .028 * grain
      p.vz = .078 * c - .038 * sin(31 * a.across)
      // The stream is still supported on the sloped rear of the chute
      // until it clears the back of the receiving shelf.
      const endZ = a.z + .34 * p.vz
      const limit = ledgeBack(endZ) - .018
      const time = dropTime(falls.y + falls.drop - ledgeHeight(0, limit, endZ), p.vy)
      p.vx = max(p.vx, (falls.x - limit) / time)
      p.load = clamp(.29 + .76 * a.channel + .58 * s + .15 * grain, .028, 1.54)
      p.rough = min(1, abs(s) + .56 * abs(c) + .26 * abs(grain))
      p.volume = a.area * p.vx * p.load
      total += p.volume
      p.stage = 0
      p.live = null
      p.side = Math.sign(a.across)
      trace(p, a, s, c)
      p.end = p.arcs[2].hit
    }
    for (const p of layer) {
      p.volume *= discharge / (rate * total)
      p.radius = clamp(sqrt(p.volume * rate / (Math.PI * 2.6)), .01, .042)
    }
  }

  function splash(p, a, i, t, x, y, z, vy, random, hit) {
    if (tick === undefined) return
    const { stage, vx, vz } = a
    const { volume, rough } = p
    const strike = { i, t, stage, x, y, z, vx: -vx, vy: -vy, vz, volume, rough }
    if (hit) {
      const { obstacle, nx, ny, nz } = hit
      Object.assign(strike, { obstacle, nx, ny, nz, speed: vy })
    }
    strikes.push(strike)
    // At each collision, incoming energy ejects a fan. The strongest
    // jets split at the rim while slower ones feed the clinging film.
    const energy = .5 * volume * vy * vy * (1 + 1.7 * rough)
    const pool = stage === 2 && !hit
    if (random() >= (pool ? 194 : 83) * energy) return
    const angle = (random() - .5) * 4.75
    const radial = vy * (.16 + .38 * random())
    let dx = -.37 * vx - radial * cos(angle)
    let dz = vz + radial * sin(angle)
    const lift = vy * (.29 + .09 * rough + .49 * random() ** 2)
    if (hit) {
      const outward = max(0, .31 * vy - dx * hit.nx - dz * hit.nz - lift * hit.ny)
      dx += hit.nx * outward
      dz += hit.nz * outward
    }
    const plume = pool && random() < (.081 + .09 * rough) * p.load
    const mist = lift > 1.95 && random() < (plume ? .65 : .052) * (.7 + rough)
    events.push({ i, stage, x, y: y + .014, z, t, vx: dx, vz: dz, vy: lift, r: .0023 + .0035 * random(),
      plume, mist })
    const fan = random() < .24 + .32 * rough
    if (!fan) return
    const width = .15 + .42 * random(), bias = random() - .5
    if (crowns.length < maxFans)
      crowns.push({ stage, x, y, z, t, vx: dx, vz: dz, lift: .78 * lift, width, bias })
    const beads = 2 + Math.floor(4 * random() * (.5 + rough))
    for (let j = 0; j < beads; j++) {
      const side = 2 * (j + random()) / beads - 1
      const spread = side * width
      const speed = .76 + .43 * random()
      events.push({ i, stage, x, y: y + .014, z, t,
        vx: (dx - dz * spread) * speed, vz: (dz + dx * spread) * speed,
        vy: lift * (.76 + .31 * random() + .22 * bias * side),
        r: .0016 + .0027 * random() })
    }
  }

  const from = {}, to = {}
  function redirect(p, i, age, level, impact, random) {
    const dt = 1 / rate
    let s = p.live
    if (s) {
      from.x = s.x
      from.y = s.y
      from.z = s.z
      advect(s, dt)
      s.progress = min(1, s.progress + dt * 3)
    } else {
      // Unobstructed arcs stay analytic. Only sections inside a body's
      // swept X range need the more expensive shelf and flight samples.
      const stage = age < p.arcs[1].start ? 0 : age < p.arcs[2].start ? 1 : 2
      const a = p.arcs[stage], next = p.arcs[stage + 1]
      const x = next && age > a.hit
        ? a.hx + (next.x - a.hx) * (age - a.hit) / (next.start - a.hit)
        : a.x - a.vx * (age - a.start)
      let near = false
      for (const b of obstacles) {
        if (abs(x - b.x) <= p.radius + .065 + b.rx + abs(b.dx)) {
          near = true
          break
        }
      }
      if (!near) return false
      trajectory(from, p, age - dt)
      trajectory(to, p, age)
    }
    const hit = firstContact(from, s ?? to, obstacles, p.radius)
    if (!s && !hit) return false
    if (hit) {
      if (!s) {
        s = p.live = { ...from, vx: -from.vx, air: p.arcs[from.stage].air }
        p.end = Infinity
      }
      const dx = hit.x - hit.obstacle.x, dz = hit.z - hit.obstacle.z
      const side = Math.sign(dz - dx * s.vz / max(.1, -s.vx)) || p.side
      const speed = divert(s, hit, dt, side)
      if (speed > .25 && s.touch !== hit.obstacle.id) {
        const a = { stage: s.stage, vx: -s.vx, vz: s.vz }
        splash(p, a, i, i / rate - (1 - hit.u) * dt, hit.x, hit.y, hit.z, speed, random, hit)
      }
      s.touch = hit.obstacle.id
    } else {
      s.touch = null
    }
    const y = receiver(s, level)
    if (y !== undefined) {
      const vy = max(.15, -s.vy)
      const a = { stage: s.stage, vx: -s.vx, vz: s.vz }
      if (s.stage === 2) {
        impact(s.x, s.z, p.volume * vy, p.rough, s.air)
        p.end = age
        p.stage = 3
        s.y = y
      } else {
        s.air += (1 - s.air) * min(.8, vy ** 2 * (.019 + .04 * p.rough))
        s.vx = clamp(.66 * s.vx - .13 * vy, -1.67, -.45)
        s.vz *= .76
        s.vy = .14 * s.vx
      }
      splash(p, a, i, i / rate, s.x, y, s.z, vy, random)
    }
    s.age = age
    return true
  }

  const bead = {}, ignore = () => {}
  function advance(i, level, impact, bodies = [], steps = 1) {
    if (tick === i) return
    if (tick !== i - 1) {
      reset()
      if (bodies.length) obstacles = sweepBodies([], bodies)
      // Prime just the parcels still crossing the shelves. A camera
      // cut should not deliver a backlog of old impacts to the pool.
      for (let n = i - rows + 1; n < i; n++) {
        launch(n, seedAt(seed, n))
        const age = (i - n - 1) / rate
        for (const p of row(n)) {
          if (obstacles.length) {
            // A rock left on a shelf must already have a downstream wake
            // when we walk back into range or inspect the paused scene.
            for (let j = 1; j < i - n && p.stage < 3; j++) {
              if (!p.live && j / rate > p.end) break
              redirect(p, n + j, j / rate, level, ignore)
            }
          }
          if (!p.live) while (p.stage < 3 && p.arcs[p.stage].hit <= age) p.stage++
        }
      }
    }
    obstacles = bodies.length ? sweepBodies(obstacles, bodies, steps) : []
    tick = i
    const random = seedAt(seed, i)
    launch(i, random)
    for (const list of [events, strikes]) {
      let expired = 0
      while (expired < list.length && i - list[expired].i > 14) expired++
      if (expired) list.splice(0, expired)
    }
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
          impact(x, z, p.volume * vy, p.rough, a.air)
          p.end = contact
        }
        splash(p, a, i, (i - k) / rate + contact, x, y, z, vy, random)
        p.stage++
      }
    }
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
      events.push({ i, stage, x, y, z, t: i / rate, remaining, vx: -bead.vx - random() * .54,
        vy: bead.vy, vz: bead.vz + (random() - .5) * .96, r: .0014 + random() * .0042 })
    }
  }
  return {
    seed, row, events, crowns, strikes, advance, reset, disturb,
    get obstacles() { return obstacles },
    get tick() { return tick },
  }
}
