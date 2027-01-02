import { valleyFloor } from './creek-valley.js'
import { bankSite } from './creek-site.js'
import { creekAt, creekBed } from './jungle-creek.js'
import { mountainHeight, nearestTrail, originalMountainHeight, originalNearestTrail } from './mountain.js'
import { carve, gradeBanks } from './spring-layout.js'
export const inlandShift = 5.25
// Metres, Y up. The sea lies towards negative Z. Positions are in tile-local space.
export const cove = {
  id: 'anua-01',
  origin: [0, 0],
  start: [-0.45, 14.1 + inlandShift],
  landmark: [2.15, -0.1],
  // name, x, z, longest axis (m), rotation around up, burial as fraction of width, height multiplier
  rocks: [
    ['tor', 2.15, -0.1, 3.66, -1.16, 0.176, 0.896],
    ['shard', 3.85, 0.28, 1.45, 0.8, 0.1],
    ['limpet', 3.45, -1.4, 1.78, -1.5, 0.19],
    ['reef', 4.3, 0.03, 0.65, 0.45, 0.15],
    ['shard', 1.94, 1.66, 0.53, 0.7, 0.12],
    ['granite', -6.35, -1.73, 2.73, 1.16, 0.11],
    ['shard', -5.5, -1.65, 1.28, 2.26, 0.095],
    ['reef', -7.1, -0.55, 1.9, 0.8, 0.18],
    ['shard', -9.27, -2.84, 3.56, -1.09, 0.222, 0.77],
    ['granite', -9.72, -1.05, 2.47, -0.24, 0.13, 0.78],
    ['reef', -5.45, -0.77, 0.88, 1, 0.15],
    ['shard', -3.65, 7.75, 2.55, 0.65, 0.19],
    ['granite', -4.96, 7.16, 2.85, 1.69, 0.15],
    ['reef', 4.85, 8.86, 3.65, -1.2, 0.16],
    ['shard', 3.6, 9.3, 1.15, -0.32, 0.1],
    ['granite', -2.5, 13, 1.9, 0.7, 0.1],
    ['shard', 2.63, 12.6, 2.5, 0.82, 0.14],
    ['reef', -2.17, 16.8, 2.75, -0.44, 0.19],
    ['granite', 1.25, 18.3, 2.25, 1.2, 0.12],
    ['shelf', 9, -5.05, 3.3, 1.5, 0.08],
    ['shard', 7.3, -5.25, 2.76, 0.81, 0.11],
    ['granite', 9.65, -4.3, 3.05, -0.7, 0.08],
    ['shard', 7.4, -4.6, 1.4, 1.2, 0.08],
    ['reef', -14.4, 1.8, 4.95, 0.8, 0.21],
    ['granite', 12.55, 3.45, 3.6, 0.38, 0.14],
    ['shard', -14.68, 0.4, 3.9, 1.1, 0.1],
    ['granite', 14.1, 4.5, 3.3, -0.7, 0.13],
  ],
  // x, z, height, crown offset X and Z, crown radius
  palms: [
    [-2.18, 9.56, 7.35, 1.5, -1.7, 3.7],
    [2.68, 10.75, 8.4, -0.9, -1.4, 3.9],
    [-1.85, 15.4, 6.5, -1.15, 0.32, 3.1],
    [2.08, 15.19, 5.6, -1.32, -0.32, 3.05],
    [-5.54, 6.15, 7.3, -2.72, -2.77, 3.64],
    [-6.83, 6.52, 9.1, -0.3, -0.72, 3.98],
    [5.6, 7.6, 8.3, 2.42, -2.8, 3.91],
    [7.35, 5.8, 6.55, 2.4, -1.83, 3.33],
    [-10.12, 4.45, 8.31, 2.82, -3.03, 4.3],
    [-12.71, 4.63, 6.63, -0.2, -1.55, 3.8],
    [13.86, 3.86, 7.96, -1.4, -2.98, 3.82],
    [12.3, 4.1, 10.16, -0.11, -2.24, 4.3],
    [1.85, 19.5, 11, 1.62, -0.93, 4.62],
  ],
}
export const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x))
export function smooth(a, b, x) {
  const u = clamp((x - a) / (b - a))
  return u * u * (3 - 2 * u)
}
export function rng(seed) {
  return () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
}
const { sin, cos, exp, abs, max } = Math
const bell = (x, z) => exp(-x * x - z * z)
export function shore(x) {
  return -0.013 * x * x + 0.42 * sin(0.56 * x + 0.8) + 0.23 * sin(0.99 * x - 0.9) - 0.12
}
export function setback(x) {
  return (
    (inlandShift + 5.86 * smooth(1.7, 5.1, x) * (1 - smooth(10.6, 15.3, x)) + 1.5 * smooth(2.4, 7, -x)) *
    (1 - smooth(11.9, 18, abs(x)))
  )
}
export function trail(x) {
  return setback(x) + 8.15 - abs(x) * 0.35 + 0.88 * sin(1.27 * x) + 0.48 * cos(x * 0.54)
}
// Survey stations on the worn line inland from the fan. Distances in m.
// z, centre x, half-width of compact earth, bed elevation, moisture.
const stations = [
  [4, 0.02, 1.9, 0.37, 0.0],
  [5.5, -0.18, 1.51, 0.48, 0.02],
  [6.7, -0.33, 1.11, 0.68, 0.08],
  [7.9, -0.08, 0.85, 0.77, 0.22],
  [8.65, 0.14, 0.76, 0.82, 0.37],
  [9.6, 0.22, 0.61, 0.88, 0.48],
  [10.3, 0.12, 0.63, 0.97, 0.44],
  [11.45, -0.22, 0.52, 1.22, 0.84],
  [12.3, -0.08, 0.55, 1.39, 0.73],
  [13.3, -0.02, 0.69, 1.52, 0.49],
  [14.1, -0.34, 0.71, 1.67, 0.52],
  [15.14, -0.62, 0.61, 1.82, 0.74],
  [16.7, -0.77, 0.56, 2.01, 0.91],
  [18.7, 0.04, 0.69, 2.53, 0.69],
  [21.6, -1.25, 0.47, 3.26, 0.4],
]
export function station(z, channel = 1) {
  z -= inlandShift
  let k = 1
  while (k < stations.length - 1 && z > stations[k][0]) k++
  const a = stations[k - 1],
    b = stations[k]
  const u = clamp((z - a[0]) / (b[0] - a[0]))
  const lo = stations[Math.max(0, k - 2)],
    hi = stations[Math.min(stations.length - 1, k + 1)]
  const m = ((b[0] - a[0]) * (b[channel] - lo[channel])) / (b[0] - lo[0])
  const n = ((b[0] - a[0]) * (hi[channel] - a[channel])) / (hi[0] - a[0])
  return (
    a[channel] + (b[channel] - a[channel]) * u * u * (3 - 2 * u) + u * (1 - u) * (m * (1 - u) - n * u)
  )
}
export const verge = (x, z) => abs(x - station(z)) - station(z, 2)
// Interpolated painting masks. Red is soil, green is the wet understory,
// blue is washed-up shell on the beach or exposed aggregate in the valley.
export function pigments(x, z, y, creek = creekAt(x, z)) {
  if (x > 17.1 && creek?.s != null && creek.bank < 1.15) {
    // Sort the bed once from the surveyed current. Inner bends collect
    // fines and wet litter. Swift tongues and outer banks expose rock.
    // A passing pressure wave can wet that rock, never move its joints.
    const [soil, damp] = forestPaint(x, z, y)
    const margin = smooth(1.12, -.08, creek.bank)
    const inside = Math.tanh(6 * creek.bend * creek.side / creek.width)
    const jet = smooth(.24, 1.23, Math.hypot(creek.vx, creek.vz))
    const riffle = smooth(.017, .16, creek.slope)
    const aggregate = clamp(.19 + .41 * jet + .35 * riffle - .32 * inside + .12 * creek.air)
    return [
      soil * (1 - .89 * margin),
      damp + margin * (.81 - .39 * aggregate - damp),
      aggregate,
    ]
  }
  if (creek && creek.bank < .7) {
    const wet = smooth(.7, -.15, creek.bank) * smooth(14, 17, z)
    const base = forestPaint(x, z, y)
    // Pale gravel remains visible in sun gaps. Soil gathers on the banks.
    return [base[0] * (1 - .89 * wet), base[1] * (1 - .78 * wet), base[2] + .18 * wet]
  }
  return forestPaint(x, z, y)
}
function forestPaint(x, z, y) {
  const grove = groveWeight(x, z)
  if (grove > 0) {
    const distance = z < 25 ? abs(x - crossing(z)) : (nearestTrail(x, z)?.distance ?? 6)
    const worn = (1 - smooth(0.34, 1.22, distance + 0.16 * sin(z * 1.37))) * smooth(18, 25, z)
    const forest = smooth(0.38, 0.93, y + 0.082 * sin(z * 0.6 + x * 0.9))
    const wet = 0.51 + 0.19 * sin(0.26 * x - 0.4 * z) + 0.19 * cos(0.62 * x + 0.21 * z)
    const outer = [
      forest * (1 - 0.59 * worn),
      wet * forest * (1 - 0.8 * worn),
      0.48 * bell((y - 0.34) / 0.13, 0),
    ]
    if (grove === 1) return outer
    const original = beachPaint(x, z, y)
    return outer.map((v, i) => original[i] + grove * (v - original[i]))
  }
  return beachPaint(x, z, y)
}
function beachPaint(x, z, y) {
  const w = verge(x, z)
  const toe = trail(x) + 0.34 * sin(3 * x + 0.61 * z) - 0.94
  const wood = smooth(-1.6, 1.4, z - toe)
  const path =
    (1 - smooth(-0.47, 0.43, w)) *
    smooth(4, 7, z - inlandShift) *
    (1 - smooth(17.5, 22, z - inlandShift))
  const wet =
    station(z, 4) * (0.54 + 0.46 * wood) + 0.42 * bell((x - 1.1) / 0.78, (z - 10 - inlandShift) / 2.12)
  const ridge =
    0.27 * bell((x + 2.4) / 2.1, (z - 4.4) / 1.2) + 0.72 * bell((x - 4.8) / 2, (z - 3.7) / 1.7)
  const strand = bell((z - shore(x) - 3.39 - 0.23 * sin(2.3 * x)) / 1.16, 0)
  return [
    wood * (1 - 0.63 * path) + path * 0.31 * smooth(7, 12, z - inlandShift),
    wet * wood * (1 - 0.63 * path),
    clamp(ridge + 0.7 * strand + 0.21 * smooth(0.39, 0.79, y)),
  ]
}
// The trail bends between the two ridges and opens onto the lee beach.
export function crossing(z) {
  return station(z) + smooth(22, 32, z) * (2.7 * sin((z - 26) * 0.22) + 3.5 * smooth(34, 55, z) - 1.2)
}

