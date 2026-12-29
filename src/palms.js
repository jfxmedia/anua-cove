// Cocos nucifera. One material / draw per spatial cell, even for the fruit
// and the hanging pinnae. Atlas coordinates match tools/palm-maps.mjs.
import { rng } from './coast.js'
const { sin, cos, PI, abs, max, floor } = Math
const turn = 2.399963

// Stitch two adjacent rows. End points stay distinct at the tapered tips.
function point(g, x, y, z, u, v, color, gain, bend, row = 0) {
  const k = g.P.length / 3
  g.P.push(x, y, z)
  g.U.push(u, v)
  g.C.push(color[0] * gain, color[1] * gain, color[2] * gain)
  g.B.push(bend)
  if (row) g.I.push(k - row - 1, k - row, k, k - row - 1, k, k - 1)
}

// The last eighth is solid fibrous tissue. Wrap it around swollen sheaths,
// fruit stalks and three-ridged drupes. All cling to the rigid crown head.
function spindle(g, x, y, z, a, reach, dy, radius, color, fruit = false) {
  const n = fruit ? 7 : 4,
    rows = fruit ? 5 : 2
  const ca = cos(a),
    sa = sin(a),
    len = Math.hypot(dy, reach)
  for (let i = 0; i <= rows; i++) {
    const t = i / rows
    const r = radius * (fruit ? 0.085 + 0.915 * sin(PI * t) ** 0.65 * (1.16 - 0.28 * t) : 1 - 0.74 * t)
    for (let j = 0; j <= n; j++) {
      const b = (2 * PI * j) / n,
        d = r * (1 + 0.11 * sin(b * 3))
      const across = d * sin(b),
        along = reach * t + (d * cos(b) * dy) / len
      point(
        g,
        x + along * ca - across * sa,
        y + dy * t - (d * cos(b) * reach) / len,
        z + along * sa + across * ca,
        0.882 + (0.109 * j) / n,
        0.01 + 0.98 * t,
        color,
        0.68 + 0.19 * t + 0.1 * cos(b),
        0,
        i && j ? n + 1 : 0,
      )
    }
  }
}

export function ribRadius(t) {
  return 0.004 + 0.032 * (1 - t) ** 1.35
}

