import * as T from 'three'
import { clamp } from './coast.js'
import { perchingBird } from './perching-bird.js'
import { between, contour, feather, finishWing, section, surface } from './sanderling-model.js'

// Original profiles in mm from rump to throat and nape to bill. Linear
// pigments are lit by the same canopy shelter as the other island birds.
const { abs, cos, sin, PI } = Math
const ink = [0.006, 0.007, 0.010], ivory = [0.78, 0.79, 0.74]
const ash = [0.112, 0.125, 0.140], pearl = [0.38, 0.51, 0.58]
const sky = [0.035, 0.33, 0.59], lapis = [0.014, 0.091, 0.207]
const jade = [0.008, 0.116, 0.061], violet = [0.022, 0.024, 0.094]
const yellow = [0.965, 0.615, 0.012]
const mix = (a, b, t) => a + (b - a) * t
const blend = (a, b, t) => a.map((c, i) => mix(c, b[i], clamp(t)))
const tint = (a, t) => a.map(c => c * t)

const tanager = {
  shoulder: [14, 7, 15], arm: 43, hand: 66, tailLength: 57,
  body: [
    [-46, 0, 5, 5], [-41, 7, 0, 9], [-33, 10, -6, 11], [-25, 14, -13, 14],
    [-16, 17, -17, 16], [-5, 19, -20, 17], [5, 19, -21, 18], [13, 18, -20, 17],
    [21, 15, -16, 16], [27, 12, -11, 14], [32, 8, -5, 11], [35, 0, 4, 4],
  ],
  skull: [
    [-18, 0, 0, 0], [-16, 8, -7, 9], [-12, 12, -12, 13], [-6, 14, -14, 15],
    [0, 14.8, -14.4, 15.5], [5, 14, -14, 14.5], [10, 12, -12, 11],
    [14, 8, -9, 7], [17, 0, -2, -2],
  ],
  upper: [
    [8, 0, -3, -3], [11, 6, -4, 4], [16, 5.2, -4, 3], [22, 3.8, -4, 1.4],
    [27, 1.85, -4, -0.6], [30, 0.88, -4, -2.4], [31, 0, -4, -4],
  ],
  lower: [
    [9, 0, -5, -5], [12, 5.6, -8.8, -3.7], [17, 5, -8.6, -3.7],
    [24, 3, -6.7, -3.7], [29, 1.1, -5.2, -3.8], [30, 0, -4, -4],
  ],
  bind: {
    body: [0, 0.039], head: [0, 0.064, 0.025], neck: [0, 0.044, 0.014],
    tail: [0, 0.004, -0.037], jaw: [0, -0.004, 0.011], bill: [0, -0.004, 0.031],
    eye: [0, 0.0016, 0.004], stance: 0.008,
  },
}

const trogon = {
  shoulder: [22, 10, 19], arm: 67, hand: 87, tailLength: 102,
  body: [
    [-65, 0, 6, 6], [-58, 11, -3, 13], [-46, 16, -14, 17], [-32, 22, -22, 20],
    [-16, 26, -28, 23], [0, 28, -30, 25], [10, 28, -30, 26], [12, 28, -30, 26],
    [14, 28, -30, 26], [16, 28, -30, 26], [24, 27, -27, 25], [34, 24, -23, 23],
    [42, 19, -17, 21], [51, 11, -8, 17], [55, 0, 6, 6],
  ],
  skull: [
    [-27, 0, 2, 2], [-24, 11, -11, 14], [-18, 18, -18, 20], [-10, 21, -21, 23],
    [-1, 22, -22, 23.5], [7, 21, -21, 22], [14, 18, -18, 18], [20, 13, -13, 11],
    [24, 7, -9, 4], [26, 0, -3, -3],
  ],
  // Short broad gape and a deep culmen curving down over the mandible.
  upper: [
    [12, 0, -4, -4], [16, 12, -5, 6], [23, 10, -5, 5.9], [30, 7.5, -5, 4],
    [35, 4.1, -5, 1.5], [37.6, 2, -5, -1.4], [39, 0, -7, -7],
  ],
  lower: [
    [13, 0, -6, -6], [17, 11, -11.5, -4.6], [23, 9.7, -12, -4.6],
    [31, 6, -10, -4.6], [36, 2.7, -7.4, -4.7], [37.5, 0, -5.5, -5.5],
  ],
  bind: {
    body: [0, 0.046], head: [0, 0.095, 0.018], neck: [0, 0.062, 0.015],
    tail: [0, 0.006, -0.052], jaw: [0, -0.005, 0.016], bill: [0, -0.007, 0.039],
    eye: [0, 0.0024, 0.006], stance: 0.011,
  },
}

