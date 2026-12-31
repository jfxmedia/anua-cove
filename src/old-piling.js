import { Vector3 } from 'three'
import { rng, smooth } from './coast.js'
import { geometry } from './geometry.js'

const { sin, cos, PI, min, max, abs } = Math
const tau = 2 * PI
const tone = (rgb, k) => rgb.map(c => c * k)

// Keep the shafts together for the waterline survey. Shells and fittings
// share the wood's existing normal, sunlight, reflection and tidal-film passes.
function batch() {
  const p = [], uv = [], shade = [], index = [], seams = []
  function vertex(v, u, w, color) {
    const id = p.length / 3
    p.push(v.x, v.y, v.z)
    uv.push(u, w)
    shade.push(...color)
    return id
  }
  function strip(a, b, closed = true) {
    for (let i = 0; i < a.length - (closed ? 0 : 1); i++) {
      const j = (i + 1) % a.length
      index.push(a[i], a[j], b[j], a[i], b[j], b[i])
    }
  }
  function fan(rim, centre) {
    for (let i = 0; i < rim.length; i++) index.push(rim[i], rim[(i + 1) % rim.length], centre)
  }
  function finish() {
    const g = geometry(p, index, uv, shade)
    const normal = g.attributes.normal, v = new Vector3(), n = new Vector3()
    for (const [a, b] of seams) {
      n.fromBufferAttribute(normal, a).add(v.fromBufferAttribute(normal, b)).normalize()
      for (const i of [a, b]) normal.setXYZ(i, n.x, n.y, n.z)
    }
    return g
  }
  return { vertex, strip, fan, seams, finish }
}

// Positive depth follows the outside normal of the piling. The same frame
// sets the ledger, washer, missing bolt socket and individual barnacles.
function frame(post, a, y, reach) {
  const u = (post.top - y) / (post.top - post.base)
  const s = sin(a), c = cos(a)
  const x = post.x - post.dx * u + s * reach, z = post.z - post.dz * u + c * reach
  return (across, up, out) => new Vector3(x + c * across + s * out, y + up, z - s * across + c * out)
}

function relief(g, at, sides, rings, twist = 0, ribs = 0) {
  let rim
  for (const [r, depth, color] of rings) {
    const next = []
    for (let i = 0; i < sides; i++) {
      const a = twist + i * tau / sides
      const d = (i % 2 ? 1 - ribs : 1) * r
      const x = d * cos(a), y = d * sin(a)
      next.push(g.vertex(at(x, y, depth), x + depth * 0.31, y - depth * 0.42, color))
    }
    if (rim) g.strip(rim, next)
    rim = next
  }
  const [, depth, color] = rings.at(-1)
  g.fan(rim, g.vertex(at(0, 0, depth), depth * 0.31, -depth * 0.42, color))
}

const rust = [0.66, 0.20, 0.056], iron = [0.21, 0.117, 0.09], dark = [0.038, 0.022, 0.017]
function fastener(g, at, bolt, rotation) {
  if (bolt) {
    relief(g, at, 4, [[0.062, -0.031, iron], [0.062, 0.008, rust], [0.055, 0.012, iron]],
      PI * 0.25 + rotation)
    relief(g, at, 6, [[0.023, 0.010, dark], [0.023, 0.031, iron], [0.018, 0.035, rust]], rotation)
  } else {
    // Black recess and a raised, flaked ring left around a missing spike.
    relief(g, at, 10, [[0.031, -0.018, iron], [0.028, 0.007, rust],
      [0.017, 0.009, iron], [0.016, 0.004, dark]], rotation, 0.12)
  }
}

