import * as T from 'three'
import { clamp, smooth } from './coast.js'
import { perchingBird } from './perching-bird.js'
import { between, contour, feather, finishWing, section, surface } from './sanderling-model.js'

// Adult Caribbean Brown Pelican. Profiles, vane lengths and bill sections in
// millimetres, joint offsets in metres. Positive Z runs toward the bill.
const { abs, sin, cos, PI } = Math
const mix = (a, b, t) => a + (b - a) * t
const tint = (a, k) => a.map(c => c * k)
const blend = (a, b, t) => a.map((v, i) => mix(v, b[i], clamp(t)))
const ink = [0.009, 0.008, 0.010], umber = [0.065, 0.046, 0.038]
const slate = [0.125, 0.119, 0.117], ash = [0.278, 0.273, 0.254]
const silver = [0.46, 0.47, 0.45], bone = [0.81, 0.735, 0.59]
const straw = [0.90, 0.643, 0.242], chestnut = [0.112, 0.031, 0.017]
const pouch = [0.115, 0.081, 0.058], horn = [0.55, 0.342, 0.185]
const grey = [0.224, 0.246, 0.244], leg = [0.056, 0.055, 0.061]

const spec = { shoulder: [96, 62, 148], arm: 484, hand: 470 }
const bind = {
  body: [0, 0.261, -0.008], neck: [0, 0.35, 0.18], head: [0, 0.71, 0.15],
  tail: [0, 0.026, -0.334], eye: [0, 0.007, 0.024], jaw: [0, -0.014, 0.029],
  bill: [0, -0.034, 0.393], stance: 0.067,
}

const trunk = [
  [-406, 0, 46, 46], [-390, 44, 18, 70], [-338, 70, -11, 88],
  [-266, 100, -50, 102], [-205, 123, -84, 120], [-132, 145, -125, 140],
  [-56, 154, -151, 149], [26, 155, -163, 150], [96, 143, -155, 145],
  [161, 124, -125, 133], [226, 93, -76, 108], [265, 63, -27, 83], [285, 0, 36, 36],
]

function mantle() {
  const g = surface()
  contour(g, trunk, 28, c => blend(umber, slate, c * 1.8 + 0.14))
  // Long silver-edged scapular feathers sweep down over the rump.
  for (let i = 0; i < 6; i++) {
    for (let j = -5; j <= 5; j++) {
      const noise = cos(15.7 * j + 6.87 * i)
      feather(g, [0, 0.44, 0.8, 0.94, 1], (t, d) => {
        const z = 194 - 78 * i - (144 + noise * 17) * t
        const a = (j + i % 2 * 0.39) * (0.176 + t * 0.022) + d * 0.136
        const loft = t * (11 - abs(d) * 6) - 1.6
        const edge = blend(slate, silver, 0.13 + 0.14 * noise + 0.84 * abs(d))
        return [section(between(trunk, z), a, loft), edge]
      })
    }
  }
  return g.finish()
}

