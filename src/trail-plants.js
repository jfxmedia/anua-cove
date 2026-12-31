// The arrowleaf, split-leaf climber, heliconia and low sward share the same planted world.
import { Float32BufferAttribute } from 'three'
import { smooth, rng } from './coast.js'
import { moistureAt } from './forest-climate.js'
import { cliffX, exposure } from './headland.js'
import { geometry } from './geometry.js'
import { onTree } from './lianas.js'
import { nearestTrail } from './mountain.js'
import { frondVariant } from './fronds.js'

export function understoryPlant({ meshes, material }, species, variant = 0) {
  const flags = ['DOUBLE', 'FOLIAGE', 'SOFT']
  if (species !== 'quequeste' && species !== 'heliconia')
    return [frondVariant(meshes, species, variant), material(species, flags)]
  const id = species + '-' + variant
  meshes[id] ??= species === 'quequeste' ? aroid(false, variant) : heliconia(variant)
  flags.push('LOCAL_COLOR')
  return [id, species === 'heliconia' ? material('musa', [...flags, 'MUSA']) : material(species, flags)]
}

// Sweep a tapered petiole into the blade. The narrow stalk stripe must
// stay separate from the blade UVs even where their geometry meets.
function petiole(start, steps, indices, section, vertex) {
  const sides = 5
  for (let row = 0; row <= steps; row++) {
    const t = row / steps
    const [x, y, radius, u, width, v] = section(t)
    for (let i = 0; i < sides; i++) {
      const angle = (2 * Math.PI * i) / sides
      vertex(
        x + radius * Math.cos(angle),
        y,
        radius * Math.sin(angle),
        u + (width * i) / (sides - 1),
        v,
        0.55 + 0.4 * t,
        0.19 * t,
      )
      if (row) {
        const a = start + sides * row + i
        const b = start + sides * row + ((i + 1) % sides)
        indices.push(a - sides, a, b - sides, b - sides, a, b)
      }
    }
  }
  const end = start + steps * sides
  for (let i = 1; i < sides - 1; i++) indices.push(end, end + i + 1, end + i)
}

// Ground arrowleaf: the two basal lobes of a sagittate blade have separate
// posterior ribs; they join the anterior midrib at the end of the petiole.
// Xanthosoma habit reference: Flora of Australia, vol. 50 (Christmas Island).
// Pixel stations on the existing 1024px quequeste plate, with filtering gutters.
// Separate strips on the first two rows leave the open sinus genuinely empty.
const arrowleafRows = [
  [0.5, 61, 118, 276, 795, 989, 1020],
  [145, 58, 253, 463, 575, 825, 1015],
  [350, 66, 377, 525, 679, 990],
  [394, 64, 360, 526, 704, 990],
  [625, 67, 320, 543, 754, 957],
  [833, 250, 414, 558, 674, 808],
  [1023.5, 513, 546, 565, 582, 616],
]

function arrowleafBlade(start, indices, vertex, reach, rise, span, tilt, curl, roll, age) {
  const jointY = 394
  const rowIds = []
  for (const [y, ...xs] of arrowleafRows) {
    const v = y / 1024
    const t = (y - jointY) / 1024
    const mid = y < jointY ? 526 : 526 + (39 * (y - jointY)) / (1024 - jointY)
    const pitch = tilt - (t > 0 ? (0.65 + 0.32 * age) * t : 0)
    const ids = []
    for (const [i, px] of xs.entries()) {
      const side = (px - mid) / 512
      const abs = Math.abs(side)
      // Sink each basal rib below its two flanks. Beyond the junction both
      // halves fold about the single midrib; the older free tips hang down.
      const back = Math.max(0, -t) / (jointY / 1024)
      const rib = i === 1 || i === xs.length - 2 ? 1 : 0
      const fold =
        span *
        (0.16 * abs - 0.23 * abs * abs +
          back * ((0.09 + 0.2 * roll * Math.sign(side)) * abs - 0.11 * rib) +
          side * (roll + curl * t) * 0.4)
      ids.push(start++)
      vertex(
        reach + span * t * Math.cos(pitch) - Math.sin(pitch) * fold,
        rise + span * t * Math.sin(pitch) + Math.cos(pitch) * fold,
        side * span * 0.35 + curl * t * t * span * 0.26,
        px / 1024,
        v,
        0.82 + 0.2 * v,
        0.19 + 0.58 * Math.abs(t) + 0.24 * abs,
      )
    }
    rowIds.push(ids)
  }
  for (let j = 1; j < rowIds.length; j++) {
    const prev = rowIds[j - 1]
    const next = rowIds[j]
    // Treat each half as a strip of two quads. At the fork both strips
    // share the same midrib vertex, not an overlapping transparent seam.
    for (const side of [0, 1]) {
      const a = side ? prev.length - 3 : 0
      const b = side ? next.length - 3 : 0
      for (let k = 0; k < 2; k++) {
        const p = a + k, q = b + k
        indices.push(prev[p], next[q], next[q + 1], next[q + 1], prev[p + 1], prev[p])
      }
    }
  }
}

