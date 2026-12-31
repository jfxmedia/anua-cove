import * as T from 'three'
import { between, contour, feather, finishWing, section, surface } from './sanderling-model.js'

// Distances in millimetres before surface.finish(). A profile station
// records longitudinal position, half-breadth, keel and back elevation.
const { cos, sin, PI } = Math
const ink = [0.007, 0.008, 0.011], white = [0.84, 0.85, 0.805]
const jade = [0.011, 0.087, 0.077], pine = [0.009, 0.040, 0.034]
const chestnut = [0.424, 0.102, 0.027]
const gold = [0.984, 0.696, 0.027], umber = [0.171, 0.102, 0.065]
const cinnamon = [0.416, 0.155, 0.057], sepia = [0.060, 0.035, 0.026]
const mix = (a, b, u) => a + (b - a) * u
const clamp = t => Math.min(1, Math.max(0, t))
const blend = (a, b, u) => a.map((v, i) => mix(v, b[i], clamp(u)))
const tint = (color, v) => color.map(c => c * v)

const speciesData = {
  kingfisher: {
    king: true, shoulder: [18, 8, 17], arm: 52, hand: 78, tail: 54,
    body: [
      [-55, 0, 6, 6], [-50, 9, 1, 11], [-40, 13, -6, 14], [-28, 18, -15, 17],
      [-16, 21, -20, 19], [-5, 23, -23, 21], [1, 24, -24, 22], [4, 24, -24, 22],
      [11, 23, -23, 22], [22, 20, -19, 21], [26, 18, -16, 20], [29, 16, -12, 20],
      [35, 10, -6, 17], [39, 0, 8, 8],
    ],
    skull: [
      [-26, 0, 0, 0], [-23, 11, -10, 11], [-18, 17, -14, 17],
      [-11, 20, -17, 20], [-4, 21, -18, 21], [4, 20, -17, 20],
      [9, 18, -15, 17], [15, 14, -12, 13], [20, 9, -9, 7], [24, 0, -2, -2],
    ],
    upper: [
      [12, 0, -3, -3], [15, 8.5, -4, 5.5], [22, 7, -4, 4], [34, 5, -4, 1.8],
      [49, 3.4, -4, -0.5], [61, 1.42, -4, -2.3], [66, 0, -4, -4],
    ],
    lower: [
      [14, 0, -5, -5], [17, 7, -9.6, -3.55], [29, 5.2, -9.4, -3.6],
      [46, 3.2, -8, -3.75], [58, 1.65, -6, -3.92], [64.5, 0, -4, -4],
    ],
  },
  kiskadee: {
    king: false, shoulder: [23, 10, 22], arm: 70, hand: 107, tail: 85,
    body: [
      [-72, 0, 7, 7], [-65, 10, -1, 14], [-54, 16, -13, 17], [-39, 21, -20, 20],
      [-22, 25, -26, 23], [-8, 27, -28, 25], [8, 28, -30, 26],
      [23, 26, -28, 25], [33, 23, -23, 25], [41, 18, -16, 23], [47, 12, -9, 18],
      [51, 0, 6, 6],
    ],
    skull: [
      [-25, 0, 1, 1], [-22, 11, -12, 13], [-17, 17, -16, 17], [-9, 20, -20, 20],
      [0, 20.8, -20, 20.5], [6, 20, -18, 20], [12, 17, -16, 17],
      [17, 13, -13, 12], [21, 8, -10, 7], [24, 0, -3, -3],
    ],
    upper: [
      [13, 0, -2, -2], [16, 9.5, -4.5, 5.5], [23, 7.6, -4, 4], [34, 5.25, -3.6, 2.5],
      [42, 3.5, -3.6, 1], [46.7, 1.7, -4, -1], [48, 0, -4, -4],
    ],
    lower: [
      [12, 0, -5, -5], [16, 8.4, -10.5, -3.6], [22, 7.1, -10.2, -3.4],
      [34, 4.8, -8, -3.15], [43, 2.2, -5, -3.2], [46.4, 0, -3.85, -3.85],
    ],
  },
}

