import { gradeChannel } from './upper-grade.js'

// A survey following the low shoulder south of the summit path. Metres
// upstream from the shelf, normal to the left (-tz,tx). Keep this module
// independent of the terrain it cuts and of the stones seated in the cut.
export const upperDischarge = .12
const { abs, min, max, hypot, sin, floor } = Math
const mix = (a, b, u) => a + (b - a) * u
function ramp(a, b, x) {
  const u = min(1, max(0, (x - a) / (b - a)))
  return u * u * (3 - 2 * u)
}

// X, Z, water level, half width, and optional position of the main
// drop on the reach below this bend. Elevations are the free surface
// at reference discharge, in metres. The course runs upstream.
const controls = [
  // The spring-fed shelf. Shallow shelves alternate with two hooked
  // scour pockets before the first boulder cluster and lodged timber.
  [16.6,22.086,2.3938,.51], [18.1,21.82,2.46,.56], [20.8,23.75,2.49,.89],
  [20.3,28,2.523,.59], [24.8,33.9,2.566,.54], [28.6,32.8,2.59,1.05],
  [32,36.5,2.713,.55,.58], [36,35.1,2.77,.55], [40,38.7,2.803,1.21],
  // Three limestone sills above the former inlet. The toe of the
  // second drops into a sunny bowl, then a narrow dogleg picks up speed.
  [43.9,36.2,3.247,.56,.54], [48,36.6,3.38,.61,.28], [52,39.8,3.923,.54,.62],
  [56,37.7,3.963,1.51], [59.6,38.2,4.327,.52,.74], [62.4,41.4,5.26,.58,.44],
  [66.6,42.1,5.41,.91,.29], [72.5,37.3,5.843,.5,.37],
  // Low alluvial bench. A gravel tongue breaks the glide in two.
  [79.4,38.1,5.898,.63], [81.7,34,5.923,.98], [86.2,33.1,5.994,.51,.28],
  [89.3,38.7,6.034,.54], [93.6,39.5,6.055,1.55], [98.8,35.8,6.15,.56,.76],
  // Wood jam, chutes and a long open reach below an offset step.
  [103,37.55,6.28,.54,.43], [105,41.5,6.68,.78,.61], [110.3,42.8,7.32,.51,.35],
  [115,39.3,7.57,.53,.71], [119.8,40.25,7.61,1.48], [122.9,44.4,8.11,.55,.46],
  [127.3,44.6,8.21,.99], [135.8,37.7,8.89,.57,.29], [138,39.8,8.974,.51],
  [141,43.1,9.14,.83,.22], [146.4,41.4,9.93,.52,.57], [149.6,37.6,10.01,1.1],
  // Confined ravine. Two short plunge basins interrupt the rock train.
  [153.9,37.1,10.53,.57,.53], [158,39,11.333,.5,.38], [161,45,11.58,1.02,.24],
  [166,45.5,12.48,.56,.63], [172.7,40.1,13.69,.51,.32], [176.3,41.45,13.81,1.12,.31],
  [180.4,45.85,15.16,.53,.57], [184.7,46.7,16.12,.61,.4], [187.6,43,16.55,.51,.51],
  // Quiet upper valley. The limestone narrows upstream of a deep
  // horseshoe pool, then breaks into a final stair below the spring.
  [191.3,42.2,16.85,.79,.33], [198.3,47.6,16.97,.63,.61], [201,45.6,16.993,1.52],
  [204.4,40.4,17.066,.58], [208.3,39.6,17.14,.51], [212.1,44.3,17.173,1.15],
  [216,43.6,17.48,.54,.7], [219,41.2,18.37,.55,.31], [223,42.25,19.36,.92,.41],
  [226.2,46.7,20.38,.53,.62], [231.5,45.6,20.53,.91,.22], [235.5,49.25,21.47,.5,.53],
  [237.1,54.7,21.85,.55,.29], [239.5,55.85,22.05,.85,.36], [245,54,22.18,.5],
]

// Round the corners within the survey polygon. Consecutive steps do
// not line up with bends: split the fall into irregular ledges, leaving
// a residual gradient over the glide between them.
export const course = []
for (let j = 1; j < controls.length; j++) {
  const a = controls[j - 1], b = controls[j]
  const lo = controls[j - 2] ?? a, hi = controls[j + 1] ?? b
  const n = Math.ceil(hypot(b[0] - a[0], b[1] - a[1]) / .18)
  const ledge = b[4] ?? .5
  const fall = b[2] - a[2]
  const stepShare = .54 * ramp(.04, .31, fall) * (1 - .6 * ramp(.65, 1.25, fall))
  const span = .085 + .125 * ramp(.19, 1.1, fall)
  for (let i = j === 1 ? 0 : 1; i <= n; i++) {
    const u = i / n
    function curve(k) {
      const start = j === 1 ? a[k] : (lo[k] + 4 * a[k] + b[k]) / 6
      const end = j === controls.length - 1 ? b[k] : (a[k] + 4 * b[k] + hi[k]) / 6
      const m = j === 1 ? b[k] - a[k] : (b[k] - lo[k]) / 2
      const v = j === controls.length - 1 ? b[k] - a[k] : (hi[k] - a[k]) / 2
      return mix(start, end, ramp(0, 1, u)) + u * (1 - u) * (m * (1 - u) - v * u)
    }
    const x = curve(0), z = curve(1), prev = course.at(-1)
    const s = prev ? prev.s + hypot(x - prev.x, z - prev.z) : 0
    const step = mix(u, ramp(ledge - span, ledge + span, u), stepShare)
    const level = mix(a[2], b[2], j === 1 ? u : step)
    const width = mix(a[3], b[3], ramp(0, 1, u))
    course.push({ x, z, s, level, width })
  }
}

