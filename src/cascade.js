import { falls, flight, discharge, creekAt } from './jungle-creek.js'
import { rng, land } from './coast.js'

// Relative speeds across the four notches, from the thinner side leaks
// to the faster centre. A pressure pulse can move between these samples.
const edges = [-.5, -.39, -.048, .32, .5]
const speeds = [.79, 1.08, .98, .85]
export const rate = 60, columns = 9, lanes = edges.length - 1
export const rows = Math.ceil(flight * rate) + 3
const gravity = 9.81
const { min, max, abs, cos, sin, hypot } = Math

// Neighbours share a crest sample. They remain connected while the core
// stretches, then diverge as the faster water overtakes a thinner edge.
// Odd columns carry the flux of the two adjacent half cells.
function surveyLip() {
  const nozzle = []
  for (let lane = 0; lane < lanes; lane++) {
    const centre = falls.width * (edges[lane] + edges[lane + 1]) / 2
    const width = falls.width * (edges[lane + 1] - edges[lane])
    for (let i = 0; i < columns; i++) {
      const side = 2 * i / (columns - 1) - 1
      const across = centre + .5 * width * side
      const z = falls.z + across
      const lip = creekAt(falls.x, z)
      const depth = max(0, lip.level - land(falls.x, z))
      const speed = -lip.vx * (speeds[lane] - .035 * side ** 2)
      const area = i % 2 ? depth * 2 * width / (columns - 1) : 0
      nozzle.push({ lane, centre, side, across, speed, area })
    }
  }
  return nozzle
}

// A moving water parcel, evaluated at the collision clock or between
// simulation ticks for drawing. Contraction follows the increase in speed.
export function trajectory(out, p, age) {
  const speed = hypot(p.vx, p.vy - gravity * age)
  const taper = (p.vx / speed) ** .22
  out.x = falls.x - p.vx * age
  out.y = falls.y + falls.drop + age * (p.vy - .5 * gravity * age)
  out.z = falls.z + p.centre + (p.across - p.centre) * taper + p.vz * age
  return out
}