function mantle({ king, body }) {
  const g = surface(), back = king ? jade : umber
  contour(g, body, 22, (c, z) => {
    if (!king) return blend(gold, back, 0.45 + c * 2.7 - z * 0.006)
    const bib = Math.min(clamp((z - 1) / 3), clamp((29 - z) / 3))
    return blend(blend(white, chestnut, bib), back, 0.5 + c * 4.2)
  }, king ? 0.056 : 0.014)
  // Staggered rows of scapulars leave a narrow saddle between the wings.
  for (let i = 0; i < 5; i++) {
    for (let j = -3; j <= 3; j++) {
      const r = cos(i * 8 + j * 2.1)
      feather(g, [0, 0.54, 0.85, 1], (t, d) => {
        const z = (king ? 1 : 1.27) * (22 - i * 12 - (21 + 2 * r) * t)
        const a = j * 0.235 + (i % 2) * 0.093 + 0.164 * d
        const p = section(between(body, z), a, -0.2 + t * (2.2 - Math.abs(d)))
        return [p, tint(back, 0.72 + 0.14 * r + 0.46 * Math.abs(d))]
      })
    }
  }
  if (king) {
    // Irregular green flecking below the male's sharp chestnut bib.
    for (const side of [-1, 1]) {
      for (let i = 0; i < 9; i++) {
        feather(g, [0, 0.38, 0.68, 1], (t, d) => {
          const z = -1 - (i % 3) * 9 - t * 9
          const a = 2 + 0.22 * Math.floor(i / 3) + 0.094 * d + 0.065 * sin(i)
          return [section(between(body, z), side * a, 0.75), t === 0 || t === 1 ? white : pine]
        })
      }
    }
  }
  return g.finish()
}

function skull({ king, skull, upper }) {
  const g = surface()
  // The kiskadee's supercilium curves from the forehead over the eye
  // and descends behind the ear. Follow the crown even as the bird turns.
  contour(g, skull, 32, (c, z, j) => {
    if (king) {
      const hood = blend(pine, jade, 0.6 + 0.3 * cos(j * 8 + z * 0.5))
      return blend(white, hood, (c + 0.54 - 0.006 * z) * 8)
    }
    const brow = 0.40 + 0.012 * z
    const stripe = (0.29 - Math.abs(c - brow)) * 7
    return blend(blend(white, tint(ink, 1.4), (c + 0.48 - 0.006 * z) * 10), white, stripe)
  }, king ? 0.067 : 0.01)
  // The loose ends of the cap extend just beyond the nape.
  for (let i = -5; i <= 5; i++) {
    feather(g, [0, 0.48, 0.91, 1], (t, d) => {
      const z = -4 - t * (27 - 3 * Math.abs(i) / 5 + sin(i * 2))
      const p = section(between(skull, Math.max(king ? -19 : -16, z)), i * 0.16 + d * 0.12, t * 1.1)
      p[2] = z
      p[1] -= Math.max(0, -z - 19) * (king ? 0.32 : 1.02)
      return [p, king ? tint(jade, 0.7 + 0.15 * sin(i)) : tint(ink, 1.8)]
    })
  }
  contour(g, upper, 10, c => tint(ink, c > 0.85 ? 4.8 : c > 0 ? 2.2 : 1), 0)
  for (const s of [-1, 1]) {
    // Domed cornea with a narrow orbit and dark chestnut iris.
    const eye = [
      [17.6, 4.6, -4.6, 4.6], [19.9, 4.35, -4.35, 4.35], [20.3, 4, -4, 4],
      [20.7, 3.45, -3.45, 3.45], [21.3, 2.9, -2.9, 2.9],
      [21.75, 1.8, -1.8, 1.8], [21.9, 0, 0, 0],
    ]
    contour(g, eye, 16, (_, r) => r < 20.32 ? [0.12, 0.105, 0.083]
      : r < 21.4 ? [0.034, 0.015, 0.006] : tint(ink, 0.4), -1,
      ([x, y, z]) => [s * (z - 0.18 * x), y + 1.8, x + 6])
    contour(g, [[20, 0, 0, 0], [22, 0.65, -0.9, 0.9], [26, 0, 0, 0]], 6, () => ink, 0,
      ([x, y, z]) => [s * (x + 7.15 - 0.18 * (z - 20)), y + 0.3, z])
  }
  return g.finish()
}

