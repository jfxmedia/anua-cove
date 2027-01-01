import { beadLife, rate, rows, strands, trajectory } from './cascade.js'
import { flowFraction } from './rain-cycle.js'
import { sheetFroth } from './cascade-froth.js'

export const maxBeads = 64, maxLoose = 265
const { min, max } = Math
// Store the groove in the kind slot. Free water runs from 0 down to
// 1-strands and supported water from 1 up to strands.
const drop = strands + 1

export { showDrop } from './cascade.js'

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
        const start = a[i++], radius = a[i++], fraction = a[i++], froth = a[i++]
        detached?.(point, start, radius, fraction, froth)
      } else {
        point.run = kind > 0
        point.lane = point.run ? kind - 1 : -kind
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
      const froth = sheetFroth(p, point.stage, age)
      if (fraction) detached?.(point, t - age, p.radius, fraction, froth)
      point.lane = k
      if (fraction < 1)
        deposit(point, age, p.load, p.rough, p.volume * (1 - fraction), froth)
    }
  }
}

export function packCascade(t, flow, spray, buffer) {
  // Reserve the worst case per row plus the current film. Round up to
  // avoid reallocating as the channels grow. Transfer the same buffer back.
  const { channels } = flow.film
  // A pinching sample can supply both a sheet and a partial drop.
  const drips = spray ? flow.drips?.drops.length ?? 0 : 0
  let size = 13 * rows * strands + 11 * maxLoose + channels.length + 10 * maxBeads + 11 * flow.crowns.length + 9 * drips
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
    a[i++] = p.run ? 1 + p.lane : -p.lane
    a[i++] = p.progress
    a[i++] = age
    a[i++] = load
    a[i++] = rough
    a[i++] = volume
    a[i++] = froth
  }
  function detached(p, start, radius, fraction, froth) {
    if (loose >= maxLoose) return
    loose++
    motion(p)
    a[i++] = drop
    a[i++] = start
    a[i++] = radius
    a[i++] = fraction
    a[i++] = froth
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
    for (const e of flow.beads ?? flow.events) {
      if (beadLife(t, e, flow) === undefined) continue
      motion(e)
      a[i++] = e.t
      a[i++] = e.r
      a[i++] = e.remaining
      a[i++] = e.froth ?? 0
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
      a[i++] = flow.rimMask(c, t)
      a[i++] = c.froth ?? 0
      crowns++
    }
  }
  // Send only the render state. Wall contacts and retained water stay
  // with the solver even while an earlier mesh is being reconstructed.
  for (let j = 0; j < drips; j++) {
    const d = flow.drips.drops[j]
    motion(d)
    a[i++] = d.radius
    a[i++] = d.born
    a[i++] = +d.released
  }
  // IDs can reference entire scene objects, including collider functions.
  const obstacles = flow.obstacles.map(({ id, ...body }) => body)
  // A mesh worker has no page weather schedule. Send the same inlet
  // strength as the synchronous reconstruction at this solver tick.
  const inlet = flowFraction(flow.tick / rate)
  return { t, spray, tick: flow.tick, inlet, buffer, samples, channels: channels.length, events, crowns, drips, obstacles }
}

export function unpackCascade(packet, previous) {
  const flow = previous ?? { film: { channels: [] }, events: [], crowns: [], drips: { drops: [] } }
  const a = new Float64Array(packet.buffer)
  flow.tick = packet.tick
  flow.inlet = packet.inlet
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
    e.froth = a[i++]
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
    c.knots = a[i++]
    c.froth = a[i++]
  }
  const { drops } = flow.drips
  drops.length = packet.drips
  for (let j = 0; j < drops.length; j++) {
    const d = drops[j] ??= {}
    motion(d)
    d.radius = a[i++]
    d.born = a[i++]
    d.released = !!a[i++]
  }
  return flow
}
