// Grow strangler roots over the same stone surfaces used by the trail.
import { Vector3, CatmullRomCurve3 } from 'three'
import { smooth, rng, land } from './coast.js'
import { geometry } from './geometry.js'
import { foliageBed } from './botany.js'
import { trunk } from './collisions.js'
import { onTree } from './lianas.js'
import { route, nearestTrail } from './mountain.js'
import { limestoneSteps, stones } from './trail-stones.js'
const offset = (n, t, e, s = 0) => new Vector3(n.x + e * Math.cos(t), n.y + s, n.z + e * Math.sin(t))
const points = (n, t) =>
  Array.from(
    {
      length: n + 1,
    },
    (e, s) => t(s / n),
  )
const curve = (n, t) => new CatmullRomCurve3(n).getPoints(t)
const clearance = (n) => nearestTrail(n.x, n.z)?.distance ?? 6
// Ficus aurea. Alternate leathery blades, each carried by a short
// yellow-green petiole. A small unfolding leaf closes the shoot. Nine
// stalks and blades cost 90 triangles, down from 96 for eight blades.
export function figShoot(bed, stem, bearing, range) {
  for (let node = 1; node <= 9; node++) {
    const bud = node === 9
    // Reuse the original eight sets of draws. A new terminal bud cannot
    // perturb the root network or the next branch used by a bird.
    const length = bud ? 0.069 : range(0.094, 0.15)
    const spread = bud ? 0.38 : range(0.64, 1.54)
    const a = bearing + (node % 2 ? -spread : spread)
    const width = bud ? 0.016 : range(0.019, 0.031)
    const pitch = bud ? 1.29 : range(0.21, 1.22)
    const twist = bud ? 0.18 : range(-0.48, 0.48)
    const socket = bed.leaf(
      stem[node], 'strap', a, length * 0.26, 0.0016, pitch, 0,
      [1.48, 1.05, 0.58], { steps: 1, cols: 1, flex: 0, wind: 0, fold: 0 },
    )
    bed.leaf(
      socket, 'coin', a, length, width, pitch, bud ? 0.31 : 0.81,
      bud ? [1.43, 0.89, 0.47] : [0.76, 0.89, 0.68],
      { steps: 2, flex: 0, wind: 0.16, fold: bud ? 0.57 : 0.11, twist },
    )
  }
}