// A split remnant of the horizontal ledger, still caught by one bolt.
// Vary the break along the grain, leaving the fibres on top a little longer.
function ledger(g, at, random) {
  const profile = [[-0.062, -0.098], [-0.067, 0.085], [-0.053, 0.1],
    [0.005, 0.104], [0.059, 0.097], [0.066, 0.081], [0.068, -0.04],
    [0.057, -0.102], [0.006, -0.105]]
  const cuts = profile.map(([d, h]) => 0.32 + 0.1 * random() + h * 0.34 - abs(d))
  let row
  for (const u of [0, 0.13, 0.46, 0.79, 1]) {
    const next = profile.map(([d, h], i) => {
      const x = (1 - u) * (-0.21 + 0.08 * sin(i * 4)) + u * cuts[i]
      const value = 0.68 + h * 2.2 + 0.15 * sin(i * 7.2)
      return g.vertex(at(x, h - x * 0.16, d + 0.039), i / profile.length, u * 0.41,
        tone([1.12, 0.91, 0.82], value))
    })
    if (row) g.strip(row, next)
    if (u === 0) g.fan([...next].reverse(), g.vertex(at(-0.152, 0.024, 0.039), 0.5, -0.12, iron))
    row = next
  }
  g.fan(row, g.vertex(at(0.232, -0.037, 0.039), 0.5, 0.51, [0.53, 0.40, 0.29]))
}

