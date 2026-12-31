import { Group, Mesh } from 'three'
import { clamp } from './coast.js'
import { between, contour, feather, finishWing, section, surface } from './sanderling-model.js'

// Adult female Fregata magnificens. Stations in mm, +Z toward the bill.
// The white bib ends at the dark neck and runs up the sides of the breast.
const { abs, sin, cos, PI } = Math
const mantle = [0.019, 0.016, 0.016]
const ink = [0.009, 0.009, 0.012]
const cream = [0.79, 0.77, 0.72]
const horn = [0.31, 0.36, 0.41]
const tone = (rgb, gain) => rgb.map(c => c * gain)
const mix = (a, b, t) => a + (b - a) * t
const blend = (a, b, t) => a.map((v, i) => mix(v, b[i], clamp(t)))
const stations = [
  [-232, 0, 7, 7], [-210, 24, -11, 23], [-168, 39, -27, 35],
  [-116, 49, -41, 45], [-62, 61, -56, 54], [-30, 68, -68, 56],
  [-14, 71, -73, 56], [-5, 73, -76, 57], [36, 77, -80, 55],
  [80, 73, -73, 53], [118, 60, -59, 50], [128, 55, -49, 48],
  [141, 48, -38, 45], [170, 39, -21, 41], [203, 31, -15, 38], [235, 0, 5, 5],
]

function bodyShape() {
  const g = surface()
  contour(g, stations, 24, (c, z) => {
    const bib = Math.min((z + 16 - 26 * c) / 10, (139 - z + 15 * c) / 11, (0.24 - c) * 7)
    return blend(c > 0 ? mantle : ink, cream, bib)
  })
  for (let i = 0; i < 5; i++) {
    for (let j = -3; j <= 3; j++) {
      const tilt = (j + (i % 2) * 0.45) * 0.26
      const gain = 1.16 + 0.21 * cos(j + i * 7.5)
      feather(g, [0, 0.49, 0.88, 1], (t, w) => {
        const z = 128 - i * 60 - t * (83 + 7 * sin(j * 8))
        const p = section(between(stations, z), tilt + w * 0.19, -1 + 5 * t - 1.5 * abs(w))
        return [p, tone(mantle, gain + 0.34 * abs(w))]
      })
    }
  }
  // Small tucked feet, with the tips of the webbed toes behind the keel.
  for (const s of [-1, 1]) {
    contour(g, [[-171, 0, -32, -32], [-165, 12, -36, -30], [-152, 14, -39, -31],
      [-128, 6, -42, -33], [-94, 0, -24, -24]], 8, c => tone([0.17, 0.042, 0.038], 0.81 + c * 0.28),
    0, ([x, y, z]) => [x + s * 18, y, z])
  }
  return g.finish()
}

function headShape() {
  const g = surface()
  contour(g, [[-66, 0, -5, -5], [-48, 31, -30, 24], [-24, 40, -39, 37],
    [-6, 42, -38, 42], [15, 39, -36, 39], [33, 32, -30, 31],
    [48, 22, -22, 17], [59, 0, -7, -7]],
  19, c => blend(ink, [0.018, 0.021, 0.033], c), 0.046)
  // Exposed culmen about 121 mm. The upper mandible curls past the
  // shorter lower blade. Narrow ridges catch light along its sides.
  contour(g, [[31, 0, -8, -8], [43, 20, -14, 18], [56, 16, -13, 13],
    [96, 11.5, -11, 8], [138, 9, -10, 5], [151, 8, -11, 4],
    [157, 6.5, -15, 2], [162, 5, -23, -4], [165, 2.7, -29, -15],
    [164, 1.7, -32, -24], [162, 0, -35, -35]], 14,
  (c, z) => tone(horn, (0.78 + 0.31 * c) * (z > 157 ? 0.65 : 1)), 0.034)
  for (const s of [-1, 1]) {
    const eye = [[36, 12], [40, 12], [41.4, 9], [41.8, 7.6], [43.6, 6.3], [44.9, 4.4], [45.5, 0]]
    contour(g, eye.map(([x, r]) => [x, r, -r, r]), 16, (c, x) => {
      if (x < 41.5) return tone([0.067, 0.24, 0.41], 1 + 0.23 * c)
      return x < 44.5 ? [0.038, 0.016, 0.009] : [0.001, 0.001, 0.002]
    }, -1, ([x, y, z]) => [s * (z - 0.22 * x), y + 7, x + 13])
    contour(g, [[50, 0, 0, 0], [54, 0.95, -1, 1], [66, 0.9, -1, 1], [148, 0, 0, 0]],
      6, () => tone(horn, 0.42), 0, ([x, y, z]) => [s * (x + 16.5 - 0.085 * (z - 51)), y - 4, z])
  }
  return g.finish()
}