export function coconut(g, x, y, z, R, near, compact, rand, exposed, onFrond) {
  const count = near ? 23 : compact ? 11 : 16,
    offset = rand() * 2 * PI
  // A separate stream for sub-leaf detail keeps the planting survey stable.
  const detail = rng(Math.round(offset * 1e7))
  const close = near || exposed
  for (let i = 0; i < count; i++) {
    const f = i / (count - 1),
      a = offset + i * turn + rand() * 0.39,
      A = cos(a),
      B = sin(a)
    const length = R * (0.74 + 0.35 * sin(PI * f) + 0.17 * rand())
    const width = R * (0.171 + 0.068 * rand()) * (0.6 + 0.4 * Math.min(1, 4 * f))
    const pitch = 1.42 - 1.72 * f + 0.23 * (rand() - 0.45),
      drop = 0.34 + 0.86 * Math.sqrt(f) + 0.42 * rand()
    const sweep = (rand() - 0.5) * 1.22,
      twist = (rand() - 0.5) * 1.14
    const dry = f > 0.92 && rand() < 0.83
    const hue = dry
      ? [1.84, 0.87, 0.55]
      : [0.88 + 0.42 * rand(), 0.91 + 0.26 * rand(), 0.78 + 0.38 * rand()]
    const steps = near ? (compact ? 8 : 12) : 6,
      cols = near ? 4 : 2
    const panel = dry || detail() < 0.23 + 0.43 * f ? 1 : 0
    const individual = close && i >= count - (near ? 6 : 4) && i < count - 1
    const N = individual ? 16 : steps
    const base = y + 0.115 - 0.36 * f
    // Integrate the tangent instead of compressing the whole leaf into a
    // parabola. Older ribs turn down past horizontal under their own weight.
    const rib = []
    let reach = 0,
      height = base
    for (let j = 0; j <= N; j++) {
      const t = j / N,
        angle = pitch - drop * (max(0, j - 0.5) / N) ** 1.11
      if (j) {
        reach += (cos(angle) * length) / N
        height += (sin(angle) * length) / N
      }
      rib.push([reach, height, sweep * t * t])
    }
    function emit(d, h, side, u, v, gain, bend, row) {
      point(g, x + A * d - B * side, h, z + B * d + A * side, u, v, hue, gain, bend, row)
    }
    const first = g.B.length
    for (let j = 0; j <= steps; j++) {
      const t = j / steps
      for (let b = 0; b <= cols; b++) {
        const v = (2 * b) / cols - 1,
          shade = (0.58 + 0.43 * t + 0.115 * rand()) * (1 - 0.13 * f)
        if (individual) continue
        const [d, h, s] = rib[j]
        const roll = twist * (0.18 + 0.84 * t) + 0.12 * sin(8 * t + a)
        const edge = abs(v) ** 1.58 * (0.18 + 0.64 * t + 0.12 * sin(16 * t + a + v))
        emit(
          d + v * v * 0.038 * t,
          h + width * (v * roll - edge),
          s + width * v * (1 - 0.21 * t),
          (panel + 0.5 + 0.496 * v) * 0.375,
          0.001 + 0.998 * t,
          shade,
          t * t,
          j && b ? cols + 1 : 0,
        )
      }
    }
    if (!individual) {
      onFrond?.(g, first + cols / 2, cols + 1, N, i + 1, dry)
      continue
    }
    // The lowest skirt is seen edge-on. Give each pinna its own silhouette
    // and droop, growing directly from a tapering, triangular rachis.
    for (let j = 0; j <= N; j++) {
      const t = j / N,
        [d, h, s] = rib[j],
        r = ribRadius(t)
      for (let k = 0; k < 4; k++) {
        const ang = (2 * PI * k) / 3
        emit(
          d,
          h + r * cos(ang),
          s + r * sin(ang),
          0.885 + 0.034 * k,
          0.04 + 0.91 * t,
          0.69 + 0.22 * t,
          t * t,
          j && k ? 4 : 0,
        )
      }
    }
    const pairs = floor(43 + length * 4)
    for (const side of [-1, 1])
      for (let b = 0; b < pairs; b++) {
        const q = (b + 0.3 + 0.36 * detail()) / pairs,
          t = 0.126 + q * 0.866
        const j = floor(t * N),
          blend = t * N - j
        const d = rib[j][0] * (1 - blend) + rib[j + 1][0] * blend
        const h = rib[j][1] * (1 - blend) + rib[j + 1][1] * blend
        const s = rib[j][2] * (1 - blend) + rib[j + 1][2] * blend
        const tilt = pitch - drop * t ** 1.11
        const size =
          width *
          (0.43 + 0.72 * sin(PI * q ** 0.73) ** 0.62) *
          (0.85 + 0.27 * detail()) *
          (detail() < 0.04 ? 0.42 : 1)
        const along = size * (0.12 + 0.42 * q + 0.16 * detail())
        const fall = size * (0.47 + 0.4 * detail() + 0.18 * sin(12 * t + side))
        const roll = twist * t * side + 0.32 * (detail() - 0.5)
        const half = (0.013 + 0.012 * detail()) * (1 - 0.25 * q)
        const value = 0.73 + 0.23 * detail() + 0.07 * t
        const panelU = 0.75 + 0.0625 * floor(detail() * 2)
        for (let k = 0; k <= 3; k++) {
          const p = k / 3,
            l = size * p,
            angle = tilt + roll * 0.7 * p
          for (const e of [-1, 1]) {
            const w = half * e * (k === 0 ? 0.55 : k === 3 ? 0.045 : 1 - 0.19 * p)
            emit(
              d + along * p * cos(tilt) + w * cos(angle),
              h + along * p * sin(tilt) + l * (roll + 0.14) - fall * p * p + w * sin(angle),
              s + side * l * (0.99 - 0.32 * p * p),
              panelU + 0.03125 + 0.028 * e,
              0.006 + 0.988 * p,
              value * (1 + 0.08 * e - 0.09 * p),
              t * t + 0.19 * p * p,
              k && e > 0 ? 2 : 0,
            )
          }
        }
      }
    // The first vertex of each triangular row is on top of the rib.
    onFrond?.(g, first, 4, N, i + 1, dry, pairs)
  }
  const sheath = [1.16, 0.96, 0.91]
  for (let i = 0; i < (close ? 10 : 5); i++) {
    const a = offset + i * turn
    spindle(g, x, y - 0.47, z, a, 0.16 + 0.18 * detail(), 0.25 + 0.37 * detail(), 0.097, sheath)
  }
  if (close && detail() < 0.74) {
    const a = offset + 2.8
    for (let i = 0; i < 2; i++) {
      const az = a + 2.21 * i
      spindle(g, x, y - 0.08, z, az, 0.4, -0.18, 0.052, sheath)
      for (let j = 0; j < 5; j++) {
        const dir = az + (j - 2) * 0.22,
          d = 0.29 + 0.08 * (j % 2)
        const age = detail()
        spindle(
          g,
          x + cos(dir) * d,
          y - 0.2 - 0.07 * (j % 2),
          z + sin(dir) * d,
          dir,
          0.14 + 0.13 * detail(),
          -0.15 - 0.08 * detail(),
          0.098 + 0.026 * detail(),
          [1.45 - 0.39 * age, 1.04 + 0.37 * age, 0.68],
          true,
        )
      }
    }
  }
}
