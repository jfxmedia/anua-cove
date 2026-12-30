import { rate, rows, strands, trajectory } from './cascade.js'
import { sheetFroth } from './cascade-froth.js'

export const maxBeads = 64, maxLoose = 265
const { min, max } = Math
const drop = 2 // The other two sample kinds are airborne (0) and running (1).

// Resolve half the ballistic drops. Immutable launch data keeps the same
// choice for a drop's whole lifetime, including its point and mesh passes.
// Quantize time because detached beads recover it by subtracting their age.
export function showDrop(start, seed) {
  const key = Math.round(start * 60000) ^ Math.round(seed * 1e9)
  return Math.imul(key, 0x9e3779b1) < 0
}

export function beadLife(t, e) {
  // A splash deflected down by a moving obstacle is still point spray.
  // Only shed beads have a remaining flight to bound their mesh lifetime.
  if (e.vy >= 0 || e.r < .0025 || !(e.remaining > 0)) return
  const age = t - e.t, life = age / min(.23, e.remaining)
  if (age <= 0 || life >= 1) return
  return life
}

// Both paths see the same trajectory at the frame's fractional tick. A
// worker receives only these samples, never the arc history or live solver.
export function sampleCascade(t, flow, deposit, detached) {
  const point = {}
  if (flow.samples) {
    const a = flow.samples
    for (let i = 0; i < a.length;) {
      point.x = a[i++]
      point.y = a[i++]
      point.z = a[i++]
      point.vx = a[i++]
      point.vy = a[i++]
      point.vz = a[i++]
      const kind = a[i++]
      if (kind === drop) {
        const start = a[i++], radius = a[i++], fraction = a[i++]
        detached?.(point, start, radius, fraction)
      } else {
        point.run = kind === 1
        point.progress = a[i++]
        const age = a[i++], load = a[i++], rough = a[i++], volume = a[i++], froth = a[i++]
        deposit(point, age, load, rough, volume, froth)
      }
    }
    return
  }
  for (let j = 0; j < rows; j++) {
    const tick = flow.tick - j, age = max(0, t - tick / rate)
    const layer = flow.row(tick)
    for (let k = 0; k < layer.length; k++) {
      const p = layer[k]
      if (age > p.end + .01) continue
      trajectory(point, p, age)
      // The weak margins of the main curtain also pinch progressively.
      // Keep launch identity fixed while the neck drains into the drop.
      let fraction = 0
      if (!point.run && p.load < .42) {
        const fall = max(0, -point.vy)
        const stretch = fall / max(.1, Math.abs(point.vx) + fall)
        const strain = min(1, max(0, point.progress * 1.35))
        const limit = .046 + (.115 + .1 * p.rough + .126 * stretch) * strain ** 2
        const u = min(1, max(0, .5 + (limit - p.load) / .085))
        fraction = u * u * (3 - 2 * u) * min(1, 6 * strain)
      }
      if (fraction) detached?.(point, t - age, p.radius, fraction)
      if (fraction < 1)
        deposit(point, age, p.load, p.rough, p.volume * (1 - fraction), sheetFroth(p, point.stage, age))
    }
  }
}

export function packCascade(t, flow, spray, buffer) {
  // Reserve the worst case per row plus the current film. Round up to
  // avoid reallocating as the channels grow. Transfer the same buffer back.
  const { channels } = flow.film
  // A pinching sample can supply both a sheet and a partial drop.
  let size = 13 * rows * strands + 10 * maxLoose + channels.length + 9 * (maxBeads + flow.crowns.length)
  for (const c of channels) size += 14 * c.points.length
  const bytes = size * Float64Array.BYTES_PER_ELEMENT
  if (!buffer || buffer.byteLength < bytes) buffer = new ArrayBuffer(Math.ceil(bytes / 65536) * 65536)
  const a = new Float64Array(buffer)
  let i = 0, loose = 0, events = 0, crowns = 0
  function motion(p) {
    a[i++] = p.x
    a[i++] = p.y
    a[i++] = p.z
    a[i++] = p.vx
    a[i++] = p.vy
    a[i++] = p.vz
  }
  function deposit(p, age, load, rough, volume, froth) {
    motion(p)
    a[i++] = +p.run
    a[i++] = p.progress
    a[i++] = age
    a[i++] = load
    a[i++] = rough
    a[i++] = volume
    a[i++] = froth
  }
  function detached(p, start, radius, fraction) {
    if (loose >= maxLoose) return
    loose++
    motion(p)
    a[i++] = drop
    a[i++] = start
    a[i++] = radius
    a[i++] = fraction
  }
  sampleCascade(t, flow, deposit, spray ? detached : null)
  const samples = i
  for (const { points } of channels) {
    a[i++] = points.length
    for (const p of points) {
      motion(p)
      a[i++] = p.born
      a[i++] = p.airborne
      a[i++] = p.stage
      a[i++] = +p.wall
      a[i++] = +p.run
      a[i++] = p.volume
      a[i++] = p.rough
      a[i++] = p.froth
    }
  }
  if (spray) {
    for (const e of flow.events) {
      if (beadLife(t, e) === undefined) continue
      motion(e)
      a[i++] = e.t
      a[i++] = e.r
      a[i++] = e.remaining
      if (++events === maxBeads) break
    }
    for (const c of flow.crowns) {
      if (max(0, t - c.t) * 4.905 / c.lift >= 1) continue
      a[i++] = c.x
      a[i++] = c.y
      a[i++] = c.z
      a[i++] = c.vx
      a[i++] = c.vz
      a[i++] = c.t
      a[i++] = c.lift
      a[i++] = c.width
      a[i++] = c.bias
      crowns++
    }
  }
  // IDs can reference entire scene objects, including collider functions.
  const obstacles = flow.obstacles.map(({ id, ...body }) => body)
  return { t, spray, tick: flow.tick, buffer, samples, channels: channels.length, events, crowns, obstacles }
}

export function unpackCascade(packet, previous) {
  const flow = previous ?? { film: { channels: [] }, events: [], crowns: [] }
  const a = new Float64Array(packet.buffer)
  flow.tick = packet.tick
  flow.obstacles = packet.obstacles
  flow.samples = a.subarray(0, packet.samples)
  let i = packet.samples
  function motion(p) {
    p.x = a[i++]
    p.y = a[i++]
    p.z = a[i++]
    p.vx = a[i++]
    p.vy = a[i++]
    p.vz = a[i++]
  }
  const { channels } = flow.film
  channels.length = packet.channels
  for (let j = 0; j < channels.length; j++) {
    const { points } = channels[j] ??= { points: [] }
    points.length = a[i++]
    for (let k = 0; k < points.length; k++) {
      const p = points[k] ??= {}
      motion(p)
      p.born = a[i++]
      p.airborne = a[i++]
      p.stage = a[i++]
      p.wall = !!a[i++]
      p.run = !!a[i++]
      p.volume = a[i++]
      p.rough = a[i++]
      p.froth = a[i++]
    }
  }
  flow.events.length = packet.events
  for (let j = 0; j < packet.events; j++) {
    const e = flow.events[j] ??= {}
    motion(e)
    e.t = a[i++]
    e.r = a[i++]
    e.remaining = a[i++]
  }
  flow.crowns.length = packet.crowns
  for (let j = 0; j < packet.crowns; j++) {
    const c = flow.crowns[j] ??= {}
    c.x = a[i++]
    c.y = a[i++]
    c.z = a[i++]
    c.vx = a[i++]
    c.vz = a[i++]
    c.t = a[i++]
    c.lift = a[i++]
    c.width = a[i++]
    c.bias = a[i++]
  }
  return flow
}