function skull() {
  const g = surface()
  const crown = [
    [-88, 0, 0, 0], [-78, 17, -27, 25], [-60, 33, -45, 45],
    [-33, 44, -55, 56], [-4, 49, -56, 55], [20, 47, -47, 47],
    [41, 38, -38, 33], [58, 30, -31, 14], [69, 0, -9, -9],
  ]
  contour(g, crown, 24, (c, z, i) => {
    const lore = smooth(2, 36, z) * smooth(0.61, 0.21, c)
    const cap = blend(bone, straw, 2 * c - 0.58 + 0.16 * sin(i * 12.24 + z))
    return blend(blend(cap, chestnut, -z / 24 - 2.09 - c), leg, lore)
  })
  for (let i = -7; i <= 7; i++) {
    const wave = sin(i * 45)
    feather(g, [0, 0.42, 0.75, 1], (t, d) => {
      const a = i * 0.137 + 0.108 * d
      const z = -5 - 93 * t
      const p = section(between(crown, Math.max(-48, z)), a, 2 + t * (4 + 2 * wave - abs(d)))
      p[2] = z + 12 * abs(a) * t
      p[1] -= t * t * (11 + 9 * wave)
      return [p, tint(blend(straw, bone, abs(a)), 0.9 + 0.1 * wave)]
    })
  }
  // The culmen runs nearly straight for the first 30 cm then drops
  // over the lower mandible. The dark seam is recessed below the ridge.
  const bill = [
    [27, 0, -2, -2], [41, 34, -18, 17], [62, 33, -17, 12], [93, 29, -16, 9],
    [180, 23, -15, 5], [264, 19, -15, 4], [324, 16, -16, 3], [352, 14, -16, 6],
    [371, 12, -15, 7], [383, 9, -17, 3], [390, 7, -23, -5], [393, 0, -34, -34],
  ]
  contour(g, bill, 20, (c, z) => {
    const base = blend(grey, bone, 0.29 + 0.34 * c)
    const tip = blend(base, [0.75, 0.198, 0.063], smooth(295, 377, z))
    return blend(tip, z > 369 ? horn : leg, smooth(-0.58, -0.97, c))
  }, 0.04)
  // Bare orbital skin, a narrow dark rim and a pale iris ring the pupil.
  for (const s of [-1, 1]) {
    const orbit = [[39, 19], [47, 16], [48, 12], [49, 11], [50, 9], [51, 8], [52, 5], [53, 4], [54, 0]]
    contour(g, orbit.map(([r, w]) => [r, w, -w, w]), 20,
      (c, r) => r < 49 ? [0.095, 0.086, 0.099] : r < 50 || r > 52 ? ink : [0.66, 0.76, 0.68],
      -1, ([x, y, z]) => [s * (z - x * 0.28), y + 7, x + 24])
  }
  return g.finish()
}

function lids() {
  const g = surface()
  for (const s of [-1, 1]) {
    contour(g, [[49, 12, -12, 12], [54, 6, -6, 6], [55, 0, 0, 0]],
      16, () => leg, 0, ([x, y, z]) => [s * (z - x * 0.28), y, x])
  }
  return g.finish()
}

function mandible() {
  const g = surface()
  // Sagging pleats narrow to a pair of stiff rails toward the nail.
  const bag = [
    [-16, 0, -41, -41], [-7, 29, -79, -17], [15, 39, -95, -12],
    [43, 43, -107, -14], [73, 41, -109, -15], [110, 35, -97, -15],
    [153, 29, -80, -14], [191, 25, -64, -14], [244, 20, -53, -14],
    [318, 16, -35, -14], [350, 13, -28, -15], [375, 9, -23, -14], [381, 0, -14, -14],
  ]
  contour(g, bag, 32, (c, z, i) => {
    const color = blend(pouch, slate, smooth(87, 186, z + c * 28))
    return blend(tint(color, 0.87 + 0.09 * sin(i * 2.92)), horn, smooth(0.58, 0.8, c))
  }, 0.026, ([x, y, z]) => {
    const pleat = 1 + 0.057 * sin(0.62 * x) * smooth(-28, -74, y)
    return [x, (y + 14) * pleat, z - 29]
  })
  return g.finish()
}

function neck() {
  const g = surface()
  // The lower bend meets the breast. Offset the nape backwards so
  // the head sits over the shoulder when the neck retracts in flight.
  const shaft = [
    [-64, 0], [-32, 90], [0, 96], [36, 86], [65, 73], [101, 67],
    [145, 59], [181, 52], [214, 48], [254, 44], [290, 43], [322, 46],
    [348, 43], [372, 32], [392, 0],
  ]
  contour(g, shaft.map(([h, w]) => [h, w, -1.13 * w, w]), 28, (c, h, j) => {
    const stripe = smooth(-0.12, -0.49, c + 0.06 * sin(j * 4.1))
    const base = blend(chestnut, bone, stripe * smooth(5, 67, h))
    const collar = smooth(107, 10, h) * smooth(0.19, -0.52, c)
    return tint(blend(base, straw, collar), 0.94 + 0.086 * cos(j * 2.6))
  }, 0.013, ([x, y, z]) => [x, z, -y - 43 * sin(z * PI / 350)])
  return g.finish()
}

