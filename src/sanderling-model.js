import * as T from 'three'

// Original nonbreeding Calidris alba. Stations, feather lengths and toe
// paths are authored in millimetres, converted once at the vertex boundary.
// Field dimensions and the visual references are in docs/SANDERLING.md.
const { cos, sin, PI } = Math
const mix = (a, b, t) => a + (b - a) * t
const pale = [0.78, 0.785, 0.76]
const silver = [0.39, 0.409, 0.425]
const ash = [0.18, 0.168, 0.16]
const coal = [0.034, 0.031, 0.032]
const ebony = [0.009, 0.0095, 0.011]
const tint = (rgb, amount) => rgb.map((v) => v * amount)
const blend = (a, b, t) => a.map((v, i) => mix(v, b[i], t))
const clamp = (v) => Math.min(1, Math.max(0, v))

// One indexed surface per bone. A row of length one closes the adjacent
// ring at a true pole. There are no invisible caps between sections.
export function surface() {
  const xyz = [], colors = [], sheen = [], uv = [], index = []
  function vertex(p, color, gloss = 0.015, u = 0, v = 0) {
    xyz.push(...p)
    colors.push(...color)
    sheen.push(gloss)
    uv.push(u, v)
    return sheen.length - 1
  }
  function stitch(a, b, loop) {
    const count = Math.max(a.length, b.length)
    for (let j = 0; j < count - (loop ? 0 : 1); j++) {
      const x = a[j % a.length], y = b[j % b.length]
      if (b.length > 1) index.push(x, y, b[(j + 1) % b.length])
      if (a.length > 1) index.push(x, b[(j + 1) % b.length], a[(j + 1) % a.length])
    }
  }
  function finish() {
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(xyz, 3))
    g.scale(0.001, 0.001, 0.001)
    g.setAttribute('pigment', new T.Float32BufferAttribute(colors, 3))
    g.setAttribute('sheen', new T.Float32BufferAttribute(sheen, 1))
    g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
    g.setIndex(index)
    g.computeVertexNormals()
    g.computeBoundingSphere()
    return g
  }
  return { vertex, stitch, finish }
}

// A section is [distance along the bird, half breadth, keel, back].
export function section([z, w, low, high], a, loft = 0) {
  return [(w + loft) * sin(a), (high + low) / 2 + ((high - low) / 2 + loft) * cos(a), z]
}
export function contour(g, stations, n, paint, gloss = 0.015, project = (p) => p) {
  let previous
  for (const row of stations) {
    const ring = []
    for (let j = 0; j < (row[1] ? n : 1); j++) {
      const a = 2 * PI * j / n
      ring.push(g.vertex(project(section(row, a)), paint(cos(a), row[0], j), gloss))
    }
    if (previous) g.stitch(previous, ring, true)
    previous = ring
  }
}
export function between(rows, z) {
  let end = 1
  while (end < rows.length - 1 && rows[end][0] < z) end++
  const a = rows[end - 1], b = rows[end]
  const t = clamp((z - a[0]) / (b[0] - a[0]))
  return [z, mix(a[1], b[1], t), mix(a[2], b[2], t), mix(a[3], b[3], t)]
}

// The white edge and pigmented centre live on the same cambered vane.
// Keep shaft coordinates in the range used by the bird feather shader.
export function feather(g, fractions, sample) {
  let previous
  for (const t of fractions) {
    const row = []
    const width = t === 1 ? 0 : Math.sqrt(1 - t ** 4)
    for (let j = width ? -1 : 0; j <= (width ? 1 : 0); j++) {
      const [point, color] = sample(t, j * width)
      row.push(g.vertex(point, color, 0.018, j, 1 + t * 3))
    }
    if (previous) g.stitch(previous, row, false)
    previous = row
  }
}

