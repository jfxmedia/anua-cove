import { bankSite } from './creek-site.js'
// Thin, folded blades for the strata between the large scans. Group by
// material, then let the normal spatial index cull each pass independently.
import * as T from 'three'
import { geometry } from './geometry.js'
import { trunk } from './collisions.js'
import { crossing, islandSurvey, land, rng, smooth } from './coast.js'
import { stands } from './island.js'
import { lianas } from './lianas.js'
import { todyStem, todyVine } from './tody-sites.js'

const { sin, cos, PI, abs, min, max } = Math
const turn = 2.399963
const batch = () => ({ p: [], uv: [], indices: [], tone: [], wind: [], hinge: [] })

function vertex(g, p, u, v, color, shade, strength, axis) {
  g.p.push(p.x, p.y, p.z)
  g.uv.push(u, v)
  g.tone.push(color[0] * shade, color[1] * shade, color[2] * shade)
  if (axis) {
    g.wind.push(strength)
    g.hinge.push(axis.x, axis.y, axis.z, axis.id)
  }
}
function finish(env, g, name, id, flags, cast = true, reach = 23, reflect = false) {
  if (!g.indices.length) return
  const geo = geometry(g.p, g.indices, g.uv, g.tone)
  if (g.wind.length) {
    geo.setAttribute('breeze', new T.Float32BufferAttribute(g.wind, 1))
    geo.setAttribute('hinge', new T.Float32BufferAttribute(g.hinge, 4))
  }
  const mesh = env.add(geo, env.material(id, flags), cast, reflect)
  mesh.name = name
  mesh.userData.foliageRange = reach
}

// Parallel transport around a curve keeps the cross-section continuous
// even where a hanging vine turns back upward. The bark repeats by length.
function cord(g, points, radius, color, axis, taper = 0.5) {
  // Longer spans over the raised banks add rings. Reserve five sides
  // for the thickest vines and keep thin stems triangular.
  const sides = axis || radius <= 0.017 ? 3 : radius < 0.028 ? 4 : 5
  const tangent = new T.Vector3(),
    lateral = new T.Vector3(1, 0, 0)
  const normal = new T.Vector3(),
    p = new T.Vector3()
  let distance = 0
  for (let i = 0; i < points.length; i++) {
    const a = points[i],
      t = i / (points.length - 1)
    tangent.subVectors(points[min(i + 1, points.length - 1)], points[max(0, i - 1)]).normalize()
    if (abs(lateral.dot(tangent)) > 0.99) lateral.set(0, 0, 1)
    normal.crossVectors(tangent, lateral).normalize()
    lateral.crossVectors(normal, tangent)
    if (i) distance += a.distanceTo(points[i - 1])
    const r = radius * (1 - t * taper)
    const base = g.p.length / 3
    for (let j = 0; j < sides; j++) {
      const angle = (j * 2 * PI) / sides
      p.copy(a)
        .addScaledVector(lateral, cos(angle) * r)
        .addScaledVector(normal, sin(angle) * r)
      vertex(
        g,
        p,
        0.11 + (0.46 * j) / sides,
        distance * 1.7,
        color,
        0.79 + 0.19 * t + 0.1 * cos(angle),
        0,
        axis,
      )
      if (i) {
        const k = base + j,
          n = base + ((j + 1) % sides)
        g.indices.push(k - sides, n - sides, n, n, k, k - sides)
      }
    }
  }
  return sides
}