// Separate tip stations split the leading five primaries like fingers.
// Rows increase toward the leading edge. Each tip has a different rake.
const tips = [[55, -301], [110, -296], [172, -296], [245, -284], [312, -266],
  [370, -238], [421, -193], [459, -138], [470, -79], [446, -21], [401, 29]]

function wing(s, hand) {
  const g = surface(), folded = [], p = new T.Vector3()
  const [x, y, z] = spec.shoulder
  const origin = new T.Vector3(s * x, y, z)
  const reverse = new T.Quaternion().setFromEuler(new T.Euler(0, 1.34 * s, -1.28 * s, 'ZYX')).invert()
  // Map open flight feathers to the curved flank, with the primaries
  // crossing behind the rump. Both forms live in the same wrist frame.
  function point(out, back, lift) {
    const u = out / (hand ? spec.hand : spec.arm)
    const v = (47 - back) / 360
    const along = hand ? -156 - 302 * u - 43 * v : 197 - 362 * u - 53 * v
    const a = hand ? 1.77 - 0.89 * v : 2.15 - 1.4 * v - 0.12 * u
    p.fromArray(section(between(trunk, along), a, 13 + 0.58 * lift))
    if (hand) {
      const tip = smooth(-246, -391, along)
      p.x = mix(p.x, 83 - 37 * u - 32 * v + 0.8 * lift, tip)
      p.y = mix(p.y, 27 + 54 * v + 7 * u + 0.44 * lift, tip)
    }
    p.x *= s
    p.sub(origin).applyQuaternion(reverse)
    if (hand) p.x -= s * spec.arm
    folded.push(0.001 * p.x, 0.001 * p.y, 0.001 * p.z)
    const camber = 19 * sin(PI * v) - 15 * v
    const bend = hand ? u ** 2 * 59 : -16 * sin(PI * u)
    return [s * out, camber + bend + lift, back]
  }
  let previous
  for (let i = 0; i <= 10; i++) {
    const u = i / 10
    const out = hand ? -15 + 311 * u : -18 + 518 * u
    const leading = 43 + (hand ? -10 * u : 12 * sin(2 * PI * u))
    const depth = hand ? 310 - 178 * u ** 2 : 304
    const row = [[0.72, -24], [0.26, -29], [0.05, -20], [0, -6], [0.08, 0], [0.4, 0], [0.78, -8]]
      .map(([v, h]) => g.vertex(point(out, leading - v * depth, h), v > 0.1 ? slate : ash))
    if (previous) g.stitch(previous, row, false)
    previous = row
  }
  if (hand) {
    for (const [i, [end, back]] of tips.entries()) {
      const f = i / 10, width = 23 + 10 * (1 - f)
      feather(g, [0, 0.36, 0.57, 0.76, 0.94, 1], (t, d) => {
        const u = mix(22 + f * 74, end, t) + d * width * (1 - f)
        const v = mix(-149 + f * 158, back, t) + d * width * f
        const color = blend(ink, slate, 0.08 + (1 - t) * 0.43 + 0.21 * abs(d))
        return [point(u, v, 5 + 2 * sin(i) + 0.53 * i - 2.1 * abs(d)), color]
      })
    }
  } else {
    for (let i = 0; i < 19; i++) {
      feather(g, [0, 0.4, 0.73, 0.91, 1], (t, d) => {
        const out = i * 25.8 + 25 * t + d * 20
        const back = -112 - (218 + 15 * cos(i / 6)) * t + 0.13 * out
        return [point(out, back, 3 + 2 * sin(i) - 1.7 * d),
          blend(umber, ash, 0.1 + 0.32 * abs(d) - 0.07 * t)]
      })
    }
  }
  for (const r of [0, 1, 2]) {
    const count = hand ? 9 : 15
    for (let i = 0; i < count; i++) {
      const noise = cos(r * 8.4 + 6.75 * i)
      feather(g, [0, 0.43, 0.79, 0.94, 1], (t, d) => {
        const u = (i + 0.2 + 0.55 * t + 0.67 * d) / count
        const out = u * (hand ? 305 : 480)
        const depth = hand ? 1 - 0.54 * clamp(u) ** 2 : 1
        const back = 15 + (hand ? -8 * u : 12 * sin(2 * PI * u)) - depth *
          (119 - r * 57 + (124 + 9 * noise - 13 * r) * t)
        const edge = 0.26 + abs(d) * 0.62 + 0.13 * noise + 0.08 * r
        const color = blend(umber, hand ? ash : silver, edge)
        return [point(out, back, 11 + 3.6 * r + t * 7 - 3.2 * abs(d)), color]
      })
    }
  }
  return finishWing(g, folded)
}