const trunk = [
  [-73, 0, 2, 2], [-68, 9, -3, 7], [-57, 15, -9, 12],
  [-43, 20.5, -17, 17], [-27, 25.5, -24, 22], [-10, 28, -29, 26],
  [5, 28.7, -30, 28], [18, 27.5, -27, 29], [30, 24, -21, 28],
  [40, 17, -12, 24], [46, 10, -2, 19], [49, 0, 10, 10],
]

function torso() {
  const g = surface()
  contour(g, trunk, 22, (c, z) => blend(pale, silver, clamp((c - 0.17) * 2.3 + z * 0.003)))
  for (let r = 0; r < 6; r++) {
    for (let j = -3; j <= 3; j++) {
      const noise = sin(j * 43 + r * 25)
      const start = 34 - 14 * r + noise
      const a = (j + 0.43 * (r % 2)) * 0.22
      feather(g, [0, 0.46, 0.86, 1], (t, d) => {
        const z = start - t * (22 + 2 * noise)
        const p = section(between(trunk, z), a * (1 + t * 0.19) + d * 0.165, -0.35 + t * 2.5 - t * Math.abs(d))
        const margin = Math.max(Math.abs(d), t === 1 ? 1 : 0)
        return [p, tint(silver, 0.73 + 0.09 * noise + 0.51 * margin)]
      })
    }
  }
  return g.finish()
}

function skull() {
  const g = surface()
  // Nape, gently flattened crown, receding forehead and a white throat.
  contour(g, [
    [-19, 0, 0, 0], [-17, 8, -8, 8], [-13, 12.5, -12, 13],
    [-7, 15, -15, 16], [-1, 16, -16, 17], [5, 15.5, -16.5, 16.5],
    [10, 14, -15, 14], [14, 11, -12, 11], [16.5, 7, -9, 6], [18, 0, -3, -3],
  ], 24, (c, z, j) => {
    const fleck = 0.13 * cos(j * 3.1 + z * 0.13)
    const crown = blend(pale, tint(silver, 1 + fleck), clamp((c - 0.36) * 2.4))
    const lore = clamp((z - 1) / 10) * clamp(1 - Math.abs(c - 0.09) * 4.7)
    return blend(crown, ash, 0.79 * lore)
  })
  // Straight culmen with a fine projecting tip and a slight distal expansion.
  contour(g, [
    [13, 0, -3, -3], [15, 3.65, -6.7, 0.55], [19, 3.05, -6.3, -0.55],
    [24, 2.5, -6.35, -1.5], [33, 1.95, -6.6, -2.8], [38.6, 2.05, -7.1, -3.3],
    [41, 1.46, -7.2, -4], [42, 0, -6, -6],
  ], 10, (c) => tint(ebony, c > 0.6 ? 2.2 : c > 0 ? 0.35 : 1), 0)
  for (const s of [-1, 1]) {
    // The iris, cornea and narrow orbital ring share a single domed cap.
    const eye = [
      [13.8, 3.85, -3.85, 3.85], [14.95, 3.65, -3.65, 3.65],
      [15.18, 3.15, -3.15, 3.15], [15.65, 2.8, -2.8, 2.8],
      [16.1, 1.95, -1.95, 1.95], [16.38, 0, 0, 0],
    ]
    contour(g, eye, 14, (_, r) => r < 15 ? silver : r < 15.6 ? coal : tint(ebony, 0.46), -1,
      ([x, y, z]) => [s * (z - 0.23 * x), y + 2, x + 4])
    // A thin recessed cut at the nares, above the bill's cutting edge.
    contour(g, [[18.7, 0, 0, 0], [20.5, 0.37, -0.5, 0.5], [23.4, 0, 0, 0]], 6,
      () => tint(ebony, 0.2), 0, ([x, y, z]) => [s * (x + 3 - 0.14 * (z - 18.7)), y - 2.6, z])
  }
  return g.finish()
}

function eyelids() {
  const g = surface()
  for (const s of [-1, 1])
    contour(g, [[14, 3.9, -3.9, 3.9], [16, 3.4, -3.4, 3.4], [16.8, 0, 0, 0]], 14,
      (c) => blend(silver, pale, (1 - c) * 0.5), 0, ([x, y, z]) => [s * (z - 0.23 * x), y, x])
  return g.finish()
}