// Inset from the outer beaches in metres. The two points at the mouth
// still use the original submerged survey, including its rock sills.
export function inset(x, z) {
  const east = 44.5 + 1.46 * sin(0.22 * z) - 2.6 * bell((z - 26) / 6, 0)
  const west = 44 + 1.35 * cos(0.19 * z) - 3.4 * bell((z - 13) / 7, 0)
  const back = 65.7 + 1.55 * sin(0.21 * x) - 3.6 * bell((x - 7) / 5.8, 0)
  const u = x / (x < 0 ? west : east)
  const v = (z - 19) / (z < 19 ? 53 : back - 19)
  return 44 * (1 - Math.pow(u ** 4 + v ** 4, 0.25))
}

function groveWeight(x, z) {
  return Math.max(
    smooth(10, 20, z),
    smooth(8, 15, abs(x)) * smooth(4.8, 10.4, z),
    smooth(19 - 2.5 * smooth(3, 7, z), 24, abs(x)),
  )
}

// Two scoured pockets behind the eastern ledge. Low sand saddles on
// the seaward side admit set waves. Leave an uneven spine between them.
function eastBed(x, z, h) {
  const u = x - 11.13,
    v = z + 2.29
  const fade = smooth(0, 0.42, Math.min(x - 9.63, 13.88 - x, z + 3.76, -0.86 - z))
  const a = ((u - 0.25 * v) / 0.96) ** 2 + (v / 0.79) ** 2
  const b = ((u - 1.51 + 0.26 * v) / 0.75) ** 2 + ((v + 0.39) / 0.62) ** 2
  const shelf = 0.106 + 0.038 * v + 0.009 * sin(8 * x + 3 * z) + 0.006 * cos(12 * z - 4 * x)
  const throat =
    0.057 * bell((u - 0.27) / 0.39, (v + 0.86) / 0.39) +
    0.041 * bell((u - 1.67) / 0.28, (v + 1.04) / 0.34)
  const cut = 0.31 * (1 - smooth(0.04, 1.13, a)) + 0.223 * (1 - smooth(0.02, 1.1, b))
  return h + fade * (shelf - cut - throat - h)
}
const inlandRise = 0.9