function mandible({ lower }) {
  const g = surface()
  contour(g, lower, 10, c => c > 0.88 ? [0.089, 0.018, 0.013] : tint(ink, 1.12), 0,
    ([x, y, z]) => [x, y + 4, z - 15])
  return g.finish()
}

function lids({ king }) {
  const g = surface()
  for (const s of [-1, 1]) {
    contour(g, [[18.2, 4.7, -4.7, 4.7], [21.9, 3.83, -3.83, 3.83], [22.35, 0, 0, 0]], 14,
      () => king ? pine : ink, 0, ([x, y, z]) => [s * (z - 0.18 * x), y, x])
  }
  return g.finish()
}

// A pale elastic throat runs up to the nape. Layers at both ends hide
// the seam under neck extension, swallowing and downward head rotation.
function neck({ king }) {
  const g = surface()
  contour(g, [
    [-9, 0, 0, 0], [0, 18, -18, 19], [8, 19, -19, 20], [17, 18, -19, 18],
    [24, 16, -16, 16], [30, 12, -13, 13], [36, 0, 0, 0],
  ], 18, (c, z) => king ? white : blend(white, umber, clamp((c - 0.23) * 2.8) * clamp(1 - z / 21)),
  0.01, ([x, y, z]) => [x, z, -y])
  return g.finish()
}