function tail() {
  const g = surface()
  for (const s of [-1, 1]) {
    for (let i = 0; i < 6; i++) {
      feather(g, [0, 0.47, 0.8, 0.93, 1], (t, d) => {
        const x = s * ((7 + 12 * t) * (i + 0.5) + 21 * d)
        const y = 11 + 3 * (1 - abs(d)) - 3.2 * i + 13 * t * t
        return [[x, y, -(198 - 1.63 * i * i) * t], blend(slate, silver, abs(d) * 0.62)]
      })
    }
  }
  return g.finish()
}

function web() {
  const g = surface()
  const toes = [[-46, -26], [-37, 86], [4, 124], [52, 102]]
  for (const [i, [x, z]] of toes.entries()) {
    contour(g, [[-0.05, 0, 8, 8], [0, 10, 0, 17], [0.32, 8, 0, 13],
      [0.53, 7, 0, 12], [0.81, 6, 0, 10], [0.9, 6, 0, 11], [0.96, 4, 2, 9], [1, 0, 0, 0]],
    7, (c, u) => u > 0.9 ? ink : tint(leg, 1 + c * 0.33),
    0.034, ([dx, y, u]) => [x * u + dx, y, z * u])
    if (!i) continue
    const [px, pz] = toes[i - 1]
    let prev
    for (const u of [0.08, 0.4, 0.7, 0.92]) {
      const row = [0, 0.3, 0.65, 1].map(v => {
        const k = sin(PI * v), w = u - 0.12 * k * u * u
        const p = [mix(px, x, v) * w, 6 - 2 * k - 2.4 * u, mix(pz, z, v) * w]
        return g.vertex(p, blend(leg, umber, k * 0.6))
      })
      if (prev) g.stitch(prev, row, false)
      prev = row
    }
  }
  return g.finish()
}

function shin() {
  const g = surface()
  contour(g, [[-2, 0, 0, 0], [0, 13, -14, 12], [14, 15, -16, 15], [34, 12, -14, 11],
    [73, 11, -11, 11], [94, 15, -15, 14], [108, 16, -15, 16], [122, 0, 0, 0]], 10,
  (c, z) => tint(leg, 1 + 0.25 * c + 0.12 * cos(z)), 0.022, ([x, y, z]) => [x, z, -y])
  return g.finish()
}

let shape
export function pelicanModel(group, material) {
  shape ??= {
    body: mantle(), head: skull(), lower: mandible(), lids: lids(), neck: neck(),
    toes: web(), shin: shin(), tail: tail(),
    wings: [-1, 1].map(s => ({ s, arm: wing(s, false), hand: wing(s, true) })),
  }
  const rig = perchingBird(group, material, shape, spec, bind)
  for (const { foot, s } of rig.legs) foot.scale.x = s
  return { ...rig, species: 'pelican', stance: bind.stance }
}