export function thicketLayer(env, random) {
  const understory = batch(),
    palms = batch(),
    sprouts = batch(),
    stems = batch()
  const brush = env.brush
  function pivot(p, softness = 1) {
    return { x: p.x, y: p.y, z: p.z, id: brush?.register(p.x, p.y, p.z, softness) ?? 0 }
  }
  function site(axis, p, r) {
    if (axis.id) brush.sample(axis.id, p.x, p.y, p.z, r)
  }
  // Heart-shaped climbers, lanceolate shoots and split understory palms.
  // A central fold on larger leaves catches narrow streaks of sunlight.
  function blade(start, axis, a, length, width, rise, arch, kind, tone, juvenile = false) {
    const palm = kind === 3,
      heart = kind === 1
    const g = palm ? palms : juvenile ? sprouts : understory
    // Extra silhouette samples on the leaves you can inspect at eye level.
    const close =
      !juvenile &&
      length > 0.24 &&
      (abs(start.x - crossing(start.z)) < 1.81 || (start.z > 51 && abs(start.x) < 2.3))
    const sections = close ? (palm ? 10 : 9) : palm ? 7 : heart || length > 0.45 ? 6 : juvenile ? 4 : 5
    const cols = close || palm || length > 0.5 || heart ? 2 : 1
    const curl = (random() - 0.5) * 0.35,
      twist = (random() - 0.5) * 1.35
    const color =
      kind === 0
        ? [1.1, 0.97, 0.81]
        : heart
          ? [0.97, 1.18, 0.92]
          : palm
            ? [0.79, 1.09, 0.84]
            : [0.79, 1.03, 0.95]
    const c = cos(a),
      s = sin(a),
      p = new T.Vector3()
    const step = cols + 1
    // A short vascular connection joins the sinus to the shoot. The
    // climber blade curls down from that joint, with two rounded ears.
    // P. hederaceum has a long free petiole. Allocate it from the
    // original reach so the climbing shoot stays clear of the tread.
    const petiole = heart ? min(0.5, max(0.38, 0.065 / length)) : 0
    const jointLift = petiole * length * 0.38
    if (petiole) {
      const k = g.p.length / 3
      for (let end = 0; end <= 1; end++) {
        for (const sign of [-1, 1]) {
          const side = sign * min(0.005, 0.0024 + length * 0.006)
          p.set(
            start.x + end * c * length * petiole - side * s,
            start.y + end * jointLift,
            start.z + end * s * length * petiole + side * c,
          )
          vertex(g, p, 0.25 + sign * 0.001, 0.021 + end * 0.12, color, 0.81 * tone, 0, axis)
        }
      }
      g.indices.push(k, k + 1, k + 3, k, k + 3, k + 2)
      todyStem(env, axis, g.p, k, length)
    }
    for (let i = 0; i <= sections; i++) {
      const t = (0.54 * i) / sections + 0.46 * (0.5 - 0.5 * cos((PI * i) / sections))
      const l = length * (petiole + (1 - petiole) * t)
      const alt = start.y + rise * t + jointLift * (1 - t) + arch * 4 * t * (1 - t)
      const slope = (rise - jointLift + arch * 4 * (1 - 2 * t)) / (length * (1 - petiole))
      const upright = 1 / Math.sqrt(1 + slope * slope)
      const w =
        width *
        (palm
          ? 0.91 + 0.09 * sin(PI * t)
          : heart
            ? (0.89 + 0.91 * sin(PI * t) ** 0.56) * (1 - t) ** 1.18 * 1.07
            : sin(PI * t) ** (kind === 0 ? 0.74 : 0.55) * (0.96 + 0.12 * t) * (1 - 0.19 * t ** 5))
      const offset = curl * l * t
      if (i && (i === sections || i === 2 || palm)) {
        p.set(start.x + c * l - s * offset, alt, start.z + s * l + c * offset)
        site(axis, p, min(0.137, 0.022 + w * 0.74))
      }
      const pointed = !palm && (i === sections || (!i && !heart && !close))
      for (let j = 0; j <= (pointed ? 0 : cols); j++) {
        const u = pointed ? 0 : (2 * j) / cols - 1,
          side =
            u * max(close ? 0.004 : 0.0006, w) * (1 + 0.038 * sin(14 * t + a + u) + 0.05 * curl * u) +
            offset
        const rib = l - (heart ? 0.37 * abs(u) * w * (1 - t) ** 6 : 0)
        const pleat = palm
          ? 0.16 * sin(t * 9 + a + u) + 0.06 - 0.39 * t
          : -0.23 + 0.095 * sin(14 * t + u + a)
        // Fold around the tangent, even on the steep emerging blades.
        const fold =
          (abs(u) * pleat * w + w * twist * t * u + (heart ? 0.095 * w * abs(u) * (1 - t) : 0)) * upright
        const run = rib - fold * slope
        p.set(start.x + c * run - s * side, alt + fold, start.z + s * run + c * side)
        const U = palm
          ? ((curl > 0 ? 1 : 0) + 0.5 + 0.493 * u) * 0.5
          : ((kind % 2) + 0.5 + 0.475 * u) * 0.5
        const V = palm ? 0.002 + 0.996 * t : ((kind >> 1) + 0.025 + 0.95 * t) * 0.5
        const k = g.p.length / 3
        vertex(
          g,
          p,
          U,
          V,
          color,
          tone * (0.56 + 0.49 * t + 0.075 * u),
          min(1, length * 1.9) * t * t,
          axis,
        )
        // Use one midrib vertex at pointed ends instead of slivers.
        if (i && pointed) {
          for (let edge = 0; edge < cols; edge++) g.indices.push(k, k - step + edge + 1, k - step + edge)
        } else if (i && j) {
          if (i === 1 && !heart && !palm && !close) g.indices.push(k - j - 1, k - 1, k)
          else g.indices.push(k - step - 1, k - 1, k, k, k - step, k - step - 1)
        }
      }
    }
  }
  return {
    blade, pivot, site,
    stem: (points, radius, color, axis, taper) => cord(stems, points, radius, color, axis, taper),
    finish({ name, reflect = false } = {}) {
      const flags = ['FOLIAGE', 'LOCAL_COLOR', 'DOUBLE', 'BLADE', 'FLEX']
      finish(env, understory, name ? name + ' leaves' : 'Understory and climbing leaves',
        'blade', flags, true, 23, reflect)
      finish(env, sprouts, name ? name + ' seedlings' : 'Forest seedlings', 'blade', flags, false, 13)
      const flex = ['FOLIAGE', 'LOCAL_COLOR', 'DOUBLE', 'FLEX']
      finish(env, palms, 'Understory palms', 'parlor', flex, true, 27)
      finish(env, stems, (name ?? 'Sapling') + ' stems', 'blade', [...flex, 'STALK'], false)
    },
  }
}