function mantle(spec, female) {
  const g = surface(), large = spec === trogon
  const back = large ? female ? ash : jade : [0.070, 0.19, 0.304]
  contour(g, spec.body, 20, (c, z) => {
    if (!large) return blend(blend(pearl, sky, 0.38 + c * 0.42), back, (c + 0.15) * 2)
    // A thin interpectoral line separates the bib from the yellow belly.
    const chest = z <= 10 ? yellow : z >= 16 ? female ? ash : violet : tint(ivory, 0.83)
    return blend(chest, back, (c + 0.12) * 4)
  }, large && !female ? 0.055 : 0.013)
  for (let i = 0; i < 5; i++) {
    for (let j = -3; j <= 3; j++) {
      const noise = sin(5.2 * j + 8.7 * i)
      feather(g, [0, 0.42, 0.87, 1], (t, d) => {
        const z = (large ? 1.46 : 1) * (19 - 10 * i - t * (18 + 2 * noise))
        const angle = j * 0.244 + (i % 2) * 0.09 + d * 0.17
        const point = section(between(spec.body, z), angle, -0.18 + t * (1.93 - abs(d)))
        const base = large && female ? ash : blend(back, large ? lapis : sky, -z * 0.018)
        return [point, tint(base, 0.77 + 0.19 * noise + 0.39 * abs(d))]
      })
    }
  }
  return g.finish()
}

function skull(spec, female) {
  const g = surface(), large = spec === trogon
  const cap = large ? female ? ash : violet : [0.257, 0.395, 0.525]
  contour(g, spec.skull, 24, (c, z, j) => {
    const base = tint(cap, 0.89 + 0.09 * cos(4.9 * j + z))
    if (large) return blend(base, female ? tint(ash, 0.62) : ink, 0.33 + 0.04 * z - c)
    const lore = clamp((z - 2) * 0.11) * clamp(1 - 4 * abs(c - 0.08))
    return blend(blend(pearl, base, c + 0.24), lapis, 0.6 * lore)
  }, large ? 0.044 : 0.016)
  const bill = large ? female ? tint(ash, 0.69) : [0.175, 0.32, 0.4] : ink
  contour(g, spec.upper, 12, (c, z) => tint(bill, (large ? 0.96 : 2.2) + 0.53 * c - (z > 34 ? 0.38 : 0)), 0)
  const radius = large ? 21 : 14, width = large ? 6.3 : 3.26
  const orbit = large ? female ? ivory : yellow : tint(pearl, 0.58)
  for (const s of [-1, 1]) {
    const ring = [[-1.6, 1.24], [0.68, 1.17], [0.83, 0.98], [0.93, 0.93],
      [1.33, 0.82], [1.88, 0.59], [2.14, 0]]
    const eye = ring.map(([r, w]) => [radius + r, w * width, -w * width, w * width])
    // The female's orbital arcs break above and below the eye.
    contour(g, eye, 18, (c, z) => {
      if (z < radius + 0.9) return large && female && abs(c) > 0.83 ? ash : orbit
      return z < radius + 1.5 ? [0.039, 0.018, 0.007] : tint(ink, 0.36)
    }, -1, ([x, y, z]) => [s * (z - 0.21 * x), y + spec.bind.eye[1] * 1000, x + spec.bind.eye[2] * 1000])
    const start = large ? 23 : 16, edge = large ? 9 : 4.76
    contour(g, [[0, 0, 0, 0], [2, 0.73, -0.54, 0.54], [4, 0, 0, 0]], 6, () => ink, 0,
      ([x, y, z]) => [s * (edge + x - 0.29 * z), y - 0.2, start + z])
  }
  return g.finish()
}

function throat(spec, female) {
  const g = surface(), large = spec === trogon
  const scale = large ? 1.15 : 0.76
  contour(g, [[-8, 0, 0, 0], [0, 18, -18, 19], [9, 19, -19, 20], [18, 18, -19, 18],
    [25, 16, -17, 16], [31, 12, -13, 13], [36, 0, 0, 0]], 16, c =>
    large ? female ? ash : blend(violet, jade, c * 1.5) : blend(pearl, sky, c * 0.56),
  0.015, ([x, y, z]) => [x * scale, z, -y * scale])
  return g.finish()
}

