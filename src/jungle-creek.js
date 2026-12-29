// Looking inland (+Z), the summit is to the left (+X). Follow distance
// along the bends, not the straight line from the beach to the source.
export const falls = { x: 15.5, z: 22, y: .5, drop: 1.83, speed: 1.35, width: 1.64 }
export const pool = { x: 11.4, z: falls.z, rx: 4.35, rz: 3.15 }
export const fallsView = [7.3, pool.z, -Math.PI / 2, -.12]
export const discharge = .24
export const flight = Math.sqrt(2 * falls.drop / 9.81)
export const landing = falls.x - falls.speed * flight
const { sin, cos, min, max, abs, hypot, floor } = Math
// Fractional edges along the crest and relative speed through each notch.
// Contiguous at the lip, with faster central tongues and two side trickles.
export const edges = [-0.5, -0.39, -0.048, 0.32, 0.5]
export const speeds = [0.79, 1.08, 0.98, 0.85]

export function jet(lane, side, age) {
  const start = edges[lane], end = edges[lane + 1]
  const centre = falls.width * (start + end) / 2
  const half = falls.width * (end - start) / 2
  const across = centre + half * side
  const speed = falls.speed * (speeds[lane] + 0.048 * sin(22 * across) - 0.035 * side ** 2)
  // Acceleration thins the sheet. Some contraction goes into width, the
  // rest into thickness, leaving clear slots between the bottom strands.
  const taper = (speed / hypot(speed, 9.81 * age)) ** 0.22
  return {
    x: falls.x - speed * age,
    y: falls.y + falls.drop * (1 - (age / flight) ** 2),
    z: falls.z + centre + half * side * taper,
    speed, across,
  }
}

const mix = (a, b, u) => a + (b - a) * u
function ramp(a, b, v) {
  const u = min(1, max(0, (v - a) / (b - a)))
  return u * u * (3 - 2 * u)
}

// Centre, rest elevation, half width, thalweg depth. The full route
// includes the pool crossing and the last 1.6 m under the source slab.
const stations = [
  [6.9, 14.47, .234, 1.29, .22],
  [6.72, 16.55, .265, 1.2, .22],
  [7.5, 18.34, .306, 1.11, .23],
  [8.93, 19.53, .47, 1.16, .25],
  [9.98, 21.17, falls.y, 1.28, .39],
  [pool.x, pool.z, falls.y, 1.42, .66],
]
export const creekPath = []
const cells = new Map()
const key = (x, z) => floor(x / 3) + 64 * floor(z / 3)
for (let j = 1; j < stations.length; j++) {
  const a = stations[j - 1], b = stations[j]
  const before = stations[max(0, j - 2)], after = stations[min(stations.length - 1, j + 1)]
  const n = Math.ceil(hypot(b[0] - a[0], b[1] - a[1]) / .3)
  for (let i = j === 1 ? 0 : 1; i <= n; i++) {
    const u = i / n
    function curve(k) {
      return mix(a[k], b[k], u * u * (3 - 2 * u)) +
        .5 * u * (1 - u) * ((b[k] - before[k]) * (1 - u) - (after[k] - a[k]) * u)
    }
    const prev = creekPath.at(-1)
    const point = { x: curve(0), z: curve(1), level: min(falls.y, curve(2)), width: curve(3), depth: curve(4), s: 0 }
    creekPath.push(point)
    if (!prev) continue
    const dx = point.x - prev.x, dz = point.z - prev.z
    const length = hypot(dx, dz)
    point.s = prev.s + length
    const edge = { a: prev, b: point, dx, dz, inv: 1 / (length * length) }
    for (let row = floor((point.z - 6) / 3); row <= floor((point.z + 6) / 3); row++)
      for (let col = floor((point.x - 6) / 3); col <= floor((point.x + 6) / 3); col++) {
        const bucket = col + row * 64
        if (!cells.has(bucket)) cells.set(bucket, [])
        cells.get(bucket).push(edge)
      }
  }
}

