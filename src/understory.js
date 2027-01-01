import { bankSite } from './creek-site.js'
import { grassTile, swardUV } from './trail-plants.js'
import { rockShape } from './rock-shape.js'
import { seaGrapes } from './tree-sites.js'
import { section, head, channelWeight } from './spring-layout.js'
import * as T from 'three'
import { geometry } from './geometry.js'
import { bindLeaves } from './leaf-surface.js'
import { crossing, inlandShift, forestSurvey, land, rng, clamp, smooth, trail, verge, station } from './coast.js'
import { rootBeds, wrack, hummocks, specimens, vineBeds, flowers } from './garden.js'
const { sin, cos, PI, max, min, abs, exp, sqrt } = Math,
  tau = 2 * PI
const empty = () => ({ P: [], I: [], U: [], C: [], F: [], H: [] })
function cell(table, x, z, span = 16) {
  const key = Math.floor((x + span / 2) / span) + ':' + Math.floor((z - 2) / span)
  if (!table.has(key)) table.set(key, empty())
  return table.get(key)
}
function place(env, table, id, label, flags, cast = true, mirror = false) {
  const material = env.material(id, flags)
  for (const b of table.values()) {
    const geo = geometry(b.P, b.I, b.U, b.C)
    if (b.F.length) {
      geo.setAttribute('breeze', new T.Float32BufferAttribute(b.F, 1))
      geo.setAttribute('hinge', new T.Float32BufferAttribute(b.H, 4))
      if (b.leaves) bindLeaves(env, geo, b.leaves)
    }
    const mesh = env.add(geo, material, cast, mirror)
    mesh.name = label
  }
}
// Bend the elongated scans over the relief instead of balancing them
// on their bounding boxes. Roots emerge just above the trail surface.
export function floorDetails(env, roots) {
  const rand = rng(6244)
  for (const [kind, spots] of roots
    ? [['roots', roots]]
    : [
        ['roots', rootBeds],
        ['stick', wrack],
        ['chip', []],
      ]) {
    const all = new Map()
    function stamp(index, x, z, yaw, size) {
      const q = env.meshes[kind + index],
        b = cell(all, x, z, 12)
      const off = b.P.length / 3,
        c = cos(yaw) * size,
        s = sin(yaw) * size
      const { position: p, uv } = q.attributes
      const tone = 0.63 + rand() * 0.49
      const scale = kind === 'roots' ? 0.66 : kind === 'chip' ? 0.78 : 0.83
      const burial = kind === 'roots' ? 0.009 : kind === 'stick' ? 0.012 : 0.001
      for (let i = 0; i < p.count; i++) {
        const X = x + c * p.getX(i) + s * p.getZ(i),
          Z = z - s * p.getX(i) + c * p.getZ(i)
        const y = land(X, Z) + size * (p.getY(i) * scale + burial)
        b.P.push(X, y, Z)
        b.U.push(uv.getX(i), uv.getY(i))
        b.C.push(tone * 0.94, tone * 0.98, tone * 0.91)
      }
      for (const i of q.index.array) b.I.push(off + i)
      if (!roots) env.swash.brush(x, z, 0.16 * size, 0.41 * size, yaw, 0.51)
    }
    for (const spot of spots) stamp(...spot)
    if (kind === 'chip')
      for (let i = 0; i < (env.compact ? 56 : 105); i++) {
        const z = inlandShift + 5.66 + rand() * 11.6,
          x = station(z) + (rand() - 0.5) * (rand() < 0.74 ? 3.96 : 9.7)
        if (verge(x, z) < -0.23 && rand() < 0.74) continue
        stamp(i % 7 === 1 ? 1 : 0, x, z, rand() * tau, 0.17 + rand() ** 2 * 0.64)
      }
    place(
      env,
      all,
      kind,
      kind === 'roots' ? 'Exposed roots' : kind === 'chip' ? 'Bark curls' : 'Stranded wood',
      ['DOUBLE', 'LOCAL_COLOR', kind === 'roots' ? 'ROOTS' : 'WOOD'],
      kind !== 'chip',
    )
  }
  if (roots) return
  for (const [i, [x, z, span]] of hummocks.entries()) {
    const id = i % 3 === 1 ? 1 : 0,
      s = span / (id ? 3.27 : 2.12),
      h = land(x, z)
    const a = rand() * tau
    env.batch(
      'moss' + id,
      env.material('moss', ['DOUBLE', 'MOSS']),
      x,
      h - s * 0.14,
      z,
      s,
      s,
      s,
      a,
      [0.71, 0.98, 0.79],
      true,
      false,
    )
    env.swash.brush(x, z, span * 0.54, span * 0.51, a, 0.84)
    if (span > 0.51)
      env.colliders.push({
        x,
        z,
        rx: span * 0.423,
        rz: span * 0.46,
        top: h + 0.4 * span,
        a,
        kind: 'rock',
        shape: rockShape(env.meshes['moss' + id], x, h - s * 0.14, z, s, a),
      })
  }
  for (const [x, z, r, count] of flowers) {
    for (let j = 0; j < count; j++) {
      const ang = rand() * tau,
        d = sqrt(rand()) * r,
        X = x + cos(ang) * d,
        Z = z + sin(ang) * d
      const s = 0.57 + rand() * 0.61,
        id = j % 3,
        a = rand() * tau
      if ((env.compact && j > 8) || land(X, Z) < head(Z) + 0.058) continue
      env.batch(
        'bloom' + id,
        env.material('bloom', ['FOLIAGE', 'DOUBLE', 'SOFT', 'BLOOM']),
        X,
        land(X, Z) - 0.012,
        Z,
        s,
        s,
        s,
        a,
        [0.74, 0.8, 0.69],
        true,
        false,
      )
      env.swash.brush(X, Z, s * 0.09, s * 0.083, a, 0.45)
    }
  }
}
export function rosettes(env, tips) {
  const batches = new Map(),
    stalks = new Map()
  const rand = rng(1504)
  function stalk(x, y, z, ex, ey, ez, r, curve, id = 0) {
    const g = cell(stalks, x, z),
      o = g.P.length / 3
    const n = Math.abs(ey - y) < 0.46 ? 2 : 4
    for (let i = 0; i <= n; i++) {
      const t = i / n,
        d = t * (1 + curve * (1 - t))
      const b = r * (1 - 0.52 * t)
      for (let j = 0; j < 4; j++) {
        const angle = (j * PI) / 2,
          k = o + 4 * i + j
        g.P.push(x + (ex - x) * d + b * cos(angle), y + (ey - y) * t, z + (ez - z) * d + b * sin(angle))
        g.U.push(0.25, 0.007 + t * 0.006)
        g.C.push(0.32 + 0.25 * t, 0.54 + 0.3 * t, 0.23 + 0.25 * t)
        g.F.push(0.1 * t)
        g.H.push(x, y, z, id)
        if (id && j === 0 && i > 0)
          env.brush.sample(id, x + (ex - x) * d, y + (ey - y) * t, z + (ez - z) * d, r + 0.025)
        if (i) {
          const l = j === 3 ? k - 3 : k + 1
          g.I.push(k - 4, k, l, l, l - 4, k - 4)
        }
      }
    }
  }
  function leaf(type, x, y, z, angle, len, width, rise, arch, shade, near, tip = false, id = 0) {
    const dying = type === 3,
      runner = type === 2
    const A = cos(angle),
      B = sin(angle),
      g = cell(batches, x, z)
    const curl = rand() - 0.5,
      lean = (rand() - 0.5) * 0.72
    const originalSteps = near
      ? env.compact
        ? 12
        : 20
      : dying
        ? env.compact
          ? 5
          : 7
        : runner
          ? env.compact
            ? 6
            : 9
          : 7
    // Keep specimen silhouettes and the wet tips at their full resolution.
    // A short runner or fallen leaf needs only a midrib and two edges.
    const originalSpans = near ? (env.compact ? 6 : 10) : dying || runner ? (env.compact ? 2 : 4) : 4
    const light = !near && (dying || runner || len < 0.51)
    const spans = light ? (runner || type === 1 ? 4 : 2) : originalSpans
    const steps = light ? (dying ? 4 : 5) : originalSteps
    const begin = g.P.length / 3
    if (id) {
      const blades = g.leaves ??= []
      blades.push({ id, type, begin, steps, spans })
    }
    const lift = dying ? 0.006 : 0,
      wind = dying ? 0.026 : runner ? 0.19 : 1
    const hue = dying
      ? [0.79 + rand() * 0.43, 0.75 + rand() * 0.62, 0.82 + rand() * 0.49]
      : [rand() * 0.52 + 0.58, rand() * 0.31 + 0.79, rand() * 0.35 + 0.68]
    const root = env.brush?.hinges[id]?.pivot
    for (let j = 0; j <= steps; j++) {
      const f = j / steps
      // Taro petioles meet the underside inside the blade. Reserve a
      // complete row behind the insertion, including the small rear sinus.
      const origin = type === 1 ? max(1, Math.round(steps * 0.14)) : 0
      const t = type === 1 ? (j - origin) / (steps - origin) : f
      const phi = sin(t * PI)
      const half =
        width *
        (type === 1
          ? (0.53 + 1.23 * sin(f * PI) ** 0.68) * (1 - f) ** 0.78
          : type === 2
            ? sin(f * PI * 0.82) ** 0.61 * (0.68 + 0.61 * f)
            : phi ** 0.74 * (1.12 - 0.25 * f))
      for (let b = 0; b <= spans; b++) {
        const u = (b / spans) * 2 - 1,
          w = abs(u),
          k = begin + j * (spans + 1) + b
        const lobe = type === 1 ? -0.133 * len * sin(w * PI * 0.76) * (1 - f) ** 6 : 0
        const cleft = runner ? -len * (0.19 * (1 - w) ** 4 + 0.105 * w ** 4) * f ** 5 : 0
        const reach = (type === 1 && t < 0 ? t * 0.45 : t) * len + lobe + cleft
        const a =
          u *
            max(0.0008, half) *
            (1 + 0.042 * sin(f * 31 + curl * 4 + u) + 0.13 * curl * sin(f * 14 + u * 5)) +
          curl * len * 0.16 * t * t
        const X = x + A * reach - B * a,
          Z = z + B * reach + A * a
        const scallop = sin(f * 28 + 3 * u + 9 * curl) + 0.42 * sin(f * 61 + 9 * u + angle)
        const cup =
          type === 1
            ? 0.39 - 0.71 * w * w + 0.09 * scallop
            : runner
              ? 0.39 - 0.24 * w + 0.078 * scallop
              : 0.17 - 0.44 * w * w + 0.092 * scallop
        const flap = half * (w * cup + lean * u * f)
        const Y = dying
          ? land(X, Z) + lift + arch * phi + flap * 0.59 + rise * f
          : y + rise * t + arch * phi + flap
        g.P.push(X, Y, Z)
        g.U.push(
          ((type % 2) + 0.019 + (0.962 * b) / spans) * 0.5,
          ((type >> 1) + 0.019 + 0.962 * f) * 0.5,
        )
        g.F.push(wind * (0.1 + 0.9 * abs(t)))
        g.H.push(root?.x ?? x, root?.y ?? y, root?.z ?? z, id)
        if (id && b === spans / 2 && (j % 2 === 0 || j === steps))
          env.brush.sample(id, X, Y, Z, min(0.15, 0.026 + half * 0.76))
        const c =
          shade *
          (0.56 + 0.44 * smooth(0, 0.6, f)) *
          (0.98 + 0.05 * (light && spans === 4 && b % 2 ? 0.5 : rand()))
        g.C.push(c * hue[0], c * hue[1], c * hue[2])
        if (b * j) g.I.push(k - spans - 2, k - 1, k, k, k - spans - 1, k - spans - 2)
        if (tip && j === steps && b === spans / 2)
          tips.push({ x: X, y: Y, z: Z, id, wind, floor: land(X, Z) })
      }
    }
    // The original scatter stream includes a tone sample per vertex.
    // Advance it to keep every subsequent plant in its authored position.
    for (let i = (steps + 1) * (spans + 1); i < (originalSteps + 1) * (originalSpans + 1); i++) rand()
  }
  function rosette(type, seedX, seedZ, S, start, extent, feature) {
    const [x, z] = bankSite(seedX, seedZ, 0.15 + S * 0.21)
    const y = land(x, z) - 0.028,
      count = type === 1 ? 7 : 10
    env.swash.brush(x, z, 0.48 * S, 0.48 * S, 0, 0.69)
    for (let i = 0; i < count; i++) {
      const f = i / (count - 1),
        a = start + i * (type === 0 ? PI + 0.064 : 2.39996) + (i ? rand() * 0.31 : 0)
      // Ginger sheaths overlap in a narrow pseudostem with alternating
      // short-stalked blades. The taro fans out on individual petioles.
      const ginger = type === 0
      const len =
        S * (ginger ? 0.36 : 0.57) * (0.96 - 0.41 * f + 0.16 * rand()) * (i === 0 ? extent : 1)
      const w = S * (ginger ? 0.037 : 0.203) * (0.67 + rand() * 0.37)
      const d = S * (ginger ? 0.023 : 0.39) * (1 - f * 0.72)
      const jitter = rand()
      const alt = S * (ginger ? 0.36 + 0.61 * f + 0.046 * jitter : 1.16 * (0.56 + 0.21 * jitter + 0.37 * f))
      const X = x + d * cos(a),
        Z = z + d * sin(a)
      const h = y + alt
      const id = env.brush?.register(x, y, z) ?? 0
      stalk(x, y, z, X, h, Z, S * (ginger ? 0.009 : 0.014), -0.39, id)
      const rise = S * ((ginger ? -0.12 : -0.26) + f * (ginger ? 0.36 : 0.71) + rand() * 0.096)
      const dy = max(land(X + cos(a) * len, Z + sin(a) * len) + 0.12 - h, rise)
      leaf(
        type,
        X,
        h,
        Z,
        a,
        len,
        w,
        dy,
        S * (0.081 + 0.059 * rand()) * (ginger ? 0.51 : 1),
        0.72 + 0.49 * rand(),
        feature,
        feature && (i < 4 || i === 6),
        id,
      )
    }
  }
  for (const item of specimens) rosette(...item, true)
  for (let i = 0; i < 158; i++) {
    const x = rand() * 29 - 14.5,
      z = trail(x) + rand() * 10 - 0.32
    const s = 0.36 + rand() * 0.75
    if (verge(x, z) < 0.96 || forestSurvey(x, z) < 0.47 || (env.compact && i > 84)) continue
    rosette(i % 3 === 0 ? 1 : 0, x, z, s, rand() * tau, 1, false)
  }
  // Shaded hollows have low, broad rosettes. The open verge carries
  // clumps of ginger, little seedlings and pockets of curled litter.
  const floorRand = rng(56021)
  for (let i = 0; i < 145; i++) {
    const z = 22 + 34 * floorRand(),
      side = i % 2 ? 1 : -1
    const x = crossing(z) + side * (1.1 + 4.7 * floorRand())
    const scale = 0.34 + 0.83 * floorRand()
    if (forestSurvey(x, z) < 0.54) continue
    rosette(i % 3 ? 0 : 1, x, z, scale, side > 0 ? PI : 0, 1, false)
    for (let k = 0; k < 5; k++) {
      const X = x + (floorRand() - 0.5) * 2,
        Z = z + floorRand() - 0.5
      const l = 0.09 + 0.2 * floorRand()
      leaf(3, X, land(X, Z), Z, floorRand() * tau, l, 0.21 * l, 0.006, 0.018, 0.92, false)
    }
  }
  // Trailing vines follow the relief. Each alternating leaf turns outwards.
  function runners(cx, cz, rx, rz, count, random, strand = false) {
    for (let i = 0; i < count; i++) {
      let a = random() * tau,
        d = sqrt(random()),
        x = cx + cos(a) * rx * d,
        z = cz + sin(a) * rz * d
      if (env.compact && i > 13) continue
      const scale = 0.53 + 0.72 * random()
      for (let n = 0; n < 5; n++) {
        a += (random() - 0.5) * 1.28
        if (verge(x, z) < -0.24 || land(x, z) < (strand ? 0.48 : 0.33)) break
        const y = land(x, z) + 0.013,
          l = scale * (0.09 + random() * 0.092),
          b = a + (n % 2 ? 1 : -1) * 1.02
        const h = land(x + l * cos(b), z + l * sin(b)) - y + scale * (0.06 + 0.06 * random())
        leaf(2, x, y, z, b, l, l * 0.49, h, 0.039, 0.9 + 0.49 * random(), false)
        const X = x + 0.085 * cos(a),
          Z = z + 0.085 * sin(a)
        stalk(x, y - 0.012, z, X, land(X, Z) + 0.013, Z, 0.0029, 0)
        if (!strand && n % 3 === 0) env.swash.brush(x, z, 0.152, 0.144, a, 0.51)
        x = X
        z = Z
      }
    }
  }
  for (const bed of vineBeds) runners(...bed, rand)
  // Curl individual fallen blades up from the soil. Accumulate them
  // against banks and around roots, leaving the tread comparatively bare.
  for (let i = 0; i < 1450; i++) {
    let z = inlandShift + 5.5 + rand() * 12.6,
      x = station(z) + (rand() - 0.5) * (i % 3 ? 5.5 : 27)
    if (i < 160) {
      const w = wrack[(rand() * wrack.length) | 0]
      x = w[1] + (rand() - 0.5) * 1.91
      z = w[2] + (rand() - 0.5) * 0.86
    }
    const l = 0.037 + rand() ** 1.97 * 0.227
    if (
      (verge(x, z) < -0.27 && rand() < 0.77) ||
      forestSurvey(x, z) < 0.29 ||
      (env.compact && abs(x) > 3 && i % 2)
    )
      continue
    leaf(
      3,
      x,
      land(x, z),
      z,
      rand() * tau,
      l,
      l * (0.118 + 0.143 * rand()),
      0.015 * rand(),
      0.008 + rand() * 0.026,
      0.65 + 0.56 * rand(),
      false,
    )
  }
  // Leaves accumulate against the inside of bends, and in little
  // clusters at the back of the beach. Keep the main tread open.
  for (let i = 0; i < 136; i++) {
    const a = rand() * tau,
      f = rand()
    const z = i < 67 ? 1.2 + rand() * 12.4 : 4.67 + rand() * 6.65
    const x =
      i < 67
        ? section(z) + (sin(z * 1.04) > 0.0 ? -section(z, 2) : section(z, 3)) * (1.01 + 0.35 * f)
        : rand() * 22 - 11
    const y = land(x, z)
    if (y < head(z) + 0.018 || y > 0.78 || abs(x) < 0.86) continue
    const len = 0.053 + 0.137 * rand()
    leaf(
      3,
      x,
      y,
      z,
      a,
      len,
      len * (0.12 + 0.16 * rand()),
      0.006,
      0.007 + 0.009 * rand(),
      0.76 + 0.4 * rand(),
      false,
    )
  }
  // Edges of the side clearings: narrow bands of seedlings turn
  // toward the light, leaf litter gathers around the parent clumps.
  for (const [cx, cz, dir] of [
    [-28, 6, 3.3],
    [-20, 14, 1.4],
    [-30, 21, 2.4],
    [-22, 20, 0.5],
    [-13, 26, -0.8],
    [-28, 32, -2.1],
    [-16, 36, 0.4],
    [-31, 40, 2.8],
    [-20, 45, 1.2],
    [-11, 51, 0.6],
    [-32, 49, 2.2],
    [-8, 32, 0],
    [15, 23, 1.6],
    [22, 19, -0.6],
    [31, 12, 0.5],
    [26, 30, -2.3],
    [14, 33, 1.9],
    [21, 40, 1],
    [33, 36, 0.1],
    [28, 45, 0.88],
    [18, 49, 1.3],
    [10, 51, 0.6],
    [29, 3, -0.8],
    [11, 40, 1],
  ]) {
    for (let i = 0; i < 6; i++) {
      const d = i - 2.5,
        lateral = floorRand() - 0.5
      const x = cx - sin(dir) * d * 0.89 + cos(dir) * lateral
      const z = cz + cos(dir) * d * 0.89 + sin(dir) * lateral
      if (forestSurvey(x, z) < 0.56) continue
      rosette(i % 2, x, z, 0.29 + 0.89 * floorRand(), dir, 0.87, false)
      for (let j = 0; j < 6; j++) {
        const X = x + floorRand() * 1.7 - 0.85,
          Z = z + floorRand() * 1.7 - 0.85
        const len = 0.071 + 0.23 * floorRand()
        leaf(3, X, land(X, Z), Z, dir + floorRand() * 4, len, 0.2 * len, 0.008, 0.013, 0.86, false)
      }
    }
  }
  // On the dry shoulders only, beach morning glory spreads seaward
  // from the low sea grapes. Run last, after the existing scatter draws.
  const strand = rng(45897)
  for (const [x, z] of seaGrapes) {
    if (abs(x) > 13 || z > 8) continue
    runners(x, z - .69, .82, .31, 4, strand, true)
  }
  place(
    env,
    batches,
    'blade',
    'Curved blades, runners and litter',
    ['FOLIAGE', 'LOCAL_COLOR', 'DOUBLE', 'BLADE', 'FLEX'],
    true,
    true,
  )
  place(
    env,
    stalks,
    'blade',
    'Petioles',
    ['FOLIAGE', 'LOCAL_COLOR', 'DOUBLE', 'FLEX', 'STALK'],
    true,
    false,
  )
}