function lids(spec) {
  const g = surface(), radius = spec === trogon ? 21 : 14, w = spec === trogon ? 6.3 : 3.26
  for (const s of [-1, 1]) {
    contour(g, [[radius, w, -w, w], [radius + 2.07, 0.74 * w, -0.74 * w, 0.74 * w],
      [radius + 2.52, 0, 0, 0]], 12, () => spec === trogon ? tint(ash, 0.45) : pearl, 0,
    ([x, y, z]) => [s * (z - 0.21 * x), y, x])
  }
  return g.finish()
}

function jaw(spec) {
  const g = surface(), [, dy, dz] = spec.bind.jaw
  contour(g, spec.lower, 10, c => c > 0.86 ? [0.071, 0.018, 0.009]
    : spec === trogon ? [0.12, 0.21, 0.26] : tint(ink, 2.6), 0,
  ([x, y, z]) => [x, y - 1000 * dy, z - 1000 * dz])
  return g.finish()
}

// Map a single feather plan onto a cambered airfoil and onto the folded
// flank. The folded coordinates are local to the animated shoulder/wrist.
function wing(spec, s, outer) {
  const g = surface(), folded = [], large = spec === trogon
  const [x, y, z] = spec.shoulder
  const origin = new T.Vector3(s * x, y, z), p = new T.Vector3()
  const inverse = new T.Quaternion().setFromEuler(new T.Euler(0, s * 1.34, -s * 1.28, 'ZYX')).invert()
  const size = large ? 1.26 : 0.84
  const base = large ? tint(ink, 2.1) : lapis
  function point(u, v, h) {
    const span = clamp(u)
    const along = outer ? -20 - 51 * u - 9 * v * (1 - span) : 20 - 44 * u - 10 * v
    const normal = outer ? 1.78 - 0.84 * v : 2.16 - 1.39 * v - 0.28 * span
    p.fromArray(section(between(spec.body, size * along), normal, 1.56 + h))
    if (outer) {
      const tip = clamp((-along - 30) / 21)
      p.x = mix(p.x, (13 - 5 * span - 4 * v) * size + h, tip)
      p.y = mix(p.y, (5 + 6 * v + 1.7 * span) * size + h * 0.33, tip)
    }
    p.x *= s
    p.sub(origin).applyQuaternion(inverse)
    if (outer) p.x -= s * spec.arm
    folded.push(p.x * 0.001, p.y * 0.001, p.z * 0.001)

    const leading = outer ? 7 - (large ? 26 : 21) * u + 6 * sin(PI * span) : 7 + 5 * sin(PI * span)
    const chord = outer ? 2 + 48 * (1 - span ** (large ? 3.1 : 2)) : 50 + 3 * sin(PI * span)
    return [s * (outer ? spec.hand : spec.arm) * u, 3 * sin(PI * v) + h - v * 2, size * (leading - chord * v)]
  }
  let prev
  for (let j = 0; j <= 7; j++) {
    const u = (outer ? 0.89 : 1.04) * j / 7 - 0.02
    const row = [[0.21, -3], [0.04, -2], [0, -1], [0.08, 0], [0.36, 0], [0.72, -1]]
      .map(([v, h]) => g.vertex(point(u, v, h), base))
    if (prev) g.stitch(prev, row, false)
    prev = row
  }
  // Pale outer webs mark the trogon primaries. Tanager primaries have
  // much darker centres with narrow, saturated blue edges.
  for (let i = 0; i < 10; i++) {
    const a = (i + 0.5) * 0.1
    feather(g, [0, 0.36, 0.68, 0.89, 1], (t, d) => {
      const u = outer ? mix(0.11 * a, 0.11 + 0.89 * i / 9, t) + 0.082 * d * (1 - a)
        : a + 0.05 * t + d * 0.074
      const end = 1 - 0.8 * clamp((a - 0.69) / 0.26) ** 2
      const v = outer ? mix(0.52 - 0.4 * a, end, t) - d * (0.048 + 0.115 * a) : 0.21 + t * 0.79
      const rim = large ? 0.42 * Math.max(d, 0) : abs(d) * (outer ? 0.69 : 0.84)
      return [point(u, v, 0.74 - 0.28 * d + 0.12 * sin(i * 5)), blend(ink, large ? ivory : sky, rim)]
    })
  }
  for (let r = 0; r < 2; r++) {
    const count = outer ? 4 : 8
    const rows = large ? [0, 0.23, 0.33, 0.48, 0.65, 0.74, 0.88, 1] : [0, 0.42, 0.84, 1]
    for (let i = 0; i < count; i++) {
      const noise = cos(i * 2.3 + r)
      feather(g, rows, (t, d) => {
        const u = (i + 0.26 + 0.56 * t + 0.68 * d) / count * (outer ? 0.5 : 1)
        const v = (r ? 0.045 : 0.27) + t * (0.39 + 0.016 * noise)
        const lift = 1.46 + 0.54 * r + 0.82 * t - 0.45 * abs(d)
        const color = large ? t === 0.33 || t === 0.74 ? tint(ivory, 0.6) : base
          : tint(r || outer ? lapis : sky, 0.86 + noise * 0.1 + abs(d) * 0.25)
        return [point(u, v, lift), color]
      })
    }
  }
  return finishWing(g, folded)
}