// Follow the curved strand up to the trees. Steepen the swash face about
// sea level, then carry a little of the old sand relief up the backshore
// instead of leaving a flat shelf below the dune. Cut the stream afterwards.
function beach(x, z, h) {
  if (z <= -1.5) return h
  const d = z - 0.6 * clamp(shore(x), -1.6, 1)
  const face = smooth(-1.5, 0, z) * smooth(-5, -3.75, x) * (1 - smooth(3, 5, x))
  h += 0.1 * h * face * (1 - smooth(1, 3, z)) + inlandRise * smooth(2, 16, d)
  const grade = 0.119 * d + 0.024 * sin(1.1 * x + 0.52 * z)
  const sand = smooth(1, 4, d) * (1 - smooth(9, 17, d)) * (1 - smooth(10, 17, abs(x)))
  return h + 0.78 * sand * (grade - h)
}

function islandBed(x, z, raised) {
  // Keep the rock sills and scoured pools in the original survey.
  const blend = groveWeight(x, z)
  const rim = (1 - smooth(6, 11.5, z)) * (1 - smooth(34, 40, abs(x)))
  let old = 0
  if (blend < 1 || rim > 0) {
    old = survey(x, z)
    if (old > 0.46) {
      const shoulder = smooth(11, 14.8, abs(x)) * smooth(2.8, 5.4, z)
      const rise = 0.16 + 0.76 * smooth(15.6, 19.8, abs(x))
      old -= shoulder * (old - 0.46 - rise * Math.tanh((old - 0.46) / rise))
    }
    if (raised) old = beach(x, z, old)
    if (blend === 0) {
      const bed = carve(x, z, old, !raised)
      return x > 9.63 && x < 13.88 && z > -3.76 && z < -0.86 ? eastBed(x, z, bed) : bed
    }
  }
  const edge = inset(x, z)
  const wash = 0.105 * edge + 0.026 * sin(1.17 * x + 0.74 * z) + 0.018 * sin(1.57 * z - x)
  if (edge < -4) {
    const bottom = wash + 0.16 * (edge + 4)
    return bottom + rim * Math.min(0, old - bottom)
  }
  const undulation =
    0.054 * sin(x * 0.73 + z * 0.51) +
    0.039 * cos(z * 1.26 - x * 0.37) +
    0.022 * sin(2.07 * x + 1.56 * z)
  const tread = bell((x - crossing(z)) / 1.25, 0)
  const hill =
    0.87 +
    (raised ? inlandRise : 0) +
    1.56 * bell((x + 12) / 13, (z - 31) / 14) +
    1.14 * bell((x - 17) / 11, (z - 40) / 16) +
    0.73 * bell((x + 25) / 11, (z - 2) / 10) +
    0.31 * bell(x / 8, (z - 20) / 11) +
    undulation * (1 - 0.86 * tread) -
    0.044 * tread
  const woods = smooth(4, 14, edge)
  const strand = raised ? wash + 0.015 * edge * smooth(-1.6, -0.4, edge) : wash
  let surface = strand + woods * (hill - strand)
  if (rim > 0) {
    const point = Math.min(surface, old + smooth(0.46, 1.45, old) * (surface - old))
    surface += rim * (point - surface)
  }
  return carve(x, z, old + blend * (surface - old), !raised)
}