function strangler(env, strand, bed, host, rock, station, age) {
  const random = rng(Math.imul(station, 7919)),
    range = (k, z) => k + (z - k) * random(),
    integer = (k, z) => Math.floor(range(k, z + 1)),
    { floor, surface, rise } = rock,
    bearing = random() * Math.PI * 2,
    lean = range(-1, 1),
    height = host.h * range(0.39, 0.55),
    width = 0.19 + 0.61 * age,
    centre = (k) => {
      const z = rise + (height - rise) * k,
        L = onTree(host, (floor + z - host.y) / host.h),
        G = smooth(0, 0.84, k),
        F = new Vector3(host.x, floor + z, host.z).lerp(L, G)
      return offset(F, bearing, 0.39 * lean * Math.sin(Math.PI * k))
    },
    u = range(0.84, 1.21),
    w = range(0.86, 1.12)
  function wood(k, z, L, G = 1) {
    const F = G * u * range(0.75, 1.17)
    strand(k, z, [F * 1.09, F * w, F * 0.73], L, random() * 6.28)
  }
  function runner(k, z, L) {
    const G = range(0.74, 2.9),
      F = range(-0.7, 0.7),
      R = [k]
    for (let N = 1; N <= 14; N++) {
      const O = N / 14,
        K = offset(k, z + F * O + 0.085 * Math.sin(7 * O), O * G),
        V = land(K.x, K.z)
      if (
        ((K.y = k.y + (V - k.y) * smooth(0, 0.42, O) + L * (0.22 - 1.16 * O * O)),
        clearance(K) < 0.8 || O === 1)
      ) {
        K.y = V - L - 0.07
        R.push(K)
        break
      }
      R.push(K)
    }
    if ((wood(R, L, (N) => 1 - 0.76 * N, 0.74), L < 0.073 || R.length < 7)) return
    const S = R[3],
      Y = z + range(-1.2, 1.2),
      J = points(8, (N) => {
        const O = offset(S, Y + 0.18 * Math.sin(5 * N), N * 0.79),
          K = land(O.x, O.z)
        O.y = S.y + (K - S.y) * smooth(0, 0.35, N) - N * N * 0.14
        return O
      })
    if (J.every((N) => clearance(N) > 0.65)) {
      wood(J, L * 0.41, (N) => 1 - 0.8 * N, 0.72)
    }
  }
  const rootCount = integer(2, 4) + Math.round(6 * age),
    columns = [],
    sweep = range(2.4, 3.8) + age * 2.7
  for (let k = 0; k < rootCount; k++) {
    const z = bearing + (sweep * (k + random() * 0.76)) / rootCount,
      L = range(-1.28, 1.28),
      G = (k < 2 ? range(0.31, 0.5) : range(0.085, 0.265)) * age + 0.036,
      F = range(0.12, 0.7) * age,
      R = range(0.54, 1),
      S = range(0.04, 0.34),
      Y = (X) => z + L * X + 0.27 * Math.sin(7 * X + k) * Math.sin(Math.PI * X),
      J = (X) =>
        z +
        L * Math.min(0.66, rise * 0.36) * X +
        0.075 * Math.sin(Math.PI * X + k) * Math.sin(Math.PI * X),
      N = onTree(host, (floor + rise + (height - rise) * R - host.y) / host.h),
      O = surface(z, 0.81, G * 0.42 + S),
      K = points(25, (X) => {
        const $ = (1 - X) * R,
          _ = width * (0.39 + 0.54 * X) + F * Math.sin(Math.PI * X) ** 2,
          tt = offset(centre($), Y(X - 1), _ * smooth(0, 0.29, X))
        tt.lerp(N, 1 - smooth(0, 0.25, X))
        tt.x += (O.x - tt.x) * X ** 5
        tt.z += (O.z - tt.z) * X ** 5
        return tt
      }),
      V = points(8, (X) => surface(J(X), 0.81 * (1 - X), G * 0.32 + S * (1 - X))),
      W = curve([...K.slice(0, 24), ...V], 40)
    columns.push({
      line: W,
      r: G,
      a: z,
    })
    wood(
      W,
      G,
      (X) =>
        (0.32 + 0.68 * smooth(0, 0.23, X)) *
        (1 - 0.34 * smooth(0.43, 1, X) + 0.08 * Math.sin(X * 12 + k)),
    )
    runner(W.at(-1), J(1), G * 0.69)
    const Z = integer(1, 3)
    for (let X = 0; X < Z; X++) {
      const $ = z + range(-1.5, 1.5),
        _ = W.slice(integer(1, 8), integer(34, 41)).map((tt, st, q) => {
          const et = st / (q.length - 1)
          return offset(
            tt,
            $ + 0.47 * Math.sin(8 * et + k),
            G * (1.03 + 0.27 * Math.sin(11 * et)) * smooth(0, 0.26, et) * smooth(1, 0.76, et),
          )
        })
      wood(_, G * range(0.16, 0.45), (tt) => 1 - 0.46 * tt, 0.86)
    }
    if (random() < 0.7) {
      const X = W[integer(17, 28)],
        $ = offset(X, z, G * 0.69)
      bed.moss($, z, range(0.13, 0.32), [0.55, 0.72, 0.37])
      for (let _ = 0; _ < 7; _++)
        bed.leaf(
          $,
          'young',
          z + range(-1.52, 1.52),
          range(0.29, 0.68),
          0.085,
          range(-0.5, 1.4),
          1.28,
          [0.73, 0.95, 0.62],
          {
            flex: 0,
            swerve: range(-0.38, 0.38),
            wind: 0.12,
          },
        )
    }
  }
  for (let k = 0; k < rootCount; k++) {
    const z = columns[k],
      L = columns[(k + 1) % rootCount],
      G = integer(2, 5)
    for (let F = 0; F < G; F++) {
      const R = integer(6, 27),
        S = integer(6, 13),
        Y = points(S, (J) => {
          const N = R + Math.round(J * S)
          return z.line[N].clone().lerp(L.line[N], smooth(0, 1, J))
        })
      wood(Y, range(0.026, 0.115) * (0.62 + age), (J) => 1 - 0.44 * Math.sin(Math.PI * J), 0.91)
    }
  }
  let hanging = 0,
    props = 0
  function E(k, z, L = false) {
    const G = land(k.x, k.z),
      F = k.y - G - (clearance(k) < 1.16 ? 2.5 : 0.19)
    if (F < 0.43) return
    const R = range(L ? 0.78 : 0.49, 1) * F,
      S = L ? integer(6, 12) : integer(3, 9)
    for (let Y = 0; Y < S; Y++) {
      const J = z + random() * Math.PI * 2,
        N = range(0.03, 0.29),
        O = random() * 6.28,
        K = Math.min(F, R * range(L ? 0.57 : 0.31, 1.31)),
        V = Y === 0 ? range(0.029, 0.062) : range(0.008, 0.026),
        W = points(Math.ceil(K * 2.2) + 5, (X) => {
          const $ = N * (1 - Math.exp(-7 * X)),
            _ = offset(k, J + 0.28 * Math.sin(X * 6 + O), $, -K * X)
          _.x += 0.029 * X * Math.sin(O + 10 * X)
          _.z += 0.041 * X * Math.sin(O + 7 * X)
          return _
        }),
        Z = range(0.48, 1.25)
      strand(W, V, [Z * 1.24, Z * 0.86, Z * 0.68], (X) => 1 - 0.57 * X - 0.42 * X ** 9, random() * 6.28)
      hanging++
    }
  }
  function y(k, z) {
    const L = offset(k, z, range(0.12, 0.38))
    L.y = land(L.x, L.z)
    const G = range(0.088, 0.23) * age
    if (clearance(L) < 1.23 || k.y - L.y < 1.7) return
    const F = points(18, (R) =>
      offset(k.clone().lerp(L, R), z + 0.82 * Math.sin(5 * R), Math.sin(Math.PI * R) * 0.19),
    )
    wood(F, G, (R) => 1.45 - 0.61 * Math.sin(R * Math.PI) + 0.24 * R ** 9)
    env.colliders.push(trunk(L.x, L.z, 0, 0, 1.48 * G, k.y, 'tree'))
    for (let R = -1; R <= 1; R++) runner(L, z + R * 1.65, G * (R === 0 ? 1.2 : 0.65))
    props++
  }
  const b = integer(2, 3) + Math.round(age * 2)
  let M = 0
  for (let k = 0; k < b; k++) {
    const z = bearing + 2.4 * k + range(-0.5, 0.5),
      L = columns[k % rootCount].line[integer(2, 11)],
      G = range(2.55, 4.48) * (0.75 + 0.48 * age),
      F = z + range(-0.7, 0.7),
      R = curve(
        [
          L,
          offset(L, z, G * 0.29, 0.54),
          offset(L, F, G * 0.61, 0.76),
          offset(L, F + 0.21, G * 0.85, 1.32),
          offset(L, F + 0.28, G, range(1.66, 3.18)),
        ],
        21,
      )
    wood(R, 0.045 + age * range(0.19, 0.38), (Y) => 1 - 0.97 * Y)
    const S = integer(2, 5)
    for (let Y = 0; Y < S; Y++) E(R[integer(4, 17)], F)
    if (age > 0.66 && random() < age) {
      y(R[integer(10, 15)], F)
    }
    H(R, F)
  }
  function H(k, z) {
    for (let L = 0; L < 7; L++) {
      const G = k[15 + L],
        F = z + 2.4 * L,
        R = curve(
          [G, offset(G, F, 0.34, 0.21), offset(G, F + 0.14, range(0.55, 0.92), range(0.21, 0.83))],
          9,
        )
      wood(R, 0.026, (S) => 1 - 0.91 * S)
      if (L === 1 || L === 4) env.canopy?.fig(station, R)
      figShoot(bed, R, F, range)
    }
  }
  const I = integer(2, 4) + Math.round(2 * age)
  for (let k = 0; k < I; k++) {
    const z = Math.floor((k * rootCount) / I),
      L = columns[z],
      G = columns[(z + 1) % rootCount],
      F = L.line[integer(8, 15)],
      R = G.line[integer(18, 24)],
      S = Math.atan2(F.z + R.z - 2 * host.z, F.x + R.x - 2 * host.x),
      Y = range(0.46, 1.09),
      J = offset(F.clone().lerp(R, 0.42), S, Y, 0.16)
    J.y = Math.max(J.y, land(J.x, J.z) + 2.68)
    const N = curve([F, offset(J, S - 1.36, 0.35, 0.18), J, offset(J, S + 1.32, 0.32, -0.19), R], 16)
    if (!N.some((O) => clearance(O) < 0.9 && O.y < land(O.x, O.z) + 2.35)) {
      wood(N, L.r * 0.48, (O) => 0.93 + 0.26 * Math.cos(O * 6.28))
      E(N[integer(5, 11)], S, true)
    }
  }
  if (age > 0.56) {
    const k = clearance(host),
      z = Math.atan2(
        k - clearance(offset(host, Math.PI / 2, 0.02)),
        k - clearance(offset(host, 0, 0.02)),
      ),
      L = age > 0.84 ? [-1, 1] : [random() < 0.5 ? -1 : 1]
    for (const G of L) {
      const F = z + (G * Math.PI) / 2,
        R = offset(host, z, k - range(1.18, 1.46))
      R.y = floor + range(3.14, 4.39)
      const S = offset(R, F, range(2.21, 3.31), range(0.45, 1.37)),
        Y = offset(R, F, range(0.91, 1.64), 0.2),
        J = columns.map((O) => O.line[14]).sort((O, K) => O.distanceTo(Y) - K.distanceTo(Y))[0],
        N = curve([J, offset(R, F, 0.57, 0.33), Y, offset(S, z, -0.36, -0.41), S], 21)
      wood(N, age * range(0.14, 0.26), (O) => 1.17 - 1.14 * O)
      for (const O of [7, 11, 15]) E(N[O], F, true)
      H(N, F)
      M++
    }
  }
  if (rise > 0.2)
    for (const { line: k, a: z } of columns) {
      const L = range(-1.12, 1.12),
        G = k[26],
        F = integer(1, 3)
      for (let R = 0; R < F; R++) {
        const S = z + 0.14 * R,
          Y = points(17, (O) => surface(S + L * O + 0.075 * Math.sin(7 * O + R), 0.96 * (1 - O), 0.028)),
          J = curve([G, ...Y], 23),
          N = range(0.021, 0.073)
        wood(J, N, (O) => 1 - 0.52 * O, 0.85)
        runner(J.at(-1), S + L, N * 0.52)
      }
    }
  return {
    columns: rootCount,
    arms: b + M,
    hanging,
    props,
  }
}
function figWood(env) {
  const positions = [],
    indices = [],
    uv = [],
    colors = [],
    seams = [],
    tangent = new Vector3(),
    normal = new Vector3(),
    side = new Vector3(),
    average = new Vector3()
  function strand(path, radius, color, taper, phase) {
    const f = radius > 0.29 ? 15 : radius > 0.14 ? 11 : radius > 0.065 ? 8 : radius > 0.022 ? 5 : 3,
      u = smooth(0.04, 0.28, radius),
      w = Math.max(1, Math.round((radius * 2 * Math.PI) / 1.6))
    let d = 0
    normal.set(1, 0, 0)
    for (let p = 0; p < path.length; p++) {
      const B = path[p],
        x = p / (path.length - 1)
      if (p) {
        d += B.distanceTo(path[p - 1])
      }
      tangent.subVectors(path[p + 1] ?? B, path[p - 1] ?? B).normalize()
      if (Math.abs(tangent.dot(normal)) > 0.995) {
        normal.set(0, Math.abs(tangent.y) < 0.98 ? 1 : 0, 1)
      }
      side.crossVectors(tangent, normal).normalize()
      normal.crossVectors(side, tangent)
      const C = positions.length / 3,
        v = 0.56 + 0.44 * smooth(-0.03, 0.49, B.y - land(B.x, B.z)),
        m = radius * taper(x),
        E = 0.27 * Math.sin(phase + d * 1.32)
      for (let y = 0; y <= f; y++) {
        const b = (2 * Math.PI * y) / f,
          M = Math.sin(3 * b + phase + E) + 0.62 * Math.sin(5 * b + phase * 2 + E),
          H = m * (1 + u * (0.081 * M + 0.065 * Math.sin(2 * b + E)) + 0.044 * Math.cos(d * 4 + phase))
        average
          .copy(B)
          .addScaledVector(normal, Math.cos(b) * H)
          .addScaledVector(side, Math.sin(b) * H)
        positions.push(average.x, average.y, average.z)
        indices.push(phase + (w * y) / f, phase * 3.7 + d / 1.6)
        const I = v * (0.93 + 0.071 * M + 0.06 * Math.cos(b + phase))
        if ((uv.push(color[0] * I, color[1] * I, color[2] * I), p && y)) {
          const k = C + y,
            z = k - f - 1
          colors.push(z - 1, z, k, k, k - 1, z - 1)
        }
      }
      seams.push(C, C + f)
    }
  }
  function finish() {
    const c = geometry(positions, colors, indices, uv),
      l = c.attributes.normal
    for (let h = 0; h < seams.length; h += 2) {
      const g = seams[h],
        f = seams[h + 1]
      average.fromBufferAttribute(l, g).add(side.fromBufferAttribute(l, f)).normalize()
      l.setXYZ(g, average.x, average.y, average.z)
      l.setXYZ(f, average.x, average.y, average.z)
    }
    const U = env.add(
      c,
      env.material('ficus', ['DOUBLE', 'LOCAL_COLOR', 'WOOD', 'RANGE_FADE']),
      true,
      false,
    )
    U.name = 'Strangler figs'
    U.userData.foliageRange = 42
  }
  return {
    strand,
    finish,
  }
}
function boulder(mesh, host, station, exposed) {
  const random = rng(station * 8191),
    floor = land(host.x, host.z),
    spread = exposed ? 0.84 + random() * 0.46 : 0.58,
    rise = exposed ? 0.86 + 1.26 * random() : 0.12,
    angle = random() * 2 * Math.PI,
    Q = 0.61 + random() * 0.35,
    D = (random() - 0.5) * 0.46,
    P = 2.6 + random() * 4.8
  // Narrow solution grooves descend from the shoulder into the damp foot.
  // The roots grow over this same fluted surface.
  const groove = (l, t) =>
    Math.max(0, Math.cos(6 * l + 0.45 * Math.sin(2 * l + 3 * t) + station)) ** 3 *
    (1 - smooth(0.63, 1, t))
  function surface(l, U, h = 0) {
    const g =
        1 + 0.078 * Math.sin(5 * l + station) + 0.065 * Math.cos(3 * l + U * 3) - 0.075 * groove(l, U),
      f = spread * g * (1 - 0.52 * U ** P - 0.145 * U) + h,
      u = f * Math.cos(l - angle) + spread * (0.19 + D * U),
      w = (Q * f + (1 - Q) * h) * Math.sin(l - angle)
    return new Vector3(
      host.x + u * Math.cos(angle) - w * Math.sin(angle),
      floor + rise * U + 0.13 * u + 0.06 * Math.sin(3 * l + U),
      host.z + u * Math.sin(angle) + w * Math.cos(angle),
    )
  }
  if (exposed) {
    const count = 32
    const centre = new Vector3()
    for (const level of [-1, 0, 0.26, 0.54, 0.74, 0.88, 0.96, 1]) {
      const t = Math.max(0, level)
      const start = mesh.p.length / 3
      // Project the cap as a disc with continuous grain around the sides.
      // The old cylindrical wrap pinched the entire cap into one UV row.
      const r = 0.81 * (spread * (1 - 0.7 * t ** P) + rise * (1 - t) + (level < 0 ? 0.64 : 0))
      for (let i = 0; i < count; i++) {
        const a = (i * 2 * Math.PI) / count
        const p = surface(a, t)
        if (level < 0) p.y = Math.min(p.y, land(p.x, p.z)) - 0.64
        if (level === 1) centre.add(p)
        mesh.p.push(p.x, p.y, p.z)
        mesh.uv.push(r * Math.cos(a - angle), r * Math.sin(a - angle))
        const damp = groove(a, t)
        const light = (0.44 + 0.62 * smooth(-0.15, 0.9, level)) * (1 - 0.29 * damp)
        mesh.tone.push(light * (1 - 0.16 * damp), light, light * (0.99 - 0.22 * damp))
        if (level >= 0) {
          const j = start + i
          const k = start + ((i + 1) % count)
          mesh.indices.push(j - count, j, k, k, k - count, j - count)
        }
      }
    }
    centre.divideScalar(count)
    const end = mesh.p.length / 3
    mesh.p.push(centre.x, centre.y + 0.046 * spread, centre.z)
    mesh.uv.push(0, 0)
    mesh.tone.push(1.07, 1.05, 1)
    for (let i = 0; i < count; i++)
      mesh.indices.push(end, end - count + ((i + 1) % count), end - count + i)
  }
  return {
    surface,
    floor,
    rise,
    spread,
  }
}
const figSites = [
  [122, 0.55, true],
  [205, 0.23, true],
  [245, 1, true],
  [287, 0.74, true],
  [365, 0.46, true],
  [413, 0.89, true],
  [530, 0.36, true],
  [626, 0.81, true],
  [650, 0.62, true],
]
export function figOrchard(env, hosts) {
  const mesh = limestoneSteps(),
    wood = figWood(env),
    bed = foliageBed(env)
  const growth = []
  for (const [A, r, a] of figSites) {
    const [Q, D] = route[A]
    let P,
      c = 14
    for (const g of hosts) {
      const f = Math.hypot(Q - g.x, D - g.z)
      if (f >= c || g.h < 13) continue
      const u = nearestTrail(g.x, g.z).distance
      if (!(u < 2.13 || u > 3.65)) {
        P = g
        c = f
      }
    }
    if (!P) continue
    const l = boulder(mesh, P, A, a),
      U = Math.max(l.spread, 0.55 + r * 0.56)
    env.colliders.push(trunk(P.x, P.z, 0, 0, U, l.floor + l.rise + 1, 'tree'))
    const h = strangler(env, wood.strand, bed, P, l, A, r)
    growth.push({
      i: A,
      rock: a,
      ...h,
    })
  }
  const rock = env.add(
    geometry(mesh.p, mesh.indices, mesh.uv, mesh.tone),
    env.material('earth', ['DOUBLE', 'LOCAL_COLOR', 'LIMESTONE', 'RANGE_FADE']),
    true,
    false,
  )
  rock.name = 'Buried limestone'
  rock.userData.foliageRange = 38
  wood.finish()
  bed.finish('Fig foliage and bark gardens', 31, true)
  return {
    figs: growth.length,
    boulders: growth.filter((A) => A.rock).length,
    stones: stones.length,
    growth,
  }
}