export function aroid(climbing, variant) {
  const random = rng(40713 + 2139 * variant + (climbing ? 349 : 0))
  const position = [],
    uv = [],
    indices = [],
    colors = [],
    breeze = [],
    starts = []
  const blades = climbing ? 1 : 4 + variant
  for (let i = 0; i < blades; i++) {
    const angle = climbing ? 0 : i * 2.4 + 0.29 * random()
    const cosA = Math.cos(angle),
      sinA = Math.sin(angle)
    const tone = 0.78 + 0.35 * random()
    const age = climbing ? 0.5 : i / blades
    const reach = climbing ? 0.36 + 0.21 * random() : 0.055 + 0.26 * age
    const rise = climbing ? 0.14 + 0.22 * random() : (0.71 + 0.16 * random()) * (1 - 0.46 * age)
    const span = climbing ? 0.59 + 0.17 * random() : 0.39 + 0.12 * random()
    const tilt = climbing ? -0.49 - 0.39 * random() : 0.87 - 1.2 * age
    const plate = variant % 2
    // Anchor in solid tissue just past the basal sinus on each plate.
    const joint = plate ? 235 / 860 : 151 / 610
    const curl = (random() - 0.5) * 0.81,
      roll = (random() - 0.5) * 0.43
    function vertex(x, y, z, u, v, brightness, wind) {
      position.push(cosA * x - sinA * z, y, sinA * x + cosA * z)
      uv.push(u, v)
      const light = brightness * tone
      colors.push(light * (0.81 + 0.17 * age), light, light * (0.65 + 0.24 * age))
      breeze.push(wind)
    }
    const start = position.length / 3
    starts.push(start)
    petiole(
      start,
      3,
      indices,
      (t) => [
        reach * t ** 1.27,
        rise * t + 0.065 * Math.sin(Math.PI * t),
        (climbing ? 0.014 : 0.009) * (1 - 0.45 * t),
        climbing ? 0.001 : 0.004,
        climbing ? 0.003 : 0.015,
        0.2 + 0.6 * t,
      ],
      vertex,
    )
    if (!climbing) {
      arrowleafBlade(position.length / 3, indices, vertex, reach, rise, span, tilt, curl, roll, age)
      continue
    }
    const cols = 8, rows = 10
    for (let row = 0; row <= rows; row++) {
      const v = row <= 2 ? (joint * row) / 2 : joint + ((1 - joint) * (row - 2)) / (rows - 2)
      const t = v - joint
      const pitch = tilt - 0.53 * t
      for (let col = 0; col <= cols; col++) {
        const u = col / cols,
          side = 2 * u - 1
        const across = side * span * 0.49
        // The two lobes cup behind the petiole. Roll the margins under
        // along the midrib and let the two edges twist independently.
        const fold =
          span *
          (0.074 * Math.abs(side) -
            0.157 * side * side +
            0.08 * side * side * smooth(0, joint, -t) +
            0.027 * side * side * Math.sin(16 * v + variant + side) +
            side * (roll + curl * t) * 0.47)
        vertex(
          reach + span * t * Math.cos(pitch) - Math.sin(pitch) * fold,
          rise + span * t * Math.sin(pitch) + Math.cos(pitch) * fold,
          across + curl * t * t * span * 0.26,
          0.5 * (plate + 0.014 + 0.98 * u),
          0.002 + 0.996 * v,
          0.82 + 0.2 * v,
          0.19 + 0.58 * Math.abs(t) + 0.24 * Math.abs(side),
        )
        if (row && col) {
          const k = position.length / 3 - 1
          indices.push(k - cols - 2, k - 1, k, k, k - cols - 1, k - cols - 2)
        }
      }
    }
  }
  const model = geometry(position, indices, uv, colors)
  model.setAttribute('breeze', new Float32BufferAttribute(breeze, 1))
  model.userData.frondStarts = starts
  return model
}