function lids() {
  const g = surface()
  for (const s of [-1, 1]) {
    contour(g, [[40, 8, -8, 8], [44.9, 6, -6, 6], [46.5, 0, 0, 0]], 12,
      () => ink, 0, ([x, y, z]) => [s * (z - 0.22 * x), y, x])
  }
  return g.finish()
}

function jawShape() {
  const g = surface()
  contour(g, [[16, 0, -17, -17], [39, 19, -34, -13], [55, 15, -29, -13],
    [93, 10, -22, -12], [140, 7, -17, -11], [154, 4, -17, -13], [158, 0, -15, -15]],
  10, (c, z) => z > 52 ? tone(horn, 0.59 - 0.26 * c) : [0.06, 0.065, 0.084], 0.018)
  return g.finish()
}

// Six graduated rectrices on each side fan apart from a common base.
// Their curved webs converge to two fine flexible outer streamers.
function streamers(s) {
  const g = surface()
  const lengths = [169, 213, 254, 309, 395, 508]
  lengths.forEach((length, i) => {
    feather(g, [0, 0.3, 0.56, 0.76, 0.91, 0.98, 1], (t, w) => {
      const reach = length * t
      const x = mix(1.9, 4 + 0.02 * reach, t) * i + 1.2 + w * (13 + 10 * t)
      const y = 6 - i * 2 + 2.2 * (1 - abs(w)) - 0.011 * reach + 12 * t ** 3
      return [[s * x, y, -reach], tone(ink, 1.12 + 0.62 * abs(w) + 0.15 * cos(i))]
    })
  })
  return g.finish()
}

