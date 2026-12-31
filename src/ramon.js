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
    // A rising leader and staggered side shoots. The two oldest sprays
    // turn back into the crown to fill the hollow at the fork.
    const Q = Math.floor(4 * random()),
      side = a % 2 ? 1 : -1,
      D = side * Math.ceil(a / 2) * 0.99 + (random() - 0.5) * 0.44,
      P = a === 0 ? 0.77 : -0.18 + 0.98 * random(),
      c = 1.63 * (random() - 0.5),
      l = 1.25 + 0.4 * random(),
      U = 0.48 + 0.19 * random(),
      h = 0.12 + 0.25 * random(),
      g = 0.88 + 0.24 * random()
    for (let f = 0; f <= 2; f++) {
      const u = f / 2
      // The lateral branchlets bend away from the leader, with the
      // exposed ends relaxing into a flatter fan.
      const sweep = a === 0 ? 0 : side * 0.17 * l * u * u
      const roll = c * (1 - 0.59 * u)
      for (let w = -1; w <= 1; w++) {
        const d = w * U * (0.85 + 0.15 * u),
          p = d * Math.cos(roll) + sweep,
          B = d * Math.sin(roll) - (0.06 + 0.12 * u) * w * w,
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
      spray = function (stem, light) {
        const tip = stem.at(-1)
        const branch = stem.at(-2)
        const variant = Math.floor(random() * 3)
        const name = 'ramon-' + variant
        env.meshes[name] ??= ramonLeaves(variant)
        // Adult crown tips reach deeper into gaps. Shorter understory
        // trees retain more compact sprays.
        const size = (0.88 + 0.27 * random()) * (0.9 + 0.1 * smooth(13, 20, d))
        const gain = light * m * (0.8 + 0.37 * random())
        const dx = tip.x - branch.x, dz = tip.z - branch.z
        const yaw = -Math.atan2(dz, dx) + 0.63 * (random() - 0.5)
        const tilt = Math.atan2(tip.y - branch.y, Math.hypot(dx, dz))
        env.batch(
          name, material, tip.x, tip.y, tip.z, size, size, size,
          yaw, [0.79 * gain, gain, 0.73 * gain], true, false, 0.28 * tilt,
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
    spray(F, 1)
    // Ramón has ascending boughs under a rounded, sometimes spreading roof.
    // Let older arms level out and the upper leaders carry on upwards.
    // Keep the original ring count, growth draws and attachment points.
    const broad = 0.5 + 0.5 * Math.sin(p * 3 + u * 0.17)
    for (let i = 0; i < rings; i++) {
      const rank = i / rings
      const start = F[7 + i]
      const bearing = p + 2.4 * i + random() * 0.47
      const shoulder = 1 + 0.16 * broad * Math.sin(Math.PI * rank) - 0.55 * rank ** 3
      const reach = d * (0.14 + 0.068 * random()) * shoulder
      const rise = d * (0.082 + random() * 0.092) * (1 - 0.43 * rank)
      const width = radius * (0.44 - 0.26 * rank)
      const arm = [start]
      let turn = 0
      for (let j = 1; j <= 4; j++) {
        const t = j / 4
        // Integrate short changes in bearing so growth is continuous
        // instead of displacing each ring by its entire distance to the trunk.
        turn = 0.61 * turn + 0.32 * (random() - 0.5)
        const a = bearing + turn
        const y = t + (0.59 - 0.89 * rank) * t * (1 - t)
        arm.push(new Vector3(
          arm[j - 1].x + 0.25 * reach * Math.cos(a),
          start.y + rise * y,
          arm[j - 1].z + 0.25 * reach * Math.sin(a),
        ))
      }
      limb(arm, [width, 0.8 * width, 0.56 * width, 0.37 * width, 0.014], 7)
      spray(arm, 0.86 + 0.14 * rank)
      for (let j = 1; j <= 3; j++) {
        const fork = arm[j]
        // Open each fork from the local bough direction. The last
        // branchlet turns less sharply towards its parent's tip.
        const side = (i + j) % 2 ? -1 : 1
        const tangent = Math.atan2(arm[j + 1].z - arm[j - 1].z, arm[j + 1].x - arm[j - 1].x)
        const angle = tangent + side * (0.54 + random() * 0.92) * (1.2 - 0.1 * j)
        const span = d * (0.037 + 0.055 * random())
        const lift = Math.min(d * (0.015 + random() * 0.099), ground + 0.951 * d - fork.y)
        const tip = new Vector3(fork.x + span * Math.cos(angle), fork.y + lift, fork.z + span * Math.sin(angle))
        const mid = fork.clone().lerp(tip, 0.49)
        mid.x -= Math.sin(angle) * span * side * 0.085
        mid.z += Math.cos(angle) * span * side * 0.085
        mid.y += Math.min(0.27, 0.6 * lift) * (random() - 0.5)
        const branch = [fork, mid, tip]
        limb(branch, [0.38 * width, 0.24 * width, 0.009], 4)
        spray(branch, 0.79 + 0.19 * rank)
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