export function heliconia(variant) {
  const positions = [],
    uv = [],
    indices = [],
    colors = [],
    starts = []
  const random = rng(403735 + variant * 19)
  // Two ranks of overlapping sheaths. Inner leaves are upright and
  // tightly folded. Older outer blades open out and dip toward the path.
  for (let i = 0; i < 7; i++) {
    const angle = i * Math.PI + 0.34 * (random() - 0.5)
    const cosA = Math.cos(angle),
      sinA = Math.sin(angle)
    const age = i / 6
    const rise = 0.72 - 0.47 * age
    const length = 0.66 + 0.34 * random()
    const width = (0.083 + 0.05 * random()) * (0.83 + 0.17 * Math.sin(age * 2.6))
    const drift = 0.13 * (random() - 0.5)
    const reach = 0.024 + 0.083 * age
    const start = positions.length / 3
    starts.push(start)
    function vertex(x, y, z, u, v, light) {
      positions.push(x * cosA - z * sinA, y, x * sinA + z * cosA)
      uv.push(u, v)
      colors.push(0.86 * light, light, 0.68 * light)
    }
    petiole(
      start,
      2,
      indices,
      (t) => [
        reach * (0.24 + 0.76 * t * t),
        rise * t,
        (0.016 + 0.008 * age) * (1 - 0.63 * t),
        0.77 + i * 0.023,
        0.062,
        // MUSA wind phase uses V. Match the base of the blade at this seam.
        0.012 + 0.788 * (1 - t),
      ],
      vertex,
    )
    let x = reach,
      y = rise
    const plate = i < 2 ? 0 : 1
    const steps = 9
    for (let j = 0; j <= steps; j++) {
      const t = j / steps
      const pitch = 1.4 - 0.92 * age - (0.28 + 1.19 * age) * smooth(0.04, 1, t)
      if (j) {
        x += (length * Math.cos(pitch)) / steps
        y += (length * Math.sin(pitch)) / steps
      }
      const mid = 0.25 * (plate + 0.5)
      const v = 0.012 + 0.972 * t
      if (j === steps) {
        const tip = positions.length / 3
        vertex(x, y, drift, mid, v, 0.8)
        for (let k = tip - 5; k < tip - 1; k++) indices.push(k, tip, k + 1)
        break
      }
      // Overlapping expanded blades have a broad shoulder below a
      // tapering drip tip. The inner spear stays folded along its midrib.
      const half = 0.012 * (1 - t) + width * Math.sin(Math.PI * t ** 0.85) ** 0.53
      for (let k = 0; k <= 4; k++) {
        const side = k * 0.5 - 1
        const pleat = Math.sin(15 * t + angle + side + variant)
        const fold =
          half *
          ((0.28 + 0.49 * (1 - age) ** 6) * Math.abs(side) -
            (0.23 + 0.45 * age) * side * side +
            0.22 * side * Math.sin(6 * t + angle) +
            0.07 * side * side * pleat)
        vertex(
          x - fold * Math.sin(pitch),
          y + fold * Math.cos(pitch),
          half * side * (1 - 0.31 * (1 - age) ** 6 + 0.04 * pleat) + drift * t * t,
          mid + side * 0.1175,
          v,
          0.64 + 0.16 * t + 0.1 * side,
        )
        if (j && k) {
          const m = positions.length / 3 - 1
          indices.push(m - 6, m - 1, m, m, m - 5, m - 6)
        }
      }
    }
  }
  const model = geometry(positions, indices, uv, colors)
  model.userData.frondStarts = starts
  return model
}
// Salt, wind and poor footing shorten both resident and close growth.
export function standVigor(x, z, height, slope) {
  // The western grids are well beyond the longest headland spray reach.
  const shelter = x < 408 ? 1 : smooth(3, 13 + 9 * exposure(z), cliffX(z) - x)
  const soil = shelter * smooth(0.9, 3.2, height) * (1 - 0.71 * smooth(0.51, 1.42, slope))
  return soil * (1 - 0.69 * smooth(94, 116, height))
}

