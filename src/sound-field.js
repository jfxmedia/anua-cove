import { pageIndex } from './shore-pages.js'
// World-space probes consume the same CPU maps on either shore solver.
// No camera rays, textures or per-droplet messages from the GPU.
import { clamp, shore, smooth } from './coast.js'
import { section } from './spring-layout.js'

const { abs, cos, sin, hypot, max, sqrt } = Math

const barrierIndices = new WeakMap()

export function barriers(colliders) {
  const list = colliders
    .filter((b) => b.kind !== 'tree' && b.kind !== 'palm' && b.top > 0.18 && b.rx > 0.45)
    .map((b) => ({ ...b, c: cos(b.a), s: sin(b.a), radius: 1.1 * max(b.rx, b.rz) + 1e-6 }))
  // This is a snapshot of static sound obstacles, mostly distant cliffs.
  // An ellipse can attenuate sound only within 1.1 scaled radii of its
  // centre. Include a small numerical margin and binary-search along X.
  const sorted = list.slice().sort((a, b) => a.x - b.x)
  barrierIndices.set(list, { sorted, reach: sorted.reduce((r, o) => max(r, o.radius), 0) })
  return list
}

// A large obstacle screens a fraction of the high frequencies. Test its
// height at the closest point on the segment in the collider's local frame.
export function bearing(p, x, z, h, obstacles = []) {
  const dx = x - p.x,
    dz = z - p.z,
    d = hypot(dx, dz),
    right = cos(p.yaw) * dx - sin(p.yaw) * dz,
    ahead = -sin(p.yaw) * dx - cos(p.yaw) * dz
  let block = 0
  const index = barrierIndices.get(obstacles)
  const left = Math.min(x, p.x), rightEdge = Math.max(x, p.x)
  const south = Math.min(z, p.z), north = Math.max(z, p.z)
  const candidates = index?.sorted ?? obstacles
  let first = 0, last = candidates.length
  if (index) {
    // Binary-search the earliest possible centre, then consider only
    // the segments whose conservative world bounds actually overlap.
    let hi = last
    while (first < hi) {
      const mid = (first + hi) >>> 1
      if (candidates[mid].x < left - index.reach) first = mid + 1
      else hi = mid
    }
  }
  for (let i = first; i < last; i++) {
    const b = candidates[i]
    if (index) {
      if (b.x > rightEdge + index.reach) break
      const r = b.radius
      if (b.x < left - r || b.x > rightEdge + r || b.z < south - r || b.z > north + r) continue
    }
    const ox = p.x - b.x,
      oz = p.z - b.z
    if (b.top < Math.min(h, p.y) || max(abs(ox), abs(oz)) > d + b.rx + b.rz) continue
    const ax = (ox * b.c - oz * b.s) / b.rx,
      az = (ox * b.s + oz * b.c) / b.rz,
      ux = (dx * b.c - dz * b.s) / b.rx,
      uz = (dx * b.s + dz * b.c) / b.rz,
      u = clamp(-(ax * ux + az * uz) / (0.0001 + ux * ux + uz * uz)),
      edge = hypot(ax + u * ux, az + u * uz),
      height = b.top - p.y - (h - p.y) * u
    block = max(block, smooth(1.1, 0.73, edge) * smooth(-0.16, 0.34, height))
  }
  return { d, pan: right / max(1.65, d), facing: 0.5 + (0.5 * ahead) / (d + 0.5), block }
}

export function gate(threshold, period) {
  let armed = false,
    last = -Infinity
  return (power, time) => {
    if (power < threshold * 0.68) armed = true
    if (!armed || power < threshold || time - last < period) return false
    armed = false
    last = time
    return true
  }
}