function tail(spec) {
  const g = surface(), large = spec === trogon
  // Outermost rectrices overlap beneath the central blue pair. The bars
  // extend across the entire web up to a broad white terminal panel.
  const bars = [0, 0.1]
  for (let i = 0; i < 11; i++) bars.push(0.14 + i * 0.064, 0.167 + i * 0.064)
  bars.push(0.84, 0.86, 0.96, 1)
  for (const s of [-1, 1]) {
    for (let i = 0; i < 6; i++) {
      const barred = large && i >= 3
      feather(g, barred ? bars : [0, 0.39, 0.76, 0.87, 0.96, 1], (t, d) => {
        const x = s * ((1.22 + t * 2.2) * i + 1 + 5.9 * d) * (large ? 1 : 0.69)
        const y = 1.4 - i * 0.67 + 0.72 * (1 - abs(d)) + 1.2 * t * t
        const z = -t * (spec.tailLength - (large ? 0.23 : 0.12) * i ** 2)
        const band = t > 0.845 || (t > 0.11 && t < 0.83 && sin((t - 0.15) * PI / 0.032) > 0)
        const color = barred ? band ? ivory : ink : large ? t > 0.8 ? ink : lapis
          : blend(lapis, sky, 0.37 + 0.58 * abs(d))
        return [[x, y, z], color]
      })
    }
  }
  return g.finish()
}

function feet(spec) {
  const g = surface()
  // Trogons oppose digits I and II to III and IV. The tanager only
  // opposes its hallux. Claw tips curve back beneath the branch.
  const digits = spec === trogon ? [[-12, -3], [-14, 3], [15, -3], [13, 3]]
    : [[-10, 0], [10, -4], [12.4, 0], [10, 4]]
  for (const [length, offset] of digits) {
    contour(g, [[-0.16, 0, 2, 2], [0, 1.6, 0, 3.8], [0.45, 1.3, -1, 2],
      [0.77, 1.29, -4, -1], [0.94, 0.96, -7, -4.3], [1, 0.6, -9, -7.4], [0.94, 0, -11, -11]],
    6, (c, t) => t > 0.8 ? ink : tint(ash, 0.48 + c * 0.14), 0,
    ([x, y, t]) => [x + offset * clamp(t), y, t * length])
  }
  return g.finish()
}

function tarsus() {
  const g = surface()
  contour(g, [[-2, 0, 0, 0], [0, 2, -2, 2], [4, 1.35, -1.4, 1.4],
    [15, 1.5, -1.6, 1.6], [20, 2.3, -2.4, 2.4], [22, 0, 0, 0]], 8,
  c => tint(ash, 0.48 + c * 0.18), 0, ([x, y, z]) => [x, z, -y])
  return g.finish()
}

function surfaces(spec, female, common) {
  return {
    ...common, body: mantle(spec, female), head: skull(spec, female), neck: throat(spec, female),
  }
}

const cache = new Map()
export function canopyBirdModel(world, material, bird) {
  const spec = bird.species === 'trogon' ? trogon : tanager
  let pair = cache.get(spec)
  if (!pair) {
    const common = {
      lower: jaw(spec), lids: lids(spec), tail: tail(spec), shin: tarsus(), toes: feet(spec),
      wings: [-1, 1].map(s => ({ s, arm: wing(spec, s, false), hand: wing(spec, s, true) })),
    }
    const male = surfaces(spec, false, common)
    pair = { male, female: spec === trogon ? surfaces(spec, true, common) : male }
    cache.set(spec, pair)
  }
  const rig = perchingBird(world, material, bird.female ? pair.female : pair.male, spec, spec.bind)
  return { ...rig, species: bird.species, stance: spec.bind.stance }
}