export function thicket(env, hosts, shoots, climbers = [], options) {
  const random = rng(482102)
  const { blade, pivot, site, stem, finish: finishLayer } = thicketLayer(env, random)
  const ropes = batch()
  const stats = { saplings: 0, seedlings: 0, palms: 0 }
  function shoot(seedX, seedZ, height, kind, soil) {
    const bed = shoots ? land(seedX, seedZ) : islandSurvey(seedX, seedZ),
      edge = abs(seedX - crossing(seedZ))
    if (bed < 0.51 || (seedZ < 16 && abs(seedX) < 16) || (seedZ < 23 && seedX > 2 && seedX < 12 && bed < 0.67)) return
    // Reserve an irregular clear tread, including room for a turning camera.
    if (!shoots && edge < 0.61 + 0.16 * sin(seedZ * 1.5) + 0.48 * height) return
    const [x, z] = bankSite(seedX, seedZ, 0.16 + 0.19 * height)
    // Supplementary shoots can have a surveyed triangle on steep ground.
    const y = soil != null && seedX === x && seedZ === z ? soil : land(x, z)
    const root = new T.Vector3(x, y - 0.023, z)
    const a = random() * 2 * PI
    const tone = 0.74 + 0.72 * random()
    if (kind === 3) {
      stats.palms++
      // Chamaedorea grows a single slender cane. Keep the wider collision
      // envelope around the stiff leaf bases and the original root position.
      const radius = min(0.098, 0.033 + 0.031 * height)
      const stem = trunk(x, z, 0, 0, radius, y + min(0.94, height * 0.69), 'palm')
      // The collision envelope ends at the stiff leaf bases. A crossing
      // must still clear the full palm, including the crown.
      stem.crossingTop = y + height
      stem.clearance = 0.115 + 0.14 * smooth(0.68, 1.46, height)
      env.colliders.push(stem)
      // Taller palms add stem between leaf scars instead of growing
      // metre-long leaflets. Keep the stationary cane in the woody batch.
      const cane = min(2, max(0.076, height - min(0.51, height * 0.68)))
      const top = root.clone()
      top.y += cane
      cord(ropes, [root, top], min(0.009, 0.004 + 0.004 * height), [0.93, 1.34, 0.61], null, 0.16)
      for (let i = 0; i < 6; i++) {
        const opening = i / 5,
          len = min(0.53, height * 0.68) * (0.88 + random() * 0.24)
        const collar = top.clone()
        collar.y -= min(0.115, cane * 0.36) * opening
        blade(
          collar,
          pivot(collar, 0.79),
          a + turn * i,
          len * (0.36 + 0.55 * opening),
          len * (0.22 + 0.07 * random()),
          len * (0.94 - 1.04 * opening),
          len * (0.09 + 0.15 * opening),
          3,
          tone * (1.2 - 0.53 * opening),
        )
      }
      return
    }
    const small = height < 0.44
    if (small) stats.seedlings++
    else stats.saplings++
    // Ginger shoots carry narrow leaves in two ranks. Keep a longer
    // blade and spiral arrangement for the broad woodland shoots.
    if (kind === 0) height = min(height, 2)
    const axis = pivot(root, small ? 1.16 : 0.73)
    const nodes = [root]
    const lean = 0.11 + 0.22 * random()
    const count = small ? 4 : height > 1.3 ? 9 : 6
    const b = a + 1.61
    if (!small) {
      for (let i = 1; i <= 3; i++) {
        const t = i / 3
        const node = root
          .clone()
          .add(new T.Vector3(cos(b) * lean * t * t, t, sin(b) * lean * t * t).multiplyScalar(height))
        nodes.push(node)
        site(axis, node, 0.043)
      }
      stem(nodes, 0.007 + 0.006 * height, [0.62, 0.78, 0.37], axis, 0.57)
    }
    for (let i = 0; i < count; i++) {
      const f = i / (count - 1),
        t = small ? 0 : 1.02 + f * 1.98
      const node = small ? root : nodes[Math.floor(t)].clone().lerp(nodes[Math.ceil(t)], t % 1)
      const size = (small ? height : min(kind === 0 ? 0.37 : 0.74, height * 0.58))
      const len = size * (0.75 + 0.44 * random()) * (1 - 0.36 * f)
      const w = kind === 0 ? min(0.041, len * (0.083 + 0.048 * random())) : len * (0.19 + 0.09 * random())
      const up = small ? height * (0.18 + 0.94 * f) : len * (-0.53 + 0.88 * f)
      blade(
        node,
        axis,
        a + (kind === 0 ? PI * i + 0.23 * (random() - 0.5) : turn * i + random() * 0.46),
        len,
        w,
        up,
        len * (0.11 + 0.21 * random()),
        kind,
        tone * (0.76 + 0.34 * f),
        small,
      )
    }
  }
  for (const [x, z, h, kind, soil] of shoots ?? colonies()) shoot(x, z, h, kind, soil)
  const vines = lianas(hosts, {
    blade,
    pivot,
    shoot(line, axis) {
      for (const p of line.slice(1)) site(axis, p, 0.045)
      stem(line, 0.012, [0.72, 0.85, 0.38], axis, 0.77)
    },
    wood(points, radius, color, taper) {
      const sides = cord(ropes, points, radius, color, null, taper)
      todyVine(env, ropes.p, points.length, sides, radius, taper)
    },
  })
  finishLayer(options)
  finish(env, ropes, 'Woody lianas', 'bark', ['LOCAL_COLOR', 'DOUBLE', 'BARK'])
  if (climbers.length) {
    const vines = batch()
    for (const line of climbers) {
      cord(vines, line, 0.024, [0.54, 0.86, 0.34], null, 0.24)
      for (let i = 1; i < line.length - 1; i += 2) {
        const point = line[i],
          base = line[i - 1].clone().lerp(point, 0.34),
          tip = point.clone().lerp(base, 0.39)
        tip.x += 0.052 * sin(i + point.z)
        tip.z += 0.043 * cos(i + point.x)
        cord(vines, [point, tip, base], 0.011, [0.79, 0.68, 0.39], null, 0.6)
      }
    }
    finish(
      env,
      vines,
      'Monstera stems and clasping roots',
      'bark',
      ['LOCAL_COLOR', 'DOUBLE', 'BARK'],
      true,
      30,
    )
  }
  return { ...stats, ...vines }
}