// Shoulder and wrist are placed close to the leading edge, leaving the
// broad secondaries free to bow aft. The primaries sweep back to a point.
const wrist = [497, 16, 91]
function wingShape(s, hand) {
  const g = surface(), relaxed = []
  function point(u, v, h) {
    const along = clamp(u)
    const a = hand ? wrist[0] + u * 608 : u * wrist[0]
    const lead = hand ? 165 - 303 * u + 41 * sin(PI * along)
      : 65 + 99 * along ** 1.19 - 37 * sin(2 * PI * along)
    const chord = hand ? 6 + 264 * (1 - along ** 1.79) : 223 + 47 * along
    const width = chord * v, sweep = lead - width
    const lift = hand ? 16 + 14 * sin(PI * along) - 31 * u * u
      : 16 * along - 17 * sin(PI * along)
    const y = lift + h + 0.061 * chord * sin(PI * v) - 0.042 * width
    const [x0, y0, z0] = hand ? wrist : [0, 0, 0]
    // Retain tension across the wrist when the wing unloads in a turn.
    const flex = hand ? along ** 2 : 0
    relaxed.push(s * (a - x0 - 45 * flex) / 1000,
      (y - y0 + 51 * flex) / 1000, (sweep - z0 - 66 * flex) / 1000)
    return [s * (a - x0), y - y0, sweep - z0]
  }
  let previous
  for (let j = 0; j <= 12; j++) {
    const u = -0.055 + j / 12 * (hand ? 1.044 : 1.104)
    const row = [[0.92, -6], [0.54, -14], [0.18, -17], [0.032, -11], [0, -4],
      [0.032, -1], [0.24, 0], [0.68, -2], [0.92, -4]]
      .map(([v, h]) => g.vertex(point(u, v, h * (hand ? 1 - 0.94 * u : 1)), mantle))
    if (previous) g.stitch(previous, row, false)
    previous = row
  }
  if (hand) g.stitch(previous, [g.vertex(point(1, 0.49, -0.16), ink)], false)
  const count = hand ? 11 : 17
  for (let i = 0; i < count; i++) {
    const a = (i + 0.5) / count
    feather(g, [0, 0.22, 0.51, 0.76, 0.92, 1], (t, w) => {
      const u = hand ? mix(a * 0.29, (i + 1) / count, t) + w * 0.067 * (1 - a * t)
        : a + 0.031 * t + w * 0.047
      const root = hand ? 0.58 - a * 0.49 : 0.18
      const v = mix(root, 1, t) - (hand ? w * (0.016 + a * 0.098) : 0)
      const highlight = 0.53 * abs(w) + 0.13 * cos(i * 3.1) + 0.23 * (1 - t)
      return [point(u, v, 0.8 - 0.77 * w + 0.29 * sin(i)), tone(ink, 1.18 + highlight)]
    })
  }
  // Two staggered rows of coverts. The lighter brown band lies on top.
  for (let row = 0; row < 2; row++) {
    for (let i = 0; i < 11; i++) {
      feather(g, [0, 0.34, 0.75, 0.94, 1], (t, w) => {
        const u = (i + 0.18 + 0.39 * row + 0.83 * w + 0.56 * t) / 11 * (hand ? 0.57 : 1)
        const v = (row ? 0.035 : 0.26) + (0.35 + 0.037 * cos(i * 7.1)) * t
        const h = 2.3 + row * 1.8 + 0.81 * t - 1.3 * abs(w)
        const color = blend(mantle, [0.116, 0.092, 0.073], row && !hand ? 0.85 * sin(PI * clamp(u)) : 0)
        return [point(u, v, h), tone(color, 0.95 + 0.16 * sin(i) + 0.23 * abs(w))]
      })
    }
  }
  return finishWing(g, relaxed)
}

export function frigatebirdModel(world, material) {
  function joint(parent, x = 0, y = 0, z = 0) {
    const node = new Group()
    node.position.set(x, y, z)
    parent.add(node)
    return node
  }
  function mesh(parent, geometry, name) {
    const part = new Mesh(geometry, material)
    part.name = name
    part.layers.enable(1)
    part.layers.enable(2)
    part.userData.moving = true
    parent.add(part)
    return part
  }
  const root = joint(world)
  const body = joint(root)
  const neck = joint(body, 0, 0.013, 0.149)
  const head = joint(neck, 0, 0.006, 0.073)
  const jaw = joint(head), bill = joint(head, 0, -0.035, 0.162)
  const tail = joint(body, 0, 0.002, -0.168)
  mesh(body, bodyShape(), 'Back and breast')
  mesh(head, headShape(), 'Head and hooked bill')
  mesh(jaw, jawShape(), 'Lower bill')
  const blink = mesh(head, lids(), 'Eyelids')
  blink.position.set(0, 0.007, 0.013)
  blink.visible = false
  const fork = [-1, 1].map(s => ({ s, vane: mesh(tail, streamers(s), 'Streamers') }))
  const wings = [-1, 1].map(s => {
    const shoulder = joint(body, s * 0.046, 0.03, 0.047)
    const hand = joint(shoulder, s * wrist[0] / 1000, wrist[1] / 1000, wrist[2] / 1000)
    const arm = mesh(shoulder, wingShape(s, false), 'Secondaries')
    const tip = mesh(hand, wingShape(s, true), 'Primaries')
    function fold(spread) {
      arm.userData.spread = tip.userData.spread = clamp(spread)
    }
    fold(1)
    return { s, shoulder, hand, fold }
  })
  return { root, body, head, neck, jaw, bill, blink, tail, fork, wings, legs: [] }
}