export function understorySpecies(x, z, light, fallback) {
  // Keep the cove's scans. Transition in broken colonies across the
  // foothills, without advancing the trail or growth random streams.
  const inland = smooth(105, 195, x)
  if (!inland) return fallback
  const margin = 0.5 + 0.28 * Math.sin(x * 0.21 + z * 0.16) + 0.22 * Math.cos(z * 0.43 - x * 0.11)
  if (inland < margin) return fallback
  const patch = 0.5 + 0.26 * Math.sin(x * 0.37 - z * 0.51) + 0.24 * Math.cos(x * 0.63 + z * 0.17)
  const wet = moistureAt(x, z)
  if (wet > 0.37 && light > 0.09 && patch > 0.23) return 'heliconia'
  const moistPatch = patch + 0.33 * wet > 0.88 || (fallback !== 'fern' && wet > 0.6 && patch > 0.31)
  if (wet > 0.45 && moistPatch) return 'quequeste'
  return 'fern'
}

export function monstera(env, hosts, woodland = false) {
  const random = rng(668810),
    material = env.material('monstera', ['FOLIAGE', 'LOCAL_COLOR', 'DOUBLE', 'RANGE_FADE', 'COMPOUND']),
    vines = []
  for (const o of hosts) {
    // A separate population is selected for moisture and trunk height.
    // Keep the original draw sequence for authored trail attachments.
    if (!woodland) {
      if (o.x < 195 || o.h < 11) continue
      const A = nearestTrail(o.x, o.z)?.distance ?? Infinity
      if (
        (A > 3.65 && o.h >= 14 && Math.sin(0.31 * o.x + 0.74 * o.z) > -0.76) ||
        random() > 0.41 ||
        A < 1.97 ||
        A > 5.1
      ) continue
    }
    const r = random() * 2 * Math.PI,
      a = 5 + Math.floor(6 * random()),
      Q = [onTree(o, 0.043, r, 1.04)]
    vines.push(Q)
    for (let D = 0; D < a; D++) {
      const P = D / (a - 1),
        c = r + 0.8 * Math.sin(D * 0.52),
        l = 0.08 + (0.3 * P + 0.03 * random()) * (15 / o.h),
        U = onTree(o, l, c, 1.04)
      Q.push(U)
      const h = Math.floor(2 * random()) * 2 + (P > 0.43 ? 1 : 0),
        g = 'monstera-' + h
      env.meshes[g] ??= aroid(true, h)
      // Shaded lower leaves stay small. As the shoot climbs, successive
      // blades expand and the upper petioles reach farther from the fork.
      const f = (0.37 + 0.92 * P ** 0.9) * (0.88 + 0.29 * random())
      env.batch(
        g,
        material,
        U.x,
        U.y,
        U.z,
        f,
        f * (0.84 + 0.29 * random()),
        f * (0.82 + 0.34 * random()),
        o.a - c + (D % 2 ? 0.86 : -0.86),
        [0.74 + 0.35 * random(), 0.85 + 0.35 * random(), 0.66 + 0.28 * random()],
        true,
        false,
      )
    }
  }
  env.flush(30, false)
  return vines
}
export function grassTile(dry, random) {
  return (dry ? 22 : 16) + Math.floor(random * (dry ? 2 : 6))
}
export function swardUV(uv, tile, u, v) {
  uv.push(((tile % 8) + 0.035 + 0.93 * u) / 8, (Math.floor(tile / 8) + 0.035 + 0.93 * v) / 3)
}
export function litter(kind, variant) {
  const grass = kind === 'grass',
    drift = kind === 'drift',
    random = rng(911 + variant * 231 + (grass ? 731 : drift ? 151 : 0)),
    range = (l, U) => l + (U - l) * random(),
    position = [],
    indices = [],
    uv = [],
    colors = [],
    breeze = []
  function vertex(l, U, h, g, f, u, w, d, p, B, x) {
    const C = position.length / 3
    if (
      (position.push(l, U, h),
      swardUV(uv, g, f, u),
      colors.push(...w.map((v) => d * v)),
      grass && breeze.push(u * u * 0.84),
      p && B)
    ) {
      const v = C - x - 2
      indices.push(v, v + 1, C - 1, C - 1, v + 1, C)
    }
  }
  if (grass) {
    const l = [19, 26, 16, 22][variant],
      U = [0.135, 0.19, 0.12, 0.205][variant]
    for (let h = 0; h < l; h++) {
      const g = random(),
        f = g < 0.13,
        u = h * 2.39996 + random() * 0.55,
        w = Math.cos(u),
        d = Math.sin(u),
        p = range(0.51, 1.08) * (f ? 0.71 : 1),
        B = range(0.36, 2.56) + (f ? 0.65 : 0) + (variant === 2 ? 0.36 : 0),
        x = range(-1.6, 1.6),
        // Older ribbons curl inward. The broad variant keeps the same
        // midrib length and its extra bend without the oversized width.
        C = range(0.006, 0.014) * (variant === 2 ? 1.2 : 1) * (f ? 0.74 : 1),
        v = U * random(),
        m = range(0.69, 1.12),
        E = grassTile(f, random()),
        y = f ? [0.96, 0.83, 0.68] : [0.69 * m, 0.89 * m, 0.55 * m],
        b = variant === 2 ? 5 : 3
      for (let M = 0; M <= b; M++) {
        const H = M / b,
          I = u + x * H + 0.25,
          k = v + (p * (1 - Math.cos(B * H))) / B,
          z = (p * Math.sin(B * H)) / B - 0.036,
          L = C * (0.015 + 1 - H ** 2.24)
        // Spend the last triangle of each grass blade on a true point.
        // The saved vertices pay for the extra bend on the nearby ferns.
        if (M === b) {
          const tip = position.length / 3
          vertex(w * k, z, d * k, E, 0.5, 1, y, 1.01)
          indices.push(tip - 2, tip - 1, tip)
          continue
        }
        for (let G = 0; G < 2; G++) {
          const F = G ? 1 : -1
          vertex(
            w * k - Math.sin(I) * L * F,
            z + 0.36 * L * F * Math.sin(I * 2),
            d * k + Math.cos(I) * L * F,
            E,
            G,
            H,
            y,
            (0.15 + 0.86 * Math.sqrt(H)) * (1 + 0.13 * F),
            M,
            G,
            1,
          )
        }
      }
    }
  } else {
    const l = drift ? [10, 15, 8, 12][variant] : 1,
      U = Array.from(
        {
          length: 16,
        },
        (h, g) => g,
      )
    for (let h = 0; h < l; h++) {
      const g = h / l,
        f = range(0.102, 0.235),
        u = drift ? (0.16 + random() * 0.118) * (1 - g * 0.91) : 0,
        w = h * 2.4 + random(),
        d = w + range(-3.14, 3.14),
        p = Math.cos(d),
        B = Math.sin(d),
        x = range(0.129, 0.32) * f,
        C = drift ? U.splice(Math.floor(U.length * random()), 1)[0] : variant * 5,
        v = range(-0.008, 0.027),
        m = range(-0.77, 0.77),
        E = range(0.08, 0.62),
        y = range(0.75, 1.09),
        b = [y, y * range(0.86, 1.09), y * range(0.77, 1.04)],
        M = 5
      for (let H = 0; H <= M; H++) {
        const I = H / M,
          k = Math.sin(I * Math.PI),
          z = Math.cos(w) * u + p * f * (I - 0.5),
          L = Math.sin(w) * u + B * f * (I - 0.5),
          G = 0.006 + (drift ? 0.059 * g : 0) + v * (1 - k)
        for (let F = 0; F <= 2; F++) {
          const R = F - 1,
            S = R * x * (0.45 + 0.76 * k ** 0.43),
            Y = 0.09 * Math.sin(12 * H + R + h)
          vertex(
            z - B * S,
            G + Math.abs(S) * (E + Y) + S * m * (I - 0.5),
            L + p * S,
            C,
            0.5 + S / (2.42 * x),
            I,
            b,
            (0.61 + 0.48 * g + 0.11 * k + 0.07 * R) * (drift ? 1 : 1.45),
            H,
            F,
            2,
          )
        }
      }
    }
  }
  const c = geometry(position, indices, uv, colors)
  if (grass) {
    c.setAttribute('breeze', new Float32BufferAttribute(breeze, 1))
  }
  return c
}
// Pixel limits measured on the five fronds in fern.webp. The paired
// margins at each station follow the unequal pinnae on either side of
// the rachis, leaving a filter gutter before the neighbouring scan.
const fernPlates = [
  [169, 975, 178, 108, 83, 2, [77, 87, 40, 5], [35, 77, 60, 25]],
  [392, 783, 380, 19, 85, 25, [81, 59, 18, 9], [74, 82, 65, 34]],
  [621, 516, 618, 21, 69, 1, [123, 69, 57, 7], [22, 67, 41, 7]],
  [590, 993, 570, 518, 69, 0, [39, 67, 40, 3], [28, 71, 52, 25]],
  [814, 923, 806, 102, 81, 0, [46, 96, 51, 22], [22, 47, 57, 19]],
]
const stations = [0, 0.31, 0.66, 1]