function neckSkin() {
  const g = surface()
  contour(g, [
    [-8, 0, 0, 0], [0, 18, -18, 18], [11, 17.8, -17.8, 17.8], [22, 15.8, -16, 16],
    [31, 14, -13.5, 14], [40, 11.6, -11.5, 11.5], [44, 0, 0, 0],
  ], 16, (c) => blend(pale, silver, clamp((c - 0.35) * 1.8)), 0.015, ([x, y, z]) => [x, z, -y])
  return g.finish()
}

// The planform and the folded flank share the same rows of remiges.
// Each vertex has two rest positions. The elbow-side feathers nest under
// the coverts and the hand slips into a narrow stack on top of the tail.
function wingPanel(s, hand) {
  const g = surface(), closed = []
  const rotation = new T.Quaternion().setFromEuler(new T.Euler(0, s * 1.36, -s * 1.32, 'ZYX')).invert()
  const shoulder = new T.Vector3(s * 22, 9, 22)
  const wrist = new T.Vector3(hand ? s * 68 : 0, 0, 0)
  const p = new T.Vector3()
  // u increases outboard, d from the leading edge to the trailing edge.
  function skin(u, d, lift) {
    const v = clamp(u)
    const fold = d < 0.4 ? d * 1.25 : d < 0.61 ? 0.5 + (d - 0.4) * 0.17 : 0.536 + (d - 0.61) * 1.19
    const z = hand ? -29 - 66 * u - 13 * fold * (1 - v) : 28 - 62 * u - fold * (12 + 4 * v)
    const a = hand ? 1.73 - fold * 0.9 : 1.99 - 0.22 * v - (1.21 - v * 0.18) * fold
    const featherLift = hand ? 1.35 + lift * 0.5 : 2.3 + lift
    p.fromArray(section(between(trunk, z), a, featherLift))
    if (hand) {
      const tip = clamp((-z - 44) / 30)
      const narrow = clamp((z + 95) / 51)
      p.x = mix(p.x, 3 + (9 - fold * 5) * narrow, tip)
      p.y = mix(p.y, 5 + 3 * narrow + 4 * fold + lift * 0.4, tip)
    }
    p.x *= s
    p.sub(shoulder).applyQuaternion(rotation).sub(wrist).multiplyScalar(0.001)
    closed.push(p.x, p.y, p.z)
    const lead = hand ? 4 - 28 * u : 4 + 6 * sin(PI * u)
    const chord = hand ? 62 * (1 - v ** 1.6) + 2 : 64 + 4 * sin(PI * u)
    const arch = (hand ? 2 : 3.5) * sin(PI * d) - d * 2
    return [s * (hand ? 110 : 68) * u, arch + lift, lead - chord * d]
  }

  // The leading edge curls down and back under the upper surface.
  let previous
  for (let i = 0; i <= 7; i++) {
    const row = []
    const u = (hand ? 0.915 : 1.05) * i / 7 - 0.025
    for (const [d, h] of [[0.22, -3], [0.04, -3], [0, -1], [0.055, 0], [0.28, 0], [0.55, 0], [0.78, -0.6]])
      row.push(g.vertex(skin(u, d, h), d > 0.5 && (!hand || u < 0.5) ? pale : hand ? coal : ash))
    if (previous) g.stitch(previous, row, false)
    previous = row
  }
  // A continuous white wing stripe crosses the darker quills.
  const n = hand ? 10 : 12
  for (let i = 0; i < n; i++) {
    const f = (i + 0.5) / n
    feather(g, [0, 0.22, 0.32, 0.49, 0.57, 0.86, 1], (t, j) => {
      const end = hand ? 0.12 + 0.88 * i / (n - 1) : f + 0.042
      const u = hand
        ? mix(0.12 * f, end, t) + 0.083 * j * (1 - f)
        : f + 0.042 * t + 0.063 * j
      // The outer primaries point along the leading edge. Inboard
      // secondaries reach across the chord towards the trailing edge.
      const depth = 1 - 0.82 * clamp((f - 0.69) / 0.26) ** 2
      const d = hand
        ? mix(0.46 - 0.39 * f, depth, t) - j * (0.04 + 0.14 * f)
        : 0.23 + 0.77 * t
      const stripe = t >= 0.32 && t <= 0.49
      const tone = stripe ? pale : blend(hand ? coal : ash, silver, 0.47 * Math.abs(j))
      return [skin(u, d, 0.6 - 0.39 * j + 0.11 * sin(i * 5)), t === 1 && !hand ? silver : tone]
    })
  }
  // Scalloped, pale-tipped greater and median coverts. A charcoal comma
  // remains just ahead of the palest row at the bend of the closed wing.
  for (let row = 0; row < 2; row++) {
    const count = hand ? 6 : 9
    for (let i = 0; i < count; i++) {
      const noise = cos(1.7 * i + row)
      feather(g, [0, 0.53, 0.86, 1], (t, j) => {
        const u = ((i + 0.37 + 0.54 * t + 0.68 * j) / count) * (hand ? 0.56 : 1)
        const d = (row ? 0.018 : 0.185) + t * (0.294 + 0.018 * noise)
        const mark = !hand && (row ? i <= 2 : i === 0)
        const tone = mark ? coal : hand ? ash : silver
        const margin = Math.max(Math.abs(j), t === 1 ? 1 : 0)
        const color = tint(tone, 0.65 + 0.12 * noise + margin * 0.64)
        return [skin(u, d, 1.4 + 0.67 * row + 0.87 * t - 0.65 * Math.abs(j)), color]
      })
    }
  }
  return finishWing(g, closed)
}