export function cascadeFlow(seed = 413993) {
  const nozzle = surveyLip()
  const history = Array.from({ length: rows }, () => nozzle.map(p => ({ ...p })))
  const eddy = new Float32Array(lanes), turn = new Float32Array(lanes)
  const events = [], crowns = [], inflow = []
  const hit = {}
  let tick, pressure = 0
  const row = i => history[((i % rows) + rows) % rows]

  function reset() {
    tick = undefined
    pressure = 0
    events.length = crowns.length = inflow.length = 0
    eddy.fill(0)
    turn.fill(0)
  }

  // Contacts above the lip travel with the shallow feeder before they
  // perturb a notch. A splash in the pool cannot run back up the cliff.
  function disturb(x, z, power) {
    if (tick === undefined || x < falls.x || x > falls.x + 1.6) return
    const source = creekAt(x, z)
    if (!source || source.bank >= 0) return
    const delay = (x - falls.x) / -source.vx
    inflow.push({ arrival: tick + 1 + Math.round(rate * delay), z: z - falls.z, power: min(1, power) })
  }

  function launch(i, random) {
    const layer = row(i)
    pressure = .94 * pressure + .26 * (random() - .5)
    for (let j = 0; j < lanes; j++) {
      eddy[j] = .89 * eddy[j] + .54 * (random() - .5)
      turn[j] = .92 * turn[j] + .42 * (random() - .5)
    }
    for (let k = inflow.length - 1; k >= 0; k--) {
      const d = inflow[k]
      if (d.arrival > i) continue
      for (let j = 0; j < lanes; j++) {
        const offset = nozzle[j * columns].centre - d.z
        const push = Math.exp(-18 * offset * offset) * d.power
        eddy[j] = min(1.4, eddy[j] + .86 * push)
        turn[j] = min(1, max(-1, turn[j] + 3 * offset * push))
      }
      inflow.splice(k, 1)
    }
    let total = 0
    for (const p of layer) {
      const swirl = eddy[p.lane], cross = turn[p.lane]
      const shear = p.side * cross, grain = random() - .5
      // The spring maintains a forward jet even along the shallow rim.
      // Its thinner margins reduce volume, with the same available head.
      const surge = 1 + .083 * pressure + .095 * swirl + .052 * shear + .018 * grain
      p.vx = p.speed * max(.91, surge)
      p.vy = .089 * swirl - .06 * shear + .055 * grain
      p.vz = .085 * cross + .032 * p.side * swirl + .021 * grain
      p.load = max(.16, 1 + .62 * swirl - .42 * shear + .19 * grain - .29 * p.side ** 4)
      p.volume = p.area * p.load * p.vx
      p.rough = min(1, abs(swirl) + .55 * abs(shear) + .31 * abs(grain))
      p.wet = false
      total += p.volume
    }
    // Redistribute a finite spring discharge across the lip.
    for (const p of layer) p.volume *= discharge / (rate * total)
  }

  function land(p, age, i, level, impact, random) {
    trajectory(hit, p, age)
    const y = level(hit.x, hit.z, falls.y)
    if (hit.y > y) return
    p.wet = true
    const vy = Math.sqrt(p.vy ** 2 + 2 * gravity * (falls.y + falls.drop - y))
    const contact = (vy + p.vy) / gravity
    const t = i / rate - (age - contact)
    const { x, z } = trajectory(hit, p, contact)
    // Pressure and air travel with the same knot of water. Only a
    // fraction of its kinetic energy ejects droplets above the surface.
    const amount = p.volume * vy
    impact(x, z, amount, p.rough)
    // A rougher stream traps more air between folds. Sample a burst
    // against the incident kinetic energy, then split the ejected film
    // into a leading drop and a fan of slower, finer beads at its rim.
    const energy = .5 * amount * vy * (1 + 1.7 * p.rough)
    if (random() >= 51 * energy) return
    const angle = (random() - .5) * 4.65
    const radial = .48 + 1.43 * random()
    const vx = -.32 * p.vx - radial * cos(angle)
    const vz = p.vz + radial * sin(angle)
    const lift = vy * (.16 + .085 * p.rough + .36 * random() ** 2)
    const plume = random() < (.049 + .09 * p.rough) * p.load
    const mist = plume && lift > 1.75 && random() < .48 + .34 * p.rough
    events.push({ i, x, y: y + .014, z, t, vx, vz, vy: lift, r: .0023 + .0035 * random(),
      plume, mist })
    if (random() >= .17 + .28 * p.rough) return
    const width = .19 + .39 * random(), bias = random() - .5
    if (crowns.length < 32) {
      crowns.push({ x, y, z, t, vx, vz, lift: min(2.14, .49 + lift * .69), width, bias })
    }
    // Keep the fan and its spray on the same axis. Air and mist belong
    // to the initial strike only, never to each fragment of the fan.
    const beads = 2 + Math.floor(4 * random() * (.5 + p.rough))
    for (let j = 0; j < beads; j++) {
      const side = 2 * (j + random()) / beads - 1
      const spread = side * width
      const speed = .76 + .43 * random()
      events.push({ i, x, y: y + .014, z, t,
        vx: (vx - vz * spread) * speed, vz: (vz + vx * spread) * speed,
        vy: lift * (.76 + .31 * random() + .22 * bias * side),
        r: .0016 + .0027 * random() })
    }
  }

  function advance(i, level, impact) {
    if (tick === i) return
    if (tick !== i - 1) {
      reset()
      // Prime only the in-flight rows. A camera cut never replays the
      // entire absent interval, nor does it leave a growing curtain.
      for (let n = i - rows + 1; n < i; n++) {
        launch(n, rng(seed ^ Math.imul(n, 0x9e3779b1)))
        const age = (i - n - 1) / rate
        if (age > flight - .05)
          for (const p of row(n)) p.wet = trajectory(hit, p, age).y <= falls.y
      }
    }
    tick = i
    const random = rng(seed ^ Math.imul(i, 0x9e3779b1))
    launch(i, random)
    while (events.length && i - events[0].i > 12) events.shift()
    for (let j = crowns.length - 1; j >= 0; j--) {
      const c = crowns[j]
      if (i / rate - c.t > 2 * c.lift / gravity) crowns.splice(j, 1)
    }
    // Only parcels near the pool can cross the moving free surface.
    for (let k = rows - 6; k < rows; k++) {
      for (const p of row(i - k)) {
        if (p.volume && !p.wet) land(p, k / rate, i, level, impact, random)
      }
    }
    // A bead pinched off a thinning edge inherits the parent's velocity.
    for (let j = 0; j < lanes; j++) {
      const k = 10 + Math.floor(random() * 21)
      const side = random() < .5 ? -1 : 1
      const p = row(i - k)[j * columns + (side > 0 ? columns - 1 : 0)]
      if (random() > .06 + .25 * p.rough) continue
      const age = k / rate
      const { x, y, z } = trajectory(hit, p, age)
      events.push({ i, x, y, z, t: i / rate, vx: -p.vx - random() * .42,
        vy: p.vy - gravity * age, vz: p.vz + side * random() * .39, r: .0014 + random() * .0036 })
    }
  }
  return { row, events, crowns, advance, reset, disturb, get tick() { return tick } }
}