// The upper arm wraps from the shoulder to the midpoint of the flank.
// Primary feathers slide along the tail as the wrist sweeps back.
function wing(spec, side, hand) {
  const { king, shoulder, body, arm } = spec
  const g = surface(), closed = []
  const origin = new T.Vector3(side * shoulder[0], shoulder[1], shoulder[2])
  const rotation = new T.Quaternion().setFromEuler(new T.Euler(0, side * 1.34, -side * 1.28, 'ZYX')).invert()
  const point = new T.Vector3()
  const factor = king ? 1 : 1.31
  function skin(u, d, lift) {
    const v = clamp(u)
    const z = factor * (hand ? -21 - 51 * u - d * 10 * (1 - v) : 20 - 44 * u - d * 11)
    const a = hand ? 1.78 - 0.84 * d : 2.16 - 1.39 * d - 0.28 * v
    point.fromArray(section(between(body, z), a, 2.1 + lift))
    if (hand) {
      const tip = clamp((-z / factor - 32) / 23)
      point.x = mix(point.x, (8 + 6 * (1 - v) - 4 * d) * factor + 0.9 * lift, tip)
      point.y = mix(point.y, (5 + 6 * d + 1.8 * v + 0.32 * lift) * factor, tip)
    }
    point.x *= side
    point.sub(origin).applyQuaternion(rotation)
    if (hand) point.x -= arm * side
    closed.push(point.x / 1000, point.y / 1000, point.z / 1000)
    const span = hand ? spec.hand : arm
    const leading = hand ? 6 - 21 * u + 5 * sin(PI * v) : 6 + 6 * sin(PI * v)
    const chord = hand ? 2 + 49 * (1 - v ** 2) : 51 + 3 * sin(PI * v)
    return [side * span * u, 3.2 * sin(PI * d) + lift - d * 2, factor * (leading - chord * d)]
  }
  const base = king ? pine : sepia
  let previous
  for (let i = 0; i <= 8; i++) {
    const row = []
    const u = (hand ? 0.90 : 1.04) * i / 8 - 0.02
    for (const [d, lift] of [[0.25, -3], [0.06, -3], [0, -1], [0.08, 0], [0.29, 0], [0.55, 0], [0.74, -1]])
      row.push(g.vertex(skin(u, d, lift), base))
    if (previous) g.stitch(previous, row, false)
    previous = row
  }
  for (let i = 0; i < 10; i++) {
    const f = (i + 0.5) / 10
    feather(g, [0, 0.34, 0.45, 0.52, 0.63, 0.8, 0.93, 1], (t, d) => {
      const u = hand
        ? mix(0.11 * f, 0.11 + 0.89 * i / 9, t) + 0.082 * d * (1 - f)
        : f + 0.05 * t + 0.074 * d
      const end = 1 - 0.82 * clamp((f - 0.69) / 0.26) ** 2
      const depth = hand
        ? mix(0.52 - 0.4 * f, end, t) - d * (0.048 + 0.115 * f)
        : 0.21 + 0.79 * t
      const margin = Math.abs(d)
      const fleck = (t === 0.45 || t === 0.52) && d > 0 && (!hand || i < 7)
      const color = king ? fleck ? white : tint(pine, 0.66 + margin * 0.44)
        : blend(sepia, cinnamon, margin * (hand ? 1 : 0.82))
      return [skin(u, depth, 0.83 - 0.36 * d + 0.14 * sin(i * 5)), color]
    })
  }
  // Scalloped coverts, two interrupted rows of white mirrors on the
  // kingfisher and narrower apricot margins on the kiskadee.
  for (let r = 0; r < 2; r++) {
    const n = hand ? 5 : 8
    for (let i = 0; i < n; i++) {
      feather(g, [0, 0.51, 0.8, 0.94, 1], (t, d) => {
        const noise = sin(i * 7.9 + r)
        const u = (i + 0.3 + 0.52 * t + 0.7 * d) / n * (hand ? 0.49 : 1)
        const depth = (r ? 0.042 : 0.248) + t * (0.346 + 0.018 * noise)
        const lift = 1.55 + 0.55 * r + t * 0.8 - 0.53 * Math.abs(d)
        const fleck = t >= 0.8 && d >= 0 && (!r || i === 5) && !(i === 1 && !hand)
        const color = king ? fleck ? white : tint(jade, 0.76 + 0.13 * noise + 0.19 * Math.abs(d))
          : tint(umber, 0.61 + 0.19 * noise + (t === 1 ? 0.7 : 0.46 * Math.abs(d)))
        return [skin(u, depth, lift), color]
      })
    }
  }
  return finishWing(g, closed)
}

function tail({ king, tail }) {
  const g = surface()
  for (const s of [-1, 1]) {
    for (let i = 0; i < 6; i++) {
      feather(g, [0, 0.31, 0.64, 0.88, 0.96, 1], (t, d) => {
        const x = s * (1 + (1.12 + 1.75 * t) * i + 4.4 * d)
        const z = -t * (tail - (king ? 0.3 : 0.17) * i * i)
        const y = 1.5 - 0.54 * i + 1.16 * (1 - Math.abs(d)) + (king ? 1 : -2) * t * t
        const color = king ? i > 3 && (t > 0.8 || d > 0) ? white : jade
          : blend(sepia, cinnamon, Math.abs(d) * 0.8 + 0.14)
        return [[x, y, z], color]
      })
    }
  }
  return g.finish()
}