export function finishWing(g, closed) {
  const p = new T.Vector3()
  const geometry = g.finish()
  const openPosition = geometry.attributes.position, openNormal = geometry.attributes.normal
  const folded = new T.Float32BufferAttribute(closed, 3)
  geometry.setAttribute('position', folded)
  geometry.setAttribute('normal', new T.BufferAttribute(new Float32Array(closed.length), 3))
  geometry.computeVertexNormals()
  const normal = geometry.attributes.normal
  // The spare lanes keep both shapes inside the mobile vertex-buffer limit.
  const packed = new T.BufferAttribute(new Float32Array(4 * normal.count), 4)
  for (let i = 0; i < normal.count; i++) {
    packed.setXYZW(i, geometry.attributes.sheen.getX(i), normal.getX(i), normal.getY(i), normal.getZ(i))
    p.fromBufferAttribute(folded, i)
    geometry.boundingSphere.expandByPoint(p)
  }
  geometry.setAttribute('position', openPosition)
  geometry.setAttribute('normal', openNormal)
  geometry.setAttribute('foldedPosition', folded)
  geometry.setAttribute('sheen', packed)
  return geometry
}

function tailFan() {
  const g = surface()
  for (const side of [-1, 1]) {
    for (let i = 0; i < 6; i++) {
      feather(g, [0, 0.32, 0.75, 0.91, 1], (t, j) => {
        const x = side * (1.3 + i * (1.6 + 1.15 * t) + j * 4.6)
        const y = 2.2 - 0.59 * i + 1.3 * (1 - Math.abs(j)) + 1.5 * t
        const z = -(50.5 - 0.25 * i * i) * t
        return [[x, y, z], i < 2 ? tint(ash, 0.76 + 0.33 * Math.abs(j)) : tint(pale, 0.76 + 0.04 * i)]
      })
    }
  }
  return g.finish()
}

