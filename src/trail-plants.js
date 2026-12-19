// The arrowleaf, split-leaf climber, heliconia and low sward share the same planted world.
import { Float32BufferAttribute } from 'three'
import { smooth, rng, land } from './coast.js'
import { geometry } from './geometry.js'
import { onTree } from './lianas.js'
import { nearestTrail } from './mountain.js'
export function aroid(climbing, variant) {
  const random = rng(40713 + 2139 * variant + (climbing ? 349 : 0)),
    position = [],
    uv = [],
    indices = [],
    colors = [],
    breeze = [],
    blades = climbing ? 1 : 4 + variant
  for (let P = 0; P < blades; P++) {
    let vertex = function (H, I, k, z, L, G, F) {
      position.push(cosA * H - sinA * k, I, sinA * H + cosA * k)
      uv.push(z, L)
      colors.push(G * tone * (0.81 + 0.17 * age), G * tone, G * tone * (0.65 + 0.24 * age))
      breeze.push(F)
    }
    const angle = climbing ? 0 : P * 2.4 + 0.29 * random(),
      cosA = Math.cos(angle),
      sinA = Math.sin(angle),
      tone = 0.78 + 0.35 * random(),
      age = climbing ? 0.5 : P / blades,
      reach = climbing ? 0.36 + 0.21 * random() : 0.055 + 0.26 * age,
      rise = climbing ? 0.14 + 0.22 * random() : (0.71 + 0.16 * random()) * (1 - 0.46 * age),
      span = climbing ? 0.59 + 0.17 * random() : 0.39 + 0.12 * random(),
      tilt = climbing ? -0.49 - 0.39 * random() : 0.87 - 1.2 * age,
      plate = variant % 2,
      B = climbing ? (plate ? 235 / 860 : 151 / 610) : 0.363,
      x = (random() - 0.5) * 0.81,
      C = (random() - 0.5) * 0.43,
      start = position.length / 3
    for (let H = 0; H <= 4; H++) {
      const I = H / 4
      for (let k = 0; k < 4; k++) {
        const z = (k * Math.PI) / 2,
          L = (climbing ? 0.014 : 0.009) * (1 - 0.45 * I)
        if (
          (vertex(
            reach * I ** 1.27 - L * Math.sin(z),
            rise * I + 0.065 * Math.sin(Math.PI * I),
            L * Math.cos(z),
            climbing ? 0.0025 : 0.011,
            0.2 + I * 0.6,
            0.55 + 0.4 * I,
            I * 0.19,
          ),
          H)
        ) {
          const G = start + 4 * H + k,
            F = start + 4 * H + ((k + 1) % 4)
          indices.push(G - 4, F - 4, F, F, G, G - 4)
        }
      }
    }
    const E = climbing ? 8 : 4,
      y = climbing ? 10 : 6,
      b = position.length / 3
    for (let H = 0; H <= y; H++) {
      const I = H <= 2 ? (B * H) / 2 : B + ((1 - B) * (H - 2)) / (y - 2),
        k = I - B,
        z = tilt - 0.53 * k
      for (let L = 0; L <= E; L++) {
        const G = L / E,
          F = 2 * G - 1,
          R = F * span * (climbing ? 0.49 : 0.35),
          S =
            span *
            (0.074 * Math.abs(F) -
              0.157 * F * F +
              0.02 * F * F * Math.sin(16 * I + variant) +
              F * (C + x * k) * 0.47)
        if (
          (vertex(
            reach + span * k * Math.cos(z) - Math.sin(z) * S,
            rise + span * k * Math.sin(z) + Math.cos(z) * S,
            R + x * k * k * span * 0.26,
            climbing ? 0.5 * (plate + 0.014 + 0.98 * G) : 0.025 + 0.974 * G,
            0.002 + 0.996 * I,
            0.82 + 0.2 * I,
            0.19 + 0.58 * Math.abs(k) + 0.24 * Math.abs(F),
          ),
          H && L)
        ) {
          const Y = position.length / 3 - 1
          indices.push(Y - E - 2, Y - 1, Y, Y, Y - E - 1, Y - E - 2)
        }
      }
    }
    const M = b + 2 * (E + 1) + E / 2
    indices.push(M, start + 16, start + 17)
  }
  const Q = geometry(position, indices, uv, colors)
  Q.setAttribute('breeze', new Float32BufferAttribute(breeze, 1))
  return Q
}
export function heliconia(variant) {
  const positions = [],
    uv = [],
    indices = [],
    colors = [],
    random = rng(403735 + variant * 19)
  for (let A = 0; A < 7; A++) {
    const r = A * Math.PI + 0.34 * (random() - 0.5),
      a = A / 6,
      Q = 0.72 - 0.47 * a,
      D = 0.66 + 0.34 * random(),
      P = 0.083 + 0.05 * random(),
      c = 0.13 * (random() - 0.5),
      l = positions.length / 3
    for (let U = 0; U <= 11; U++) {
      const h = Math.max(0, (U - 2) / 9),
        g = 1.4 - 1.03 * a - (0.18 + 0.8 * a) * h,
        f = 0.085 * a * Math.min(1, U / 2) + D * h * Math.cos(g),
        u = Q * Math.min(1, U / 2) + D * h * Math.sin(g),
        w = U <= 2 ? 0.016 : 0.004 + P * Math.sin(Math.PI * h ** 0.8) ** 0.64
      for (let d = 0; d <= 4; d++) {
        const p = d * 0.5 - 1,
          B = w * p + c * h * h,
          x = w * (0.24 * Math.abs(p) - 0.58 * p * p + 0.22 * p * Math.sin(6 * h + r)),
          C = f - x * Math.sin(g)
        positions.push(
          C * Math.cos(r) - B * Math.sin(r),
          u + x * Math.cos(g),
          C * Math.sin(r) + B * Math.cos(r),
        )
        uv.push(((A < 2 ? 0 : 1) + 0.5 + p * (U <= 2 ? 0.025 : 0.47)) * 0.25, 0.012 + 0.972 * h)
        const v = 0.64 + 0.16 * h + 0.1 * p
        if ((indices.push(v * 0.86, v, v * 0.68), U && d)) {
          const m = l + 5 * U + d
          colors.push(m - 6, m - 1, m, m, m - 5, m - 6)
        }
      }
    }
  }
  return geometry(positions, colors, uv, indices)
}
export function understorySpecies(x, z, light, fallback) {
  if (x < 195) return fallback
  const patch = 0.5 + 0.26 * Math.sin(x * 0.37 - z * 0.51) + 0.24 * Math.cos(x * 0.63 + z * 0.17),
    basin = (land(x + 2, z) + land(x - 2, z) + land(x, z + 2) + land(x, z - 2)) * 0.25 - land(x, z),
    wet = smooth(-0.27, 0.32, basin)
  return light > 0.09 && patch > 0.23
    ? 'heliconia'
    : patch + 0.33 * wet > 0.88
      ? 'quequeste'
      : fallback === 'fern'
        ? 'fern'
        : wet > 0.6 && patch > 0.31
          ? 'quequeste'
          : 'fern'
}
export function monstera(env, hosts) {
  const random = rng(668810),
    material = env.material('monstera', ['FOLIAGE', 'LOCAL_COLOR', 'DOUBLE', 'RANGE_FADE', 'COMPOUND']),
    vines = []
  for (const o of hosts) {
    if (o.x < 195 || o.h < 11) continue
    const A = nearestTrail(o.x, o.z).distance
    if (
      (A > 3.65 && o.h >= 14 && Math.sin(0.31 * o.x + 0.74 * o.z) > -0.76) ||
      random() > 0.41 ||
      A < 1.97 ||
      A > 5.1
    )
      continue
    const r = random() * 2 * Math.PI,
      a = 5 + Math.floor(6 * random()),
      Q = [onTree(o, 0.043, r, 1.04)]
    vines.push(Q)
    for (let D = 0; D < a; D++) {
      const P = D / (a - 1),
        c = r + 0.8 * Math.sin(D * 0.52),
        l = 0.08 + (0.3 * P + 0.03 * random()) * (15 / o.h),
        U = onTree(o, l, c, 1.04)
      Q.push(U)
      const h = Math.floor(2 * random()) * 2 + (P > 0.43 ? 1 : 0),
        g = 'monstera-' + h
      env.meshes[g] ??= aroid(true, h)
      const f = (0.55 + 0.76 * P) * (0.83 + 0.4 * random())
      env.batch(
        g,
        material,
        U.x,
        U.y,
        U.z,
        f,
        f * (0.84 + 0.29 * random()),
        f * (0.82 + 0.34 * random()),
        o.a - c + (D % 2 ? 0.86 : -0.86),
        [0.74 + 0.35 * random(), 0.85 + 0.35 * random(), 0.66 + 0.28 * random()],
        true,
        false,
      )
    }
  }
  env.flush(30, false)
  return vines
}
export function grassTile(dry, random) {
  return (dry ? 22 : 16) + Math.floor(random * (dry ? 2 : 6))
}
export function swardUV(uv, tile, u, v) {
  uv.push(((tile % 8) + 0.035 + 0.93 * u) / 8, (Math.floor(tile / 8) + 0.035 + 0.93 * v) / 3)
}
export function litter(kind, variant) {
  const grass = kind === 'grass',
    drift = kind === 'drift',
    random = rng(911 + variant * 231 + (grass ? 731 : drift ? 151 : 0)),
    range = (l, U) => l + (U - l) * random(),
    position = [],
    indices = [],
    uv = [],
    colors = [],
    breeze = []
  function vertex(l, U, h, g, f, u, w, d, p, B, x) {
    const C = position.length / 3
    if (
      (position.push(l, U, h),
      swardUV(uv, g, f, u),
      colors.push(...w.map((v) => d * v)),
      grass && breeze.push(u * u * 0.84),
      p && B)
    ) {
      const v = C - x - 2
      indices.push(v, v + 1, C - 1, C - 1, v + 1, C)
    }
  }
  if (grass) {
    const l = [19, 26, 16, 22][variant],
      U = [0.135, 0.19, 0.12, 0.205][variant]
    for (let h = 0; h < l; h++) {
      const g = random(),
        f = g < 0.13,
        u = h * 2.39996 + random() * 0.55,
        w = Math.cos(u),
        d = Math.sin(u),
        p = range(0.51, 1.08) * (f ? 0.71 : 1),
        B = range(0.36, 2.56) + (f ? 0.65 : 0) + (variant === 2 ? 0.36 : 0),
        x = range(-1.6, 1.6),
        C = range(0.009, 0.023) * (variant === 2 ? 1.72 : 1),
        v = U * random(),
        m = range(0.69, 1.12),
        E = grassTile(f, random()),
        y = f ? [0.96, 0.83, 0.68] : [0.69 * m, 0.89 * m, 0.55 * m],
        b = variant === 2 ? 5 : 3
      for (let M = 0; M <= b; M++) {
        const H = M / b,
          I = u + x * H + 0.25,
          k = v + (p * (1 - Math.cos(B * H))) / B,
          z = (p * Math.sin(B * H)) / B - 0.036,
          L = C * (0.015 + 1 - H ** 1.65)
        for (let G = 0; G < 2; G++) {
          const F = G ? 1 : -1
          vertex(
            w * k - Math.sin(I) * L * F,
            z + 0.36 * L * F * Math.sin(I * 2),
            d * k + Math.cos(I) * L * F,
            E,
            G,
            H,
            y,
            (0.15 + 0.86 * Math.sqrt(H)) * (1 + 0.13 * F),
            M,
            G,
            1,
          )
        }
      }
    }
  } else {
    const l = drift ? [10, 15, 8, 12][variant] : 1,
      U = Array.from(
        {
          length: 16,
        },
        (h, g) => g,
      )
    for (let h = 0; h < l; h++) {
      const g = h / l,
        f = range(0.102, 0.235),
        u = drift ? (0.16 + random() * 0.118) * (1 - g * 0.91) : 0,
        w = h * 2.4 + random(),
        d = w + range(-3.14, 3.14),
        p = Math.cos(d),
        B = Math.sin(d),
        x = range(0.129, 0.32) * f,
        C = drift ? U.splice(Math.floor(U.length * random()), 1)[0] : variant * 5,
        v = range(-0.008, 0.027),
        m = range(-0.77, 0.77),
        E = range(0.08, 0.62),
        y = range(0.75, 1.09),
        b = [y, y * range(0.86, 1.09), y * range(0.77, 1.04)],
        M = 5
      for (let H = 0; H <= M; H++) {
        const I = H / M,
          k = Math.sin(I * Math.PI),
          z = Math.cos(w) * u + p * f * (I - 0.5),
          L = Math.sin(w) * u + B * f * (I - 0.5),
          G = 0.006 + (drift ? 0.059 * g : 0) + v * (1 - k)
        for (let F = 0; F <= 2; F++) {
          const R = F - 1,
            S = R * x * (0.45 + 0.76 * k ** 0.43),
            Y = 0.09 * Math.sin(12 * H + R + h)
          vertex(
            z - B * S,
            G + Math.abs(S) * (E + Y) + S * m * (I - 0.5),
            L + p * S,
            C,
            0.5 + S / (2.42 * x),
            I,
            b,
            (0.61 + 0.48 * g + 0.11 * k + 0.07 * R) * (drift ? 1 : 1.45),
            H,
            F,
            2,
          )
        }
      }
    }
  }
  const c = geometry(position, indices, uv, colors)
  if (grass) {
    c.setAttribute('breeze', new Float32BufferAttribute(breeze, 1))
  }
  return c
}
const fernPlates = [
  [169, 975, 178, 108, 83],
  [392, 783, 380, 19, 85],
  [621, 516, 618, 21, 69],
  [590, 993, 570, 518, 69],
  [814, 923, 806, 128, 81],
]
export function fernBrake(variant) {
  const random = rng(27023 + variant * 4051),
    position = [],
    indices = [],
    uv = [],
    colors = [],
    breeze = []
  for (let a = 0; a < 11; a++) {
    const Q = a * 2.4 + random(),
      D = Math.cos(Q),
      P = Math.sin(Q),
      [c, l, U, h, g] = fernPlates[random() < 0.54 ? variant : 3 + (a % 2)],
      f = 0.13 + random() * 0.17,
      u = 0.53 + random() * 0.77,
      w = 0.38 + random() * 0.68
    for (let d = 0; d <= 2; d++) {
      const p = d * 0.5,
        B = w * p,
        x = -0.065 + u * p * (1.49 - p),
        C = 0.21 + 0.63 * p
      for (const v of [-1, 1]) {
        const m = position.length / 3
        position.push(D * B - P * v * f, x + v * f * 0.22, P * B + D * v * f)
        indices.push((c + p * (U - c) + v * g) / 1024, (l + p * (h - l)) / 1024)
        colors.push(0.76 * C, C, 0.6 * C)
        breeze.push(0.42 * p * p)
        if (d && v === 1) {
          uv.push(m - 3, m - 2, m - 1, m - 1, m - 2, m)
        }
      }
    }
  }
  const r = geometry(position, uv, indices, colors)
  r.setAttribute('breeze', new Float32BufferAttribute(breeze, 1))
  return r
}