export function shoreSensors(swash) {
  const bands = [-12, -8, -4, 0, 4, 8, 12].map((x) => ({
    x,
    z: shore(x),
    cells: [],
    crest: gate(0.45, 2.05),
    slap: gate(0.068, 1.06),
  }))
  // Decimate once. Group exterior cells by their position along the real
  // waterline and resolve incoming and returning flow along its local normal.
  const exterior = new Map()
  for (const cell of swash.cells) {
    if (cell.i >= swash.pageSize) {
      if (!pageIndex(cell.x, cell.z) || cell.y < -0.48 || cell.y > 0.14 || cell.i % 2) continue
      const key = Math.floor(cell.x / 5) + 64 * Math.floor(cell.z / 5)
      if (!exterior.has(key))
        exterior.set(key, {
          x: 0,
          z: 0,
          fx: 0,
          fz: 0,
          cells: [],
          crest: gate(0.45, 2.05),
          slap: gate(0.068, 1.06),
        })
      const band = exterior.get(key)
      band.x += cell.x
      band.z += cell.z
      band.fx += cell.fx
      band.fz += cell.fz
      band.cells.push(cell.i, cell.x, cell.z, cell.y)
      continue
    }
    const b = bands[Math.floor((cell.x + 14) / 4)]
    if (b && cell.i % 5 === 1 && cell.z > b.z - 4.2 && cell.z < b.z + 2)
      b.cells.push(cell.i, cell.x, cell.z, cell.y)
  }
  // Pack only what the audio tick needs, without walking scattered render objects.
  for (const b of bands) b.cells = new Float32Array(b.cells)
  const streams = [14, 8, 4.3, 1.1].map((z) => [section(z), z]).map(([x, z]) => ({
    x,
    z,
    i: swash.spring.index(x, z),
  }))
  const outer = []
  for (const b of exterior.values()) {
    const count = b.cells.length / 4
    if (count < 6) continue
    b.x /= count
    b.z /= count
    const length = Math.max(0.001, hypot(b.fx, b.fz))
    b.fx /= length
    b.fz /= length
    b.cells = new Float32Array(b.cells)
    outer.push(b)
  }
  return { bands, streams, outer }
}

export function sampleBand(band, swash) {
  const { current, previousHeight, data, surge } = swash
  let front = 0,
    retreat = 0,
    contact = 0,
    breaker = 0,
    rx = 0,
    rz = 0,
    bx = 0,
    bz = 0
  const a = band.cells
  const fx = band.fx ?? 0, fz = band.fz ?? 1
  for (let j = 0; j < a.length; j += 4) {
    const i = a[j],
      x = a[j + 1],
      z = a[j + 2]
    if (previousHeight[i] - a[j + 3] < 0.004) continue
    const k = 4 * i,
      v = ((current[k] - 128) * fx + (current[k + 1] - 128) * fz) / 80,
      foam = data[k + 1] / 255,
      b = (current[k + 2] / 255) ** 2,
      hit = (current[k + 3] / 255) * surge[i]
    front += max(v, 0) * (0.28 + 0.72 * foam)
    retreat += max(-v, 0) * (0.25 + 0.75 * foam)
    contact += hit
    breaker += b
    rx += x * hit
    rz += z * hit
    bx += x * b
    bz += z * b
  }
  const n = max(1, a.length / 4)
  // Centre each event on the active part of its section, including the
  // exact side of a ledge that the incoming flow encountered.
  band.hitX = contact ? rx / contact : band.x
  band.hitZ = contact ? rz / contact : band.z
  band.waveX = breaker ? bx / breaker : band.x
  band.waveZ = breaker ? bz / breaker : band.z
  band.attack = sqrt(contact / n)
  band.wash = sqrt(retreat / n)
  band.power = 1.53 * sqrt(breaker / n) + 0.69 * sqrt(front / n)
  return band
}

export function streamPower({ model, shear }, { i, z }) {
  if (i < 0 || model.depth[i] < 0.006) return 0
  const flux = hypot(model.u[i], model.v[i])
  // The mouth goes quiet when a roller pushes back into the channel.
  const out = z > 2 ? 1 : 1 - 0.78 * smooth(-0.18, 0.14, model.v[i])
  return out * ((z > 12 ? 0.11 : 0.04) + 0.21 * clamp(1.6 * flux + shear[i]))
}