// Hind toe and three forward toes wrap around the perch, with dark
// recurved claws at the end of each pad. Kingfishers have joined front toes.
function feet(king) {
  const g = surface()
  for (const dir of [-1, 0, 1, 2]) {
    const rear = dir === 2
    const length = (king ? 11 : 14) * (dir === 0 ? 1.14 : rear ? 0.89 : 1)
    const lateral = rear ? 0 : dir * (king ? 2.75 : 5.1)
    const stations = [
      [-0.2, 0, 2.2, 2.2], [0, 1.7, 0, 4.2], [0.39, 1.28, -0.9, 2.2],
      [0.71, 1.35, -3.6, -0.6], [0.89, 1.18, -6.1, -3.1],
      [1, 0.85, -9, -6.3], [1.012, 0.48, -11.5, -9.3], [0.96, 0, -13.2, -13.2],
    ]
    contour(g, stations, 7, (c, t) => tint(ink, t > 0.9 ? 1.1 : 4.9 + 1.2 * c), 0,
      ([x, y, t]) => [x + lateral * clamp(t), y * (king ? 0.78 : 1), (rear ? -1 : 1) * t * length])
  }
  return g.finish()
}

function tarsus() {
  const g = surface()
  contour(g, [[-2, 0, 0, 0], [0, 2.35, -2.3, 2.3], [3, 1.72, -1.7, 1.7], [11, 1.49, -1.5, 1.5],
    [17, 1.9, -2, 2], [20, 2.35, -2.45, 2.45], [23, 0, 0, 0]], 8,
  (c, z) => tint(ink, 3.2 + c + cos(z)), 0, ([x, y, z]) => [x, z, -y])
  return g.finish()
}

function surfaces(spec) {
  return {
    body: mantle(spec), head: skull(spec), lower: mandible(spec), lids: lids(spec),
    neck: neck(spec), tail: tail(spec), shin: tarsus(), toes: feet(spec.king),
    wings: [-1, 1].map(s => ({ s, arm: wing(spec, s, false), hand: wing(spec, s, true) })),
  }
}

const shared = {}
export function riverBirdModel(world, material, species) {
  const spec = speciesData[species]
  const shape = (shared[species] ??= surfaces(spec))
  function joint(parent, x = 0, y = 0, z = 0) {
    const node = new T.Group()
    node.position.set(x, y, z)
    parent.add(node)
    return node
  }
  function mesh(parent, geometry, name) {
    const part = new T.Mesh(geometry, material)
    part.name = name
    part.layers.enable(1)
    part.layers.enable(2)
    part.userData.moving = true
    parent.add(part)
    return part
  }
  const king = spec.king
  const root = joint(world)
  const body = joint(root, 0, king ? 0.043 : 0.053)
  const head = joint(root, 0, king ? 0.074 : 0.09, king ? 0.03 : 0.034)
  const neck = joint(root, 0, 0.048, 0.016)
  const tail = joint(body, 0, 0.005, king ? -0.036 : -0.052)
  const jaw = joint(head, 0, -0.004, 0.015)
  const bill = joint(head, 0, -0.004, king ? 0.058 : 0.042)
  mesh(body, shape.body, 'Mantle')
  mesh(head, shape.head, 'Head and bill')
  mesh(jaw, shape.lower, 'Mandible')
  mesh(neck, shape.neck, 'Throat')
  mesh(tail, shape.tail, 'Tail')
  const blink = mesh(head, shape.lids, 'Eyelids')
  blink.position.set(0, 0.0018, 0.006)
  blink.visible = false
  const legs = [-1, 1].map(s => {
    const shin = joint(root)
    const foot = joint(root, s * 0.0105)
    mesh(shin, shape.shin, 'Tarsus')
    mesh(foot, shape.toes, 'Claws')
    return { s, shin, foot }
  })
  const wings = shape.wings.map(({ s, arm, hand: primaries }) => {
    const [x, y, z] = spec.shoulder
    const shoulder = joint(body, s * x / 1000, y / 1000, z / 1000)
    const hand = joint(shoulder, s * spec.arm / 1000)
    const inner = mesh(shoulder, arm, 'Secondaries')
    const outer = mesh(hand, primaries, 'Primaries')
    function fold(value) {
      inner.userData.spread = outer.userData.spread = clamp(value)
    }
    fold(1)
    return { s, shoulder, hand, fold }
  })
  return { root, species, king, body, head, neck, jaw, bill, tail, blink, legs, wings }
}