export function land(x, z) {
  return creekBed(x, z, valleyFloor(x, z, forestSurvey(x, z), nearestTrail))
}

// Use the original ridgeline for scatter decisions before grading the creek.
export function forestSurvey(x, z) {
  return terrainSurvey(x, z, mountainHeight, nearestTrail)
}

// Preserve scatter decisions and their random sequence on the retained side.
export function originalForestSurvey(x, z) {
  return terrainSurvey(x, z, originalMountainHeight, originalNearestTrail)
}

function terrainSurvey(x, z, elevation, trail) {
  const foot = smooth(25, 43, z) * smooth(-28, -4, x) * (1 - smooth(46, 58, z) * (1 - smooth(7, 31, x)))
  const blend = Math.max(foot, smooth(49, 69, x), smooth(57, 81, z) * smooth(7, 35, x))
  if (!blend) return coveHeight(x, z)
  const path = trail(x, z)
  let height = elevation(x, z)
  if (blend < 1) {
    const base = coveHeight(x, z)
    height = base + (height - base) * blend
  }
  if (path) height += (path.height - height) * (1 - smooth(0.52, 2.1, path.distance)) * smooth(25, 33, z)
  return height
}
function coveHeight(x, z) {
  return gradeBanks(x, z, islandBed(x, z, true))
}