// Positive bank distances are dry. Width, depth and current vary together.
// The same cross-section drives ground, contact, planting and the GPU atlas.
export function creekAt(x, z) {
  if (z < 14 || z > 30 || x < 1 || x > 22) return null
  const dx = x - pool.x, dz = z - pool.z
  const radius = hypot(dx / pool.rx, dz / pool.rz)
  const scallop = .18 * sin(1.42 * x + .58 * z) + .12 * cos(2.13 * z - .5 * x)
  let bank = (radius - 1) * pool.rz + scallop
  let level = falls.y
  let depth = 2.14 * ramp(0, pool.rz - .35, -bank) + .29 * ramp(0, 1.1, -bank)
  // A deeper pocket below the jets, with a steep back wall at the lip.
  const scour = ramp(falls.x - 3.6, falls.x - 1, x) * ramp(2.6, .55, abs(dz))
  bank = mix(bank, x - falls.x + .34, scour)
  depth = mix(depth, 1.56, scour)
  let vx = -.042 - .32 * scour
  let vz = -.026 * sin(dx)
  const candidates = cells.get(key(x, z))
  if (candidates) {
    let best = 36, edge, along
    for (const e of candidates) {
      const u = min(1, max(0, ((x - e.a.x) * e.dx + (z - e.a.z) * e.dz) * e.inv))
      const d = (x - e.a.x - e.dx * u) ** 2 + (z - e.a.z - e.dz * u) ** 2
      if (d < best) {
        best = d
        edge = e
        along = u
      }
    }
    if (edge) {
      const { a, b, dx, dz } = edge
      const s = mix(a.s, b.s, along)
      const width = mix(a.width, b.width, along) + .093 * sin(1.8 * s) + .047 * sin(2.45 * x - 2.3 * z)
      const r = Math.sqrt(best)
      const margin = r - width
      if (margin < bank + .6) {
        const side = (x - a.x) * dz > (z - a.z) * dx ? 1 : -1
        const u = side * r / width
        const channel = mix(a.depth, b.depth, along)
        const cut = channel * (1 - min(1, abs(u + .21 * sin(.53 * s) * (1 - u * u)) ** 1.9))
        const speed = min(1.24, discharge / (1.31 * channel * width)) * (1 - .55 * min(1, u * u))
        const w = ramp(-.6, .6, bank - margin)
        level = mix(level, mix(a.level, b.level, along), w)
        depth = mix(depth, cut, w)
        vx = mix(vx, -speed * dx / (b.s - a.s), w)
        vz = mix(vz, -speed * dz / (b.s - a.s), w)
        bank = min(bank, margin) - .15 * max(0, 1 - abs(margin - bank) / .6) ** 2
      }
    }
  }
  // At the brink there are two levels in the same vertical section.
  // Never slope the upper free surface down through the falling sheet.
  const run = x - falls.x
  if (run >= 0) {
    const span = abs(dz - .13 * sin(run * 2.2))
    // The upstream sheet overlaps the lip by a few centimetres. A shallow
    // notch across its full width keeps gravel below both outer trickles.
    const notch = .14 * ramp(.3, .04, run)
    bank = hypot(max(0, run - 1.12), span) - falls.width * .5 - notch + .34 * ramp(.12, 1.65, run)
    level = falls.y + falls.drop + .058 * min(1.6, run)
    depth = (.125 + .095 * ramp(0, 1.1, run)) * ramp(0, .38, -bank)
    vx = -falls.speed + .61 * ramp(0, 1.25, run)
    vz = -.16 * cos(run * 2.2)
  }
  if (bank >= 3.9) return null
  return { bank, level, depth, vx, vz }
}

export function creekBed(x, z, h) {
  const c = creekAt(x, z)
  if (!c) return h
  const { level, bank, depth } = c
  const gravel = .014 * sin(3.62 * x + z) + .012 * cos(4.19 * z - 1.7 * x) + .007 * sin(7.4 * z + 5.7 * x)
  const rim = max(0, bank)
  const y = level - depth + gravel + rim * (.34 + .058 * sin(x + z * .4))
  const run = x - falls.x
  const bed = mix(h, y, ramp(14, 16.25, z) * ramp(3.9, .42, bank))
  if (run >= 0 || run <= -2.6 || abs(z - falls.z) >= 5.5) return bed
  // Broaden the cliff into the shoulders. At the lip the rock stays
  // under the departing sheet, with room for the impact hollow below.
  const side = abs(z - falls.z)
  const face = ramp(-.65 - 1.95 * ramp(1, 4, side), 0, run)
  const rimHeight = creekBed(falls.x, z, h)
  return mix(bed, rimHeight, face * ramp(5.5, 4.65, side))
}