// Bent sedges are ribbons, never cross-shaped cards. Leaves on each
// tussock share a root and change length, fold and colour as they age.
export function sedges(env, meadow) {
  const batches = new Map(),
    rand = rng(1810),
    plate = rng(31383)
  let tufts = 0
  function tuft(seedX, seedZ, h, thickness, count) {
    if (forestSurvey(seedX, seedZ) < 0.34) return
    const [x, z] = bankSite(seedX, seedZ, 0.12)
    const g = cell(batches, x, z, 14),
      hue = 0.69 + 0.53 * rand()
    if (!meadow) env.swash.brush(x, z, 0.55 * h, 0.54 * h, 0.61, 0.52)
    tufts++
    const pivot = land(x, z)
    const id = env.brush?.register(x, pivot, z, 1.16) ?? 0
    if (id) env.brush.sample(id, x, pivot + h * 0.52, z, 0.065)
    const rich = abs(x) < 3.4 && z > 6.1 + inlandShift && z < 16 + inlandShift
    const segments = rich ? 5 : meadow && h > 0.65 ? 4 : 3
    for (let j = 0; j < count; j++) {
      const old = rand() < 0.18
      const a = j * 2.39996 + rand() * 0.84,
        c = cos(a),
        s = sin(a)
      const b = rand() * 0.049 + 0.003,
        X = x + c * b,
        Z = z + s * b,
        Y = land(X, Z) - 0.016
      const r = h * (0.53 + 0.61 * rand()) * (old ? 0.84 : 1)
      const arc = 0.28 + rand() * 1.5 + (old ? 0.51 : 0),
        // The first number is a half-width. Narrow the formerly
        // strap-like coastal sedges and keep the taller meadow broader.
        width = min(meadow ? 0.019 : 0.009, thickness * (0.49 + 0.45 * rand()))
      const twist = (rand() - 0.5) * 3.22,
        off = g.P.length / 3
      const green = 0.64 + rand() * 0.45
      const tile = meadow ? grassTile(old, plate()) : 0
      for (let i = 0; i <= segments; i++) {
        const f = i / segments,
          d = (r * (1 - cos(f * arc))) / arc,
          alt = (r * sin(f * arc)) / arc
        const angle = a + 0.36 + twist * f * (0.64 + 0.36 * f)
        const w = width * (1 - f ** 2.24) * (old ? 0.84 : 1) + 0.00035
        const k = off + i * 2
        for (const side of [-1, 1]) {
          const xx = X + c * d - sin(angle) * side * w,
            zz = Z + s * d + cos(angle) * side * w
          const y = Y + alt + (0.21 + 0.17 * sin(a + f * 4)) * side * w
          g.P.push(xx, y, zz)
          if (meadow) swardUV(g.U, tile, side * 0.5 + 0.5, f)
          else g.U.push(side * 0.5 + 0.5, f)
          const tone = hue * (0.21 + 0.83 * f ** 0.72) * (1 + side * 0.1)
          const col = meadow
            ? old
              ? [0.93, 0.81, 0.61]
              : [0.49, 0.72 * green, 0.42]
            : old
              ? [0.255, 0.157, 0.047]
              : [0.079, 0.179 * green, 0.025]
          g.C.push(...col.map((v) => v * tone))
          g.F.push(0.67 * f * f)
          g.H.push(x, pivot, z, id)
        }
        if (i) g.I.push(k - 2, k, k - 1, k - 1, k, k + 1)
      }
    }
  }
  if (meadow) {
    for (const entry of meadow) tuft(...entry)
  } else {
    for (let i = 0; i < 505; i++) {
      const axis = i < 196
      const x = axis ? 0 : rand() * 29 - 14.5
      const z = axis ? inlandShift + 6.55 + rand() * 11.45 : trail(x) + rand() * 9 - 1.72
      const X = axis ? station(z) + (station(z, 2) + rand() * 1.44) * (i % 2 ? 1 : -1) : x
      const n = env.compact ? (axis ? 6 : 4) : axis ? 10 : 8
      if (!axis && env.compact && i % 2) continue
      const h = 0.082 + rand() ** 1.71 * (axis ? 0.37 : 0.45)
      const hue = 0.0038 + rand() * 0.007
      for (let j = 0; j < n; j++) {
        const a = rand() * tau,
          r = rand() * (axis ? 0.43 : 0.76)
        const u = X + cos(a) * r,
          v = z + sin(a) * r,
          l = verge(u, v)
        if (l < -0.38) continue
        const f = smooth(-0.54, 0.22, l)
        tuft(u, v, h * (0.64 + 0.43 * rand()) * (0.35 + 0.65 * f), hue, env.compact ? 6 : 10)
      }
    }
    for (let i = 0; i < 165; i++) {
      const z = 22 + 35 * rand(),
        x = crossing(z) + (i % 2 ? 1 : -1) * (0.79 + 2 * rand())
      for (let j = 0; j < 4; j++)
        tuft(x + rand() * 0.55 - 0.27, z + rand() * 0.56, 0.08 + 0.29 * rand(), 0.008, 8)
    }
  }
  place(
    env,
    batches,
    meadow ? 'sward' : 'grass',
    meadow ? 'Mountain sedges' : 'Coastal sedges',
    meadow
      ? ['FOLIAGE', 'DOUBLE', 'LOCAL_COLOR', 'FLEX']
      : ['FOLIAGE', 'DOUBLE', 'LOCAL_COLOR', 'GRASS', 'FLEX'],
    true,
    false,
  )
  return tufts
}
export function groundCover(env) {
  const tips = []
  floorDetails(env)
  rosettes(env, tips)
  const tufts = sedges(env)
  return { tufts, tips, leaves: env.leaves ?? [] }
}