// The forest was seeded against the expanded island, the original palms
// against just the cove. Moving a height cutoff would reseed whole stands.
export function islandSurvey(x, z) {
  return islandBed(x, z, false)
}

// Keep the original scatter decisions independent of new inland heights.
// All rendered geometry and collisions use land() for their final height.
export function coveSurvey(x, z) {
  return carve(x, z, survey(x, z), true)
}

function survey(x, z) {
  // Preserve the original rocky coast. Between the dune and the new
  // tree line extend the berm with a gently undulating foredune.
  if (z <= -4.5 || abs(x) >= 18) return nativeBed(x, z)
  const shift = setback(x)
  const q =
    smooth(2.24 - 1.75 * smooth(4, 9, x), 5.65 - 1.92 * smooth(4, 9, x), z) * smooth(0, 2.8, shift)
  let y = nativeBed(x, z)
  if (q > 0) {
    const f = smooth(3.8, 7.55, z - shift)
    const sand =
      0.321 +
      0.0178 * (z - 3.6) +
      0.043 * sin(1.11 * x + 0.52 * z) +
      0.025 * sin(1.73 * z - 0.57 * x) +
      0.025 * cos(0.87 * z - 1.2 * x) +
      0.011 * cos(3.1 * x + 1.4 * z)
    const dune = nativeBed(x, z - shift) + 0.019 * shift
    y += q * (sand + f * (dune - sand) - y)
  }
  return y
}
function nativeBed(x, z) {
  const d = z - shore(x),
    inland = smooth(4, 14, d),
    sand = smooth(0.5, 6, d)
  let h =
    0.086 * d +
    0.036 * sin(1.36 * x + 0.55 * z) +
    0.026 * sin(1.7 * z - 0.6 * x) +
    0.009 * cos(3.86 * x + 1.71 * z)
  h += sand * (0.13 * sin(0.65 * x + 0.34 * z) * cos(0.73 * z) + 0.046 * sin(2.44 * x) * cos(z * 2.78))
  h +=
    inland *
    (0.44 +
      0.22 * sin(0.87 * x + 0.33 * z) +
      0.38 * cos(0.35 * z) * sin(0.63 * x) +
      0.33 * sin(2.3 * x + 0.24 * z) * cos(0.95 * z))
  h -= 0.21 * smooth(7, 12, d) * exp(-0.8 * (x - 0.52 * sin(z * 0.71)) ** 2)
  h +=
    4.75 * bell((x + 14) / 6, (z - 15) / 9) +
    3.57 * bell((x - 12) / 5, (z - 12) / 8) +
    5.3 * bell((x - 2) / 11, (z - 28) / 8)
  // Scour on the sheltered side of the western outcrop. The low saddle
  // in the throat controls the final waterline as the ocean recedes.
  if (x > -11.25 && x < -3.75 && z > -5.25 && z < 1.5) {
    const dx = x + 7.92,
      dz = z + 1.06
    const mask = smooth(0, 0.55, Math.min(x + 11.25, -3.75 - x, z + 5.25, 1.5 - z))
    h +=
      mask *
      (-0.221 * bell((dx - 0.24 * dz) / 1.08, dz / 0.85) -
        0.068 * bell((dx - 0.62) / 0.5, (dz - 0.34) / 0.55) -
        0.065 * bell((dx + 0.32 * dz - 0.28) / 0.46, (dz + 0.88) / 0.65) +
        0.04 * bell((dx - 0.3) / 0.96, (dz + 1.31 - 0.14 * dx) / 0.36) +
        0.036 * bell((dx - 0.99) / 0.58, (dz - 0.57) / 0.34))
  }
  // Scalloped depressions and an off-center sill in the sand fan.
  // Between bores the low lip sets the depth of each stranded pool.
  if (x > -3.75 && x < 0.75 && z > -1.125 && z < 3) {
    const a = x + 1.69,
      b = z - 0.69,
      c = x + 0.61,
      e = z - 0.33
    const taper = smooth(0, 0.48, Math.min(x + 3.75, 0.75 - x, z + 1.125, 3 - z))
    h +=
      taper *
      (-0.091 * bell((a + 0.38 * b) / 0.63, (b - 0.075 * sin(5 * a)) / 0.415) -
        0.046 * bell((a + 0.52) / 0.33, (b - 0.25) / 0.28) +
        0.029 * bell((a - 0.14) / 0.53, (b + 0.43 - 0.17 * a) / 0.174) -
        0.067 * bell((c - 0.38 * e) / 0.37, e / 0.29) +
        0.034 * bell((c + 0.06) / 0.43, (e + 0.3 + 0.14 * c) / 0.16) -
        0.066 * bell((a + 1.04 + 0.36 * b) / 0.37, (b + 0.58) / 0.29))
  }
  // Two root-bound banks and a shallow runoff channel pinch the footpath.
  if (z > 4.6 && z < 23 && abs(x) < 7) {
    const fade = smooth(4.6, 6.8, z) * (1 - smooth(19.6, 23, z))
    const seam = verge(x, z + inlandShift)
    const bed =
      station(z + inlandShift, 3) +
      0.021 * sin(5.4 * z + 1.1 * x) +
      0.011 * sin(x * 8.4 - 3.2 * z) +
      0.034 * seam
    const banks =
      0.29 * bell((x + 1.51) / 0.79, (z - 11.3) / 1.71) +
      0.23 * bell((x - 1.91) / 1.14, (z - 13.58) / 1.53) +
      0.15 * bell((x + 2.38) / 1.58, (z - 7.05) / 1.51) -
      0.135 * bell((x - 1.19 - 0.22 * sin(z * 2)) / 0.46, (z - 10.5) / 1.43) +
      0.15 * bell((x - 3.64) / 1.34, (z - 6.85) / 0.61)
    h +=
      fade * (banks * (1 - smooth(5, 6.9, abs(x))) + (bed - h) * (1 - smooth(-0.43, 0.76, seam)) * 0.88)
  }
  h -= 0.095 * max(0, -d - 9)
  const wing = smooth(14, 32, abs(x))
  h += wing * (2.1 + 1.54 * sin(0.28 * x + z * 0.18) + 0.83 * sin(0.59 * z) * sin(x * 0.75))
  h += 8 * bell((x + 32) / 8, (z + 17) / 11) + 6 * bell((x - 29) / 7, (z + 11) / 10)
  return h - 0.041 * max(0, abs(x) - 34) ** 2 + Math.min(0, z + 18) * 0.48
}
// Low, wave-worn faces alternate with the higher, broken headland blocks.
// Preserve tall silhouettes above the splash zone and avoid scaling the
// small limpet colonies to the size of the largest outcrops.
export function beachStone(original, bed, span) {
  if (bed < -.56 || bed > .31 || span > 4.6) return original
  return span < 2.45 ? 'limpet' : 'shelf'
}