const cells = new Map()
const cell = x => floor(x / 3)
for (let i = 0; i < course.length; i++) {
  const p = course[i], a = course[i - 1] ?? p, b = course[i + 1] ?? p
  const length = hypot(b.x - a.x, b.z - a.z)
  p.tx = (b.x - a.x) / length
  p.tz = (b.z - a.z) / length
  p.slope = (b.level - a.level) / (b.s - a.s)
  if (!i) continue
  // Index each short segment once per nearby cell. Hot terrain and
  // planting queries away from the valley never traverse the survey.
  const dx = p.x - a.x, dz = p.z - a.z
  const edge = { a, b:p, dx, dz, inv:1 / (dx * dx + dz * dz) }
  for (let row = cell(p.z - 6.5); row <= cell(p.z + 6.5); row++)
    for (let col = cell(p.x - 6.5); col <= cell(p.x + 6.5); col++) {
      const key = col + 128 * row
      if (!cells.has(key)) cells.set(key, [])
      cells.get(key).push(edge)
    }
}

for (let i = 0; i < course.length; i++) {
  const p = course[i], a = course[max(0, i - 2)], b = course[min(course.length - 1, i + 2)]
  p.bend = (a.tx * b.tz - a.tz * b.tx) / (b.s - a.s)
  const t = ramp(0, 1.8, p.s)
  const pinch = ramp(.06, .32, p.slope)
  const roughness = .045 * sin(2.19 * p.s) + .023 * sin(4.93 * p.s + p.x)
  p.width = min(1.524, max(.462, p.width + t * (roughness - .052 * pinch)))
  p.skew = t * (.17 * Math.tanh(5 * p.bend) + .036 * sin(.97 * p.s))
  const scour = ramp(.68, 1.14, p.width)
  p.depth = mix(.207, .194 + .17 * scour + .049 * ramp(1.14, 1.52, p.width) - .058 * pinch + .018 * sin(1.47 * p.s), t)
}

gradeChannel(course, upperDischarge)

function along(a, b, u) {
  const tx = mix(a.tx, b.tx, u), tz = mix(a.tz, b.tz, u), length = hypot(tx, tz)
  return { x: mix(a.x,b.x,u), z: mix(a.z,b.z,u), s: mix(a.s,b.s,u),
    level: mix(a.level,b.level,u), width: mix(a.width,b.width,u), depth: mix(a.depth,b.depth,u),
    tx:tx/length, tz:tz/length, slope:mix(a.slope,b.slope,u), bend:mix(a.bend,b.bend,u), skew:mix(a.skew,b.skew,u) }
}
export function stationAt(s) {
  let lo = 0, hi = course.length - 1
  while (hi - lo > 1) {
    const mid = (hi + lo) >> 1
    if (course[mid].s < s) lo = mid
    else hi = mid
  }
  const a = course[lo], b = course[hi]
  return along(a, b, min(1, max(0, (s - a.s) / (b.s - a.s))))
}

export function columnFraction(u, skew) {
  if (abs(u) >= 1) return 0
  return 1 - (u + skew * (1 - u * u)) ** 2
}

export function upperAt(x, z) {
  if (x < course[0].x || x > 252 || z < 15 || z > 63) return null
  const bucket = cells.get(cell(x) + 128 * cell(z))
  if (!bucket) return null
  let best = 40, edge, t
  for (const e of bucket) {
    const X = x - e.a.x, Z = z - e.a.z
    const u = min(1, max(0, (X * e.dx + Z * e.dz) * e.inv))
    const d = (X - e.dx * u) ** 2 + (Z - e.dz * u) ** 2
    if (d < best) { best = d; edge = e; t = u }
  }
  if (!edge) return null
  const p = along(edge.a, edge.b, t)
  const distance = Math.sqrt(best)
  if (distance > p.width + 5) return null
  p.px = x
  p.pz = z
  p.bank = distance - p.width
  p.side = (z - p.z) * p.tx < (x - p.x) * p.tz ? -distance : distance
  p.centerDepth = p.depth
  p.depth *= columnFraction(p.side / p.width, p.skew)
  return p
}