export function fernBrake(variant) {
  const random = rng(27023 + variant * 4051)
  const position = [],
    indices = [],
    uv = [],
    colors = [],
    breeze = []
  for (let i = 0; i < 11; i++) {
    const angle = i * 2.4 + random()
    const cosA = Math.cos(angle),
      sinA = Math.sin(angle)
    const plate = fernPlates[random() < 0.54 ? variant : 3 + (i % 2)]
    const [x, y, tipX, tipY, width, base, left, right] = plate
    const spread = 0.13 + random() * 0.17
    const rise = 0.53 + random() * 0.77
    const reach = 0.38 + random() * 0.68
    // Young fronds rise from the centre of the rosette. Older ones
    // spread over the ground, turning their tips down and rolling sideways.
    const age = i / 10
    const inclination = 1.27 - 0.23 * age
    const droop = 0.21 + 0.66 * age
    for (const [j, t] of stations.entries()) {
      const pitch = inclination - t * (inclination + droop)
      const out =
        (reach * (Math.sin(inclination) - Math.sin(pitch))) / (Math.sin(inclination) + Math.sin(droop))
      const up =
        -0.065 + (0.56 * rise * (Math.cos(pitch) - Math.cos(inclination))) / (1 - Math.cos(inclination))
      const roll = 0.33 * Math.sin(angle + 2.2 * t) + 0.11 * Math.sin(4 * t)
      const light = 0.21 + 0.63 * t
      for (const edge of [-left[j], right[j]]) {
        const across = (spread * (edge - base * (1 - t))) / width
        const side = across * Math.cos(roll)
        position.push(cosA * out - sinA * side, up + across * Math.sin(roll), sinA * out + cosA * side)
        uv.push((x + t * (tipX - x) + edge) / 1024, (y + t * (tipY - y)) / 1024)
        colors.push(0.76 * light, light, 0.6 * light)
        breeze.push(0.42 * t * t)
      }
      if (j) {
        const k = position.length / 3 - 1
        indices.push(k - 3, k - 2, k - 1, k - 1, k - 2, k)
      }
    }
  }
  const model = geometry(position, indices, uv, colors)
  model.setAttribute('breeze', new Float32BufferAttribute(breeze, 1))
  return model
}