export function placements() {
  const random = rng(165),
    rocks = cove.rocks.map((v) => v.slice()),
    palms = cove.palms.map((v) => v.slice())
  for (const row of rocks) if (row[2] > 4.2) row[2] += setback(row[1])
  for (const row of palms) row[1] += setback(row[0])
  for (let i = 0; i < 100; i++) {
    const side = i % 2 ? 1 : -1,
      x = side * (15 + random() * 20),
      z = shore(x) - 2 + random() * 8
    const span = 1.1 + random() * 6.7
    const id = beachStone(['granite', 'reef', 'shard'][i % 3], land(x, z), span)
    rocks.push([
      id,
      x,
      z,
      span,
      random() * 6,
      (id === 'shelf' ? .075 : .18) + random() * .09,
      1 + random() * 0.46,
    ])
  }
  for (let i = 0; i < 75; i++) {
    const x = random() * 60 - 30,
      z = trail(x) + 1 + random() * 21
    if (
      (Math.abs(x) < 7 && z < 18 + inlandShift) ||
      coveSurvey(x, z) < 0.37 ||
      palms.some(([a, b]) => (a - x) ** 2 + (b - z) ** 2 < 2.58)
    )
      continue
    const h = 4.1 + random() * 8.25
    palms.push([x, z, h, random() * 4 - 2, random() * 3 - 2.75, 2.36 + random() * 1.47])
  }
  // A few leaning trees mark the two outer points of the cove.
  palms.push(
    [-17.35, -4.2, 6.75, 3.85, -2.88, 3.45],
    [-19, -6.35, 8.2, 1.3, -2.48, 3.91],
    [-21.7, -9.8, 5.6, 2.66, -1.63, 3.02],
    [17.48, -5.9, 7.15, -3.6, -3.95, 3.82],
    [19.8, -8.38, 8.73, -1.87, -2.35, 4.1],
    [20.3, -10.43, 6.7, -3.01, -2.35, 3.06],
    [23.52, -8.15, 10.17, -2.46, 0.73, 4.02],
  )
  rocks.push(
    ['tor', 16.52, -6.6, 3.8, 0.74, 0.24],
    ['granite', 17.9, -9.6, 3.7, 1.3, 0.21],
    ['granite', -16.9, -6.75, 3.1, 0.78, 0.17],
    ['tor', -18.4, -8.14, 2.93, -0.7, 0.14],
  )
  // The two steep outer points project much further than shore(x).
  // Trace the actual terrain and place a broken talus line at the water.
  for (const side of [-1, 1]) {
    for (let i = 0; i < 44; i++) {
      const x = side * (18.1 + random() ** 1.9 * 17.4)
      let z = -34
      while (z < 0 && survey(x, z) < 0) z += 0.12
      z += random() * 3.7 - 1.27
      const span = 2.1 + random() ** 1.6 * 5.2
      const original = ['granite', 'tor', 'reef', 'shard'][i % 4]
      const id = original === 'tor' || original === 'reef' ? beachStone(original, land(x, z), span) : original
      rocks.push([
        id,
        x,
        z,
        span,
        random() * 6.28,
        (id === 'shelf' ? .075 : .19) + random() * .1,
        0.86 + random() * 0.77,
      ])
      if (i % 5 === 0)
        palms.push([
          x + side * 0.7,
          z + 2,
          4 + random() * 4.2,
          -side * (1 + random() * 2),
          -1.6,
          2.6 + random() * 0.95,
        ])
    }
  }
  // Bank limestone and wetted cobbles leave the upstream passage open.
  rocks.push(
    ['reef', 4.19, 14.93, 1.16, -0.57, 0.28, 0.63],
    ['granite', 5.08, 16.44, 1.23, -1.24, 0.26, 0.71],
    ['reef', 8.65, 16.56, 1.59, -0.85, 0.27, 0.82],
    ['shard', 8.49, 15.72, 0.94, 0.93, 0.28],
    ['tor', 9.94, 14.66, 1.46, 1.5, 0.3, 0.75],
    ['reef', 9.85, 13.53, 0.59, -1, 0.2],
    ['granite', 4.43, 13.34, 0.72, 1.8, 0.235, 0.8],
    ['shard', 4.63, 13.02, 0.36, 0.3, 0.22],
    ['shard', 5.66, 14.83, 0.71, 0.56, 0.22],
    ['reef', 8.14, 14.13, 0.43, 1.22, 0.18],
    ['reef', 8.31, 14.42, 0.56, 2.44, 0.18],
    ['granite', 5.61, 11.52, 0.73, 0.31, 0.24, 0.73],
    ['shard', 8.39, 11.72, 0.43, -1, 0.26],
    ['reef', 4.26, 8.39, 0.46, 0.71, 0.21],
    ['shard', 9.19, 3.63, 0.45, -0.65, 0.2],
    ['reef', 5.06, -0.35, 0.42, -0.55, 0.2],
    ['driftwood', 6.81, 5.17, 0.91, 1.21, 0.025, 1],
    ['driftwood', 5.42, 1.0, 0.71, 3.97935, 0.022, 1],
  )
  palms.push(
    [4.05, 15.6, 6.73, 1.46, -2.08, 3.62],
    [10.4, 13.54, 7.74, -1.22, -2.42, 3.76],
    [11.06, 13.66, 6.08, 1.56, -1.21, 3.01],
    [5.02, 17.35, 8.26, 0.17, -1.64, 4.21],
  )
  rocks.push(
    ['granite', 10.01, -2.11, 1.49, 1.38, 0.17, 0.87],
    ['shard', 10.27, -1.42, 1.17, -0.45, 0.14],
    ['reef', 10.49, -3.09, 1.08, 0.72, 0.18, 0.87],
    ['granite', 11.08, -1.34, 0.84, -0.42, 0.17],
    ['shard', 11.83, -1.64, 1.26, 0.91, 0.16, 0.85],
    ['tor', 11.94, -2.59, 0.64, -1.21, 0.19, 0.78],
    ['reef', 11.9, -3.24, 0.92, -0.92, 0.23, 0.85],
    ['shard', 12.28, -3.32, 0.48, 0.66, 0.19],
    ['granite', 13.37, -2.95, 1.25, 1.29, 0.17],
    ['reef', 13.17, -2.04, 1.11, -0.27, 0.21],
    ['shard', 12.89, -1.78, 0.71, -0.55, 0.09],
    ['reef', 13.63, -3.54, 0.82, 0.42, 0.23],
  )
  for (const p of palms) {
    let [x, z] = bankSite(p[0], p[1], .46)
    if (x === p[0] && z === p[1]) continue
    // A transplanted palm needs a dry footing beyond the bank limestone.
    if (rocks.some(([, a, b, size]) => Math.hypot(x - a, z - b) < .5 * size + .18))
      [x, z] = bankSite(p[0], p[1], 1.64)
    p.survey = { x: p[0], z: p[1] }
    p[0] = x
    p[1] = z
  }
  return { rocks, palms }
}