// Rings follow a descending path around the tibiotarsus and hock.
function leg(upper) {
  const g = surface()
  const path = upper
    ? [[0, 0], [4, 6], [11, 4.5], [16, 1.45], [27, 1.3], [30, 2.05], [32, 1.5], [33, 0]]
    : [[0, 1.8], [4, 1.32], [19, 1.23], [24, 1.35], [26, 1.65], [27, 0]]
  const rows = path.map(([d, radius]) => [d, radius, -radius, radius])
  contour(g, rows, 8, (_, d) => upper && d <= 11 ? pale : ebony, 0, ([x, y, z]) => [x, -z, y])
  return g.finish()
}

function toes() {
  const g = surface()
  // Three forward toes only. The longer central digit bears the last
  // part of the stride. Each ends in a fine, down-curved nail.
  for (const dir of [-1, 0, 1]) {
    const length = dir ? 13 : 19.5
    contour(g, [
      [-1.65, 0, 0, 0], [0, 1.35, -1.9, 1.27], [3, 1.05, -2, 0.1],
      [length * 0.52, 0.78, -1.9, -0.32], [length * 0.73, 0.83, -2, -0.43],
      [length - 2, 0.58, -1.42, -0.28], [length, 0, -2, -2],
    ], 6, () => ebony, 0, ([x, y, z]) => [x + dir * 9.5 * clamp(z / length), y, z])
  }
  return g.finish()
}

function shapes() {
  return {
    body: torso(), head: skull(), lids: eyelids(), neck: neckSkin(), tail: tailFan(),
    thigh: leg(true), shin: leg(false), foot: toes(),
    wings: [-1, 1].map((s) => ({ s, arm: wingPanel(s, false), hand: wingPanel(s, true) })),
  }
}
let shared

export function sanderlingModel(world, material, id = 0) {
  const shape = (shared ??= shapes())
  function joint(parent, x, y, z) {
    const part = new T.Group()
    part.position.set(x, y, z)
    parent.add(part)
    return part
  }
  function attach(parent, geometry, name) {
    const mesh = new T.Mesh(geometry, material)
    mesh.name = name
    mesh.userData.moving = true
    mesh.layers.enable(1)
    mesh.layers.enable(2)
    parent.add(mesh)
    return mesh
  }
  const root = joint(world, 0, 0, 0)
  const body = joint(root, 0, 0.070, 0)
  const neck = joint(root, 0, 0.079, 0.025)
  const head = joint(root, 0, 0.102, 0.045)
  const tail = joint(body, 0, 0.001, -0.041)
  body.scale.x = 1 + 0.032 * sin(2.2 * id)
  head.scale.x = 1 + 0.025 * sin(4.7 * id)
  attach(body, shape.body, 'Mantle')
  attach(neck, shape.neck, 'Neck')
  attach(head, shape.head, 'Head and bill')
  attach(tail, shape.tail, 'Tail')
  const lids = attach(head, shape.lids, 'Eyelids')
  lids.position.set(0, 0.002, 0.004)
  lids.visible = false
  function blink(weight) {
    lids.visible = weight > 0.03
    lids.scale.y = Math.max(0.03, weight)
  }
  const legs = [-1, 1].map((s) => {
    const thigh = joint(root, s * 0.011, 0.049, 0.004)
    const shin = joint(thigh, 0, -0.031, 0)
    const foot = joint(shin, 0, -0.026, 0)
    attach(thigh, shape.thigh, 'Tibiotarsus')
    attach(shin, shape.shin, 'Tarsus')
    attach(foot, shape.foot, 'Three toes')
    return { s, thigh, shin, foot }
  })
  const wings = shape.wings.map(({ s, arm, hand: primaries }) => {
    const shoulder = joint(body, s * 0.022, 0.009, 0.022)
    const hand = joint(shoulder, s * 0.068, 0, 0)
    const inner = attach(shoulder, arm, 'Secondary feathers')
    const outer = attach(hand, primaries, 'Primary feathers')
    function fold(open) {
      inner.userData.spread = outer.userData.spread = clamp(open)
    }
    fold(1)
    return { s, shoulder, hand, fold }
  })
  return { root, body, neck, head, tail, legs, wings, blink }
}