function piling(post, wood, detail) {
  const { radius, base, top, broken, stub, yaw = 0 } = post
  const random = rng(post.seed)
  const phase = tau * random()
  const angle = (i) => yaw + (i - 0.5) * tau / 30
  const height = top - base
  const bolt = top - (stub ? 0.47 : broken ? 0.35 : 0.24)
  // Cut paired narrow shoulders on either side of deep, tapering checks.
  // The top of each longitudinal strip has a separate break height.
  const grain = []
  for (let i = 0; i < 30; i++) {
    const a = angle(i)
    const sound = 0.009 + 0.017 * random() ** 3
    const loss = broken
      ? 0.092 + 0.075 * cos(a - phase) + 0.081 * random() + 0.065 * random() ** 4
      : sound
    const split = i > 1 && i % 7 === 3
    const depth = split ? 0.092 + 0.081 * random() : 0
    const length = 0.27 + 0.95 * random()
    const shade = 0.78 + 0.32 * random()
    const width = split ? 0.028 + 0.022 * random() : 0
    if (split) grain.push({ a: a - width, loss, depth: 0, shade: 1.14, length })
    grain.push({ a, loss: loss + depth * 0.33, depth, length, shade })
    if (split) grain.push({ a: a + width, loss: loss * 0.87, depth: 0, shade: 0.96, length })
  }
  if (broken) {
    const least = min(...grain.map(p => p.loss))
    for (const p of grain) p.loss = min(0.31, (p.loss - least) * 1.3, 0.38 * height)
  }
  // Below the splash zone the shaft necks in around the high-wear band.
  // The live WOOD shader supplies the moving wet edge over this old stain.
  function width(a, y) {
    const waist = 0.062 * smooth(-0.65, -0.12, y) * smooth(0.35, 0.02, y)
    return radius * (1 - waist + 0.017 * cos(3 * a + phase + 0.51 * y)
      + 0.012 * sin(8 * a - phase) + 0.012 * sin(16 * a + 0.9 * y))
  }
  function check(column, y) {
    return column.depth * smooth(top - column.length, top - 0.06, y)
  }
  const rows = [base, -0.54, -0.22, -0.076, 0.046, 0.136, 0.225, 0.363,
    bolt - 0.192, bolt - 0.051, bolt + 0.012, top - 0.11].sort((a, b) => a - b)
  let prev
  for (const y0 of [...rows, top]) {
    if (y0 !== top && (y0 < base || y0 > top - (broken ? 0.335 : 0.056) ||
        prev && y0 - prev.y < 0.035)) continue
    const row = []
    for (let i = 0; i <= grain.length; i++) {
      const c = grain[i % grain.length]
      const a = c.a
      const y = y0 === top ? top - c.loss : y0
      const split = check(c, y)
      const w = max(radius * 0.834, width(a, y) - radius * split)
      const point = frame(post, a, y, w)(0, 0, 0)
      const tide = y + 0.041 * sin(5 * a + phase) + 0.019 * sin(13 * a)
      const lichen = smooth(0.30, 0.058, tide) * (0.7 + 0.24 * sin(6 * a + y))
      const salt = smooth(0.12, 0.51, tide)
      const rustLine = smooth(0.29, 0.05, abs(Math.atan2(sin(a - yaw), cos(a - yaw))))
        * smooth(bolt - 0.36, bolt, y) * smooth(bolt + 0.071, bolt - 0.01, y)
      const value = c.shade * (1 - split * 4.9) * (0.48 + 0.52 * salt)
      const color = tone([1.02 - 0.49 * lichen, 0.91 + 0.10 * lichen - 0.43 * rustLine,
        0.81 + 0.26 * salt - 0.30 * lichen - 0.58 * rustLine], value)
      const u = phase + (i === grain.length ? 2 : (a - angle(0)) / PI)
      row.push(wood.vertex(point, u - 0.116 * y, phase - 0.42 * y, color))
      if (y0 === top) c.point = point
    }
    if (prev) wood.strip(prev.row, row, false)
    wood.seams.push([row[0], row.at(-1)])
    prev = { row, y: y0 }
  }

  // Use a separate normal and end grain projection at the rim. Intact
  // posts keep a flat 77% radius seat beneath the pelican's webbed feet.
  const coreLoss = broken ? min(0.32, 0.40 * height) : 0
  let rim
  for (const r of [1, 0.815, 0.77, 0.58, 0.55, 0.34, 0.17]) {
    const row = grain.map(c => {
      const { a, depth } = c
      const loss = broken
        ? c.loss * r + coreLoss * (1 - r) + depth * r * (1 - r)
        : r > 0.77 ? 0.004 + depth * 0.035 : 0
      const knot = r < 0.77 ? 1 + 0.053 * cos(2 * a + phase) + 0.07 * sin(a - phase) : 1
      const v = r === 1 ? c.point : frame(post, a, top - loss, radius * r * knot)(0, 0, 0)
      const split = depth * smooth(0.21, 0.92, r)
      const value = (broken ? 0.44 + 0.64 * r : 1.19) *
        (1 - 4.9 * split) * (r === 0.58 || r === 0.17 ? 0.68 : 1)
      return wood.vertex(v, phase + 1.4 * v.x, phase + 1.4 * v.z,
        tone([1.05, 0.97, 1.08], value))
    })
    if (rim) wood.strip(rim, row)
    rim = row
  }
  const heart = frame(post, 0, top - coreLoss, 0)(0, 0, 0)
  wood.fan(rim, wood.vertex(heart, phase + 1.4 * heart.x, phase + 1.4 * heart.z,
    broken ? iron : [1.06, 0.91, 0.96]))

  const mount = width(yaw, bolt)
  if (stub) ledger(detail, frame(post, yaw, bolt, mount), random)
  fastener(detail, frame(post, yaw, bolt, mount + (stub ? 0.1 : 0)), stub || !broken, random() * 0.18)
  // Broken bands of acorn barnacles gather in small patches. Each cone
  // has a chalky lip, dark aperture and a broader stained basal plate.
  for (let patch = 0; patch < 6; patch++) {
    const centre = yaw + patch * 2.4 + random() * 0.66
    const level = -0.19 + 0.32 * random()
    for (let j = 0; j < 5; j++) {
      const a = centre + 0.17 * (j % 3 - 1) + 0.063 * random()
      const y = level + 0.036 * (j % 2) - 0.012 * j + 0.016 * random()
      if (y < base + 0.06 || y > top - (broken ? 0.37 : 0.095)) continue
      const cut = grain.find(c => c.depth && cos(c.a - a) > 0.991)
      if (cut && check(cut, y) > 0.02) continue
      const s = 0.007 + 0.014 * random()
      const reach = width(a, y)
      const bone = tone([1.76, 1.84, 1.95], 0.71 + 0.38 * random())
      relief(detail, frame(post, a, y, reach), 6, [
        [s, -0.009, [0.23, 0.28, 0.22]], [s * 0.63, s * 0.72, bone],
        [s * 0.36, s * 0.77, bone], [s * 0.27, s * 0.43, dark],
      ], random(), 0.14)
    }
  }
}

export function addPilings(env, posts) {
  const wood = batch(), detail = batch()
  for (const post of posts) piling(post, wood, detail)
  const material = env.material('ficus', ['WOOD', 'DOUBLE', 'LOCAL_COLOR', 'RANGE_FADE'])
  const shafts = env.add(wood.finish(), material)
  shafts.name = 'Weathered jetty pilings'
  const fittings = env.add(detail.finish(), material)
  fittings.name = 'Rusted bolts, broken ledger and barnacles'
  fittings.userData.waterContact = false
  return [shafts, fittings]
}