// Dense patches give way to pockets of seedlings, with taller edge plants
// along the back-light at the bends. An independent stream preserves all
// original tree and banana placements when adding a new bed.
function* colonies() {
  const rand = rng(923741)
  const skirts = [
    [-2.9, 17, 2.3, 4, 0.84],
    [2.6, 19.4, 1.9, 3.8, 1.37],
    [-3.6, 21, 3.3, 2.4, 1.13],
    [1.5, 25.5, 2.8, 4, 1.32],
    [-4.3, 28, 3.3, 5, 1.6],
    [3.8, 32.8, 2.4, 4.3, 1.47],
    [-4, 36.4, 3, 3.6, 1.29],
    [2.6, 40.8, 3, 4.2, 1.64],
    [-8, 44, 4, 4.5, 1.45],
    [-0.24, 46.3, 2.7, 4.7, 1.21],
    [-6, 50.6, 4, 3.9, 1.54],
    [5, 51, 3.2, 4.5, 1.35],
    [-3.8, 54.3, 4, 3.2, 1.44],
    [5, 55.1, 4.2, 3.4, 1.19],
    [-24, 28, 6.5, 7, 1.35],
    [-12, 40, 7, 5, 1.15],
    [15, 43, 6, 6, 1.34],
    [23, 22, 8, 5, 1.21],
  ]
  const beds = stands.map(([x, z, rx, rz, angle, , cover]) => [
    x,
    z,
    rx * 1.22,
    rz * 1.32,
    1,
    angle,
    cover,
  ])
  for (const [cx, cz, rx, rz, scale, angle = 0, cover = 27] of [...beds, ...skirts]) {
    const c = cos(angle),
      s = sin(angle)
    for (let i = 0; i < cover; i++) {
      const a = rand() * 2 * PI,
        d = Math.sqrt(rand())
      const u = d * rx * cos(a),
        v = d * rz * sin(a)
      const x = cx + c * u - s * v,
        z = cz + s * u + c * v
      const h = (0.55 + rand() ** 1.52 * 1.55) * scale * (0.81 + 0.26 * smooth(0.25, 0.84, d))
      const kind = rand() < 0.19 ? 3 : rand() < 0.54 ? 0 : 2
      yield [x, z, h, kind]
      const n = 2 + Math.floor(3 * rand())
      for (let j = 0; j < n; j++) {
        const b = a + j * turn,
          r = 0.24 + rand() * 0.93
        const juvenile = rand() < 0.61
        yield [
          x + r * cos(b),
          z + r * sin(b),
          juvenile ? 0.12 + 0.29 * rand() : h * (0.48 + 0.46 * rand()),
          juvenile ? (i % 2) * 2 : kind,
        ]
      }
    }
  }
  // Sprays hug the outside of the turns, leaving bare soil opposite.
  for (let i = 0; i < 248; i++) {
    const z = 16 + rand() * 40
    const side = sin(z * 0.79) + 0.68 * cos(z * 1.7) > 0 ? 1 : -1
    const x = crossing(z) + side * (0.82 + rand() ** 2 * 1.47)
    yield [x, z, 0.19 + rand() ** 1.8 * 1.04, i % 3 === 0 ? 2 : 0]
  }
}
