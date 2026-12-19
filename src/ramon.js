// Branch sprays, fluted stems and buttress profiles of the eastern canopy.
import { Vector3, Float32BufferAttribute } from 'three'
import { smooth, rng, land } from './coast.js'
import { geometry } from './geometry.js'
import { trunk } from './collisions.js'
import { nearestTrail } from './mountain.js'
const barkScale = 0.8
function ramonLeaves(variant) {
  const random = rng(37625 + variant * 7251),
    positions = [],
    indices = [],
    uv = [],
    colors = [],
    breeze = []
  for (let a = 0; a < 4 + variant; a++) {
    const Q = Math.floor(4 * random()),
      D = a * 2.4 + random() * 0.73,
      P = a === 0 ? 1.2 : -0.23 + 1.2 * random(),
      c = 1.63 * (random() - 0.5),
      l = 1.25 + 0.4 * random(),
      U = 0.48 + 0.19 * random(),
      h = 0.12 + 0.25 * random(),
      g = 0.88 + 0.24 * random()
    for (let f = 0; f <= 2; f++) {
      const u = f / 2
      for (let w = -1; w <= 1; w++) {
        const d = w * U * (0.85 + 0.15 * u),
          p = d * Math.cos(c),
          B = d * Math.sin(c) - 0.12 * w * w,
          x = u * l * Math.cos(P) - B * Math.sin(P),
          C = u * l * (Math.sin(P) - u * h) + B * Math.cos(P),
          v = positions.length / 3
        positions.push(x * Math.cos(D) - p * Math.sin(D), C, x * Math.sin(D) + p * Math.cos(D))
        uv.push(((Q % 2) + 0.5 + 0.498 * w) / 2, ((Q >> 1) + 0.002 + 0.996 * u) / 2)
        const m = g * (0.78 + 0.32 * u)
        colors.push(m, m, m)
        breeze.push(u * (0.35 + 0.68 * u))
        if (f && w > -1) {
          indices.push(v - 4, v - 3, v, v, v - 1, v - 4)
        }
      }
    }
  }
  const r = geometry(positions, indices, uv, colors)
  r.setAttribute('breeze', new Float32BufferAttribute(breeze, 1))
  return r
}
const profile = [
  [-1, 0],
  [-0.57, 0.39],
  [-0.44, 0.91],
  [0, 1],
  [0.44, 0.91],
  [0.57, 0.39],
  [1, 0],
]
function buttress(tree, angle, radius, random, vertex, colliders) {
  const { x: treeX, z: treeZ, h: height } = tree,
    cosA = Math.cos(angle),
    sinA = Math.sin(angle),
    rise = height * (0.075 + random() * 0.122),
    bend = (random() - 0.5) * 0.61,
    width = radius * (0.36 + 0.39 * random()),
    base = radius * 0.52,
    extent = height * (0.075 + random() * 0.079),
    phase = random() * 7
  let stop = base
  for (
    let p = base;
    p <= extent && !(nearestTrail(treeX + p * cosA, treeZ + p * sinA)?.distance < 1.19);
    p += 0.18
  )
    stop = p
  if (stop < 1.5 * radius) return
  let u = 0,
    w = 0,
    d = -1 / 0
  for (let p = 0; p <= 8; p++) {
    const fraction = p / 8,
      along = base + fraction * (stop - base),
      offset =
        bend * fraction * Math.sin(fraction * 4.6) + 0.034 * fraction * Math.sin(11 * fraction + phase),
      centerX = treeX + along * cosA - offset * sinA,
      centerZ = treeZ + along * sinA + offset * cosA,
      ground = land(centerX, centerZ),
      riseAt =
        rise * (1 - fraction) ** (1.98 + 0.53 * Math.sin(phase)) +
        0.12 -
        0.29 * smooth(0.72, 1, fraction)
    if (riseAt >= 0.4) {
      u = centerX - treeX
      w = centerZ - treeZ
      d = Math.max(d, ground + riseAt)
    }
    const halfWidth = width * (1 - 0.77 * fraction) * (1 + 0.09 * Math.sin(fraction * 11 + phase)),
      left = land(centerX + sinA * halfWidth, centerZ - cosA * halfWidth),
      right = land(centerX - sinA * halfWidth, centerZ + cosA * halfWidth)
    for (let I = 0; I < profile.length; I++) {
      const [k, z] = profile[I],
        L = k * halfWidth + 0.15 * halfWidth * z * Math.sin(5 * fraction + phase),
        G = centerX - sinA * L,
        F = centerZ + cosA * L,
        S =
          (ground + ((k < 0 ? left : right) - ground) * Math.abs(k) - 0.28) * (1 - z) +
          (ground + riseAt) * z,
        Y = Math.sign(k) * (ground + riseAt - S + Math.abs(L)),
        J = (0.55 + 0.49 * smooth(-0.07, 0.35, S - ground)) * (0.88 + z * 0.12)
      vertex(
        G,
        S,
        F,
        phase + Y / barkScale,
        (along + ground - S) / barkScale,
        J,
        p && I && profile.length,
      )
    }
  }
  if (Math.hypot(u, w) > radius) {
    colliders.push(trunk(treeX, treeZ, u, w, width * 0.68, d, 'tree'))
  }
}
export function ramones(env, trees) {
  if (!trees.length) return
  const material = env.material('ramon', ['DOUBLE', 'FOLIAGE', 'RANGE_FADE', 'COMPOUND', 'LOCAL_COLOR']),
    positions = [],
    indices = [],
    uv = [],
    colors = [],
    seams = [],
    point = new Vector3(),
    axis = new Vector3(),
    normal = new Vector3(),
    average = new Vector3()
  for (const { x: u, z: w, h: d, a: p } of trees) {
    let vertex = function (R, S, Y, J, N, O, K) {
        const V = positions.length / 3
        positions.push(R, S, Y)
        uv.push(J, N)
        colors.push(0.72 * O * tone, 0.7 * O * tone, 0.63 * O * tone)
        if (K) {
          indices.push(V - K - 1, V - K, V, V, V - 1, V - K - 1)
        }
      },
      limb = function (R, S, Y) {
        const J = random() * 13,
          N = Math.max(1, Math.round((2 * Math.PI * S[0]) / barkScale))
        let O = 0
        axis.set(Math.cos(p), 0, Math.sin(p))
        for (let K = 0; K < R.length; K++) {
          const V = R[K]
          if (K) {
            O += V.distanceTo(R[K - 1])
          }
          point.subVectors(R[K + 1] ?? V, R[K - 1] ?? V).normalize()
          normal.crossVectors(point, axis).normalize()
          axis.crossVectors(normal, point)
          const W = positions.length / 3
          for (let Z = 0; Z <= Y; Z++) {
            const X = (2 * Math.PI * Z) / Y,
              _ =
                0.089 * (1 - smooth(0.2, 3.6, V.y - ground)) * Math.cos(flutes * X) +
                0.035 * Math.sin(3 * X + J + O * 0.75) +
                0.026 * Math.cos(5 * X - J),
              tt = S[K] * (1 + _)
            average
              .copy(V)
              .addScaledVector(axis, tt * Math.cos(X))
              .addScaledVector(normal, tt * Math.sin(X))
            const st = 0.61 + 0.39 * smooth(-0.15, 0.56, average.y - ground)
            vertex(
              average.x,
              average.y,
              average.z,
              J + (N * Z) / Y,
              J - O / barkScale,
              st * (1 + _),
              K && Z && Y + 1,
            )
          }
          seams.push(W, W + Y)
        }
      },
      spray = function (R, S) {
        const Y = Math.floor(random() * 3),
          J = 'ramon-' + Y
        env.meshes[J] ??= ramonLeaves(Y)
        const N = 0.88 + 0.27 * random(),
          O = S * m * (0.8 + 0.37 * random())
        env.batch(
          J,
          material,
          R.x,
          R.y,
          R.z,
          N,
          N,
          N,
          2 * Math.PI * random(),
          [0.79 * O, O, 0.73 * O],
          true,
          false,
        )
      }
    const random = rng(
        Math.imul(Math.round(u * 100), 73856093) ^ Math.imul(Math.round(w * 100), 19349663),
      ),
      radius = d * (0.016 + 0.007 * random()),
      ground = land(u, w),
      tone = 0.84 + 0.33 * random(),
      m = 0.85 + 0.29 * random(),
      flutes = 4 + Math.floor(random() * 4)
    for (let R = 0; R < flutes; R++)
      buttress(
        {
          x: u,
          z: w,
          h: d,
        },
        p + (2 * Math.PI * R) / flutes + 0.27 * (random() - 0.5),
        radius,
        random,
        vertex,
        env.colliders,
      )
    const H = 0.46 + random() * 0.11,
      I = (random() - 0.5) * 0.09,
      axisAt = (R) => {
        const S = R * d * smooth(0.14, 0.45, R),
          Y = S * (I + 0.022 * Math.sin(10 * R + p))
        return new Vector3(
          u + Y * Math.cos(p),
          ground + R * d,
          w + Y * Math.sin(p) + 0.016 * S * Math.sin(R * 7),
        )
      },
      levels = [-0.06, 0, 0.022, 0.066, 0.13, 0.23, 0.35],
      radii = [1.49, 1.41, 1.26, 1, 0.93, 0.84, 0.76],
      rings = 8 + Math.floor(3 * random())
    for (let R = 0; R < rings; R++) {
      const S = (R + 0.47 * random()) / rings
      levels.push(H + (0.88 - H) * S)
      radii.push(0.67 - 0.51 * S)
    }
    levels.push(0.94)
    radii.push(0.038)
    const F = levels.map(axisAt)
    limb(
      F,
      radii.map((R) => R * radius),
      18,
    )
    spray(F.at(-1), 1)
    for (let R = 0; R < rings; R++) {
      const S = R / rings,
        Y = F[7 + R],
        J = p + 2.4 * R + random() * 0.47,
        N = d * (0.14 + 0.068 * random()) * (1 - 0.42 * S ** 3),
        O = d * (0.082 + random() * 0.092) * (1 - 0.53 * S),
        K = radius * (0.44 - 0.26 * S),
        V = [Y]
      for (let W = 1; W <= 4; W++) {
        const Z = W / 4,
          X = J + (random() - 0.5) * 0.23
        V.push(
          new Vector3(
            Y.x + Z * N * Math.cos(X),
            Y.y + O * (0.67 * Z + 0.33 * Math.sqrt(Z)),
            Y.z + Z * N * Math.sin(X),
          ),
        )
      }
      limb(V, [K, 0.8 * K, 0.56 * K, 0.37 * K, 0.014], 7)
      spray(V[4], 0.86 + 0.14 * S)
      for (let W = 1; W <= 3; W++) {
        const Z = V[W],
          X = J + ((R + W) % 2 ? -1 : 1) * (0.54 + random() * 0.92),
          $ = d * (0.037 + 0.055 * random()),
          _ = Math.min(d * (0.015 + random() * 0.099), ground + 0.951 * d - Z.y),
          tt = new Vector3(Z.x + $ * Math.cos(X), Z.y + _, Z.z + $ * Math.sin(X)),
          st = Z.clone().lerp(tt, 0.49)
        st.y += 0.27 * (random() - 0.5)
        limb([Z, st, tt], [0.38 * K, 0.24 * K, 0.009], 4)
        spray(tt, 0.79 + 0.19 * S)
      }
    }
  }
  const c = geometry(positions, indices, uv, colors),
    l = c.attributes.normal
  for (let u = 0; u < seams.length; u += 2) {
    const w = seams[u],
      d = seams[u + 1]
    average.fromBufferAttribute(l, w).add(normal.fromBufferAttribute(l, d)).normalize()
    l.setXYZ(w, average.x, average.y, average.z)
    l.setXYZ(d, average.x, average.y, average.z)
  }
  const U = env.add(
    c,
    env.material('selva', ['DOUBLE', 'WOOD', 'LOCAL_COLOR', 'RANGE_FADE']),
    true,
    false,
  )
  U.name = 'Ramón trunks and buttresses'
  U.userData.tileSize = 6
  U.userData.foliageRange = 66
  env.flush(66)
}
