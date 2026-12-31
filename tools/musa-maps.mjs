// Original seamless-inset 2K atlas. Two live blade ages, a dry blade and a fibrous sheath.
// Texture +V is the growth direction. Store the GL normal with green up.
import sharp from 'sharp'
import { sourceMap } from './leaf-materials.mjs'
import { rng, smooth, clamp } from '../src/coast.js'
const N = 2048,
  stripe = N / 4
const { sin, cos, exp, abs, floor, round, PI } = Math
const random = rng(7034)
const seeds = Float32Array.from({ length: 256 * 256 }, () => random() - 0.5)
function noise(x, y) {
  const a = floor(x),
    b = floor(y)
  const f = smooth(0, 1, x - a),
    g = smooth(0, 1, y - b)
  const cell = (i, j) => seeds[(i & 255) + 256 * (j & 255)]
  return (
    (cell(a, b) * (1 - f) + cell(a + 1, b) * f) * (1 - g) +
    (cell(a, b + 1) * (1 - f) + cell(a + 1, b + 1) * f) * g
  )
}
const color = Buffer.alloc(N * N * 4),
  normal = Buffer.alloc(N * N * 4)
const height = new Float32Array(N * N)
const byte = (v) => Math.min(255, Math.max(0, round(v)))
const line = (x) => exp(-x * x)
for (let layer = 0; layer < 4; layer++) {
  const splits = Array.from({ length: [0, 7, 39, 0][layer] }, () => ({
    side: random() < 0.5 ? -1 : 1,
    at: 0.06 + 0.91 * random(),
    depth: 0.06 + 0.83 * random(),
    size: 0.001 + 0.005 * random(),
  }))
  for (let y = 0; y < N; y++)
    for (let j = 0; j < stripe; j++) {
      const i = y * N + layer * stripe + j
      const t = y / N,
        u = (2 * j) / stripe - 1,
        m = abs(u)
      const cloud = noise(u * 3, 8 * t) + 0.57 * noise(8 * u, 33 * t) + 0.22 * noise(35 * u, 110 * t)
      const fine = noise(j * 0.26, y * 0.31)
      const spots = smooth(0.29, 0.49, noise(j * 0.135, y * 0.11) + 0.21 * fine)
      let r,
        g,
        b,
        relief,
        alpha = 255
      if (layer === 3) {
        const s = 3.8 * u + 0.82 * t + 0.45 * sin(6 * t + u) + 0.19 * cloud
        const strand = noise(175 * u, 5 * t) + 0.47 * noise(j, y * 0.11)
        const seam = line((s - round(s)) / 0.063)
        const fiber = 0.47 * sin(2 * PI * s) - 1.2 * seam + 0.41 * strand
        const husk = smooth(0.16, 0.77, 0.82 - t + 0.34 * cloud + 0.24 * fiber + 0.3 * strand)
        const wash = 1 + 0.17 * cloud + 0.19 * strand + 0.06 * fiber - 0.25 * spots
        r = (151 + 9 * husk) * wash
        g = (174 - 73 * husk) * wash
        b = (79 - 21 * husk) * wash
        normal[i * 4 + 3] = 64
        relief = 0.32 * strand + 0.37 * fiber + 0.1 * cloud
      } else {
        const arc = t - m * (0.046 + 0.046 * t) + 0.015 * m * m + 0.0025 * noise(m * 4, t * 19)
        // Irregular veins branch from the midrib into finer parallel striations.
        // Offset the two banks and let the ribs tighten toward the tip.
        const bank = u < 0 ? 0.37 : 0
        const wave =
          arc * (77 + 6 * layer + 12 * arc) +
          bank +
          0.37 * noise(arc * 37, bank) +
          0.21 * noise(m * 2, arc * 9)
        const vein = line((wave - round(wave)) / 0.092)
        const pleat = cos(wave * 2 * PI + 0.34) * (0.61 + 0.64 * noise(arc * 61, m))
        const stria = noise(arc * 1250, m * 3)
        const rib = line((u + 0.004 * sin(16 * t)) / (0.052 - 0.043 * t))
        const rim = smooth(0.942, 1, m + 0.025 * cloud + 0.014 * fine)
        const freckles = spots * (0.3 + 0.7 * m) * (0.25 + layer * 0.56)
        const rust = clamp(
          rim * (0.24 + 0.34 * layer) +
            freckles +
            0.87 * smooth(0.11, 0.55, cloud + 0.14 * fine) * smooth(0.6, 1, m) * layer * 0.46,
        )
        const tone =
          1 + 0.25 * cloud + 0.051 * pleat + 0.077 * vein + 0.17 * stria + 0.048 * fine + 0.088 * u
        r = (78 - 15 * layer + rib * 92 + rust * 57) * tone
        g = (147 - 19 * layer + rib * 64 - rust * 24) * tone
        b = (48 + layer * 3 + rib * 24 - rust * 31) * tone
        if (layer === 2) {
          const bleach = clamp(0.56 + 0.83 * cloud + 0.34 * stria - freckles - rim)
          r = (101 + 92 * bleach + 41 * rib) * tone
          g = (61 + 81 * bleach + 34 * rib) * tone
          b = (29 + 52 * bleach + 16 * rib) * tone
          if (m > 0.88 + 0.16 * noise(arc * 43, bank) + 0.09 * fine) alpha = 0
        }
        relief =
          0.66 * vein +
          0.39 * pleat +
          0.22 * stria +
          0.085 * fine +
          3.7 * rib +
          0.19 * cloud -
          rust * 0.46
        // The blade thins away from the petiole, with a darker central
        // rib, transverse veins and dry margins in the transmission mask.
        const light = clamp(
          0.76 + 0.17 * t - (layer === 2 ? 0.45 : 0.09 * layer) - 0.69 * rib - 0.26 * vein - 0.39 * rust,
        )
        normal[4 * i + 3] = 64 + 12 * round(15 * light)
        for (const split of splits) {
          if (u * split.side < split.depth) continue
          const gap = abs(arc - split.at + 0.00042 * fine)
          const width = split.size * ((m - split.depth) / (1 - split.depth)) ** 1.8 + 0.00025
          if (gap < width) alpha = 0
          if (gap < width + 0.001) {
            g *= 0.73
            r += 33
            relief -= 0.5
          }
        }
      }
      color[4 * i] = byte(r)
      color[4 * i + 1] = byte(g)
      color[4 * i + 2] = byte(b)
      color[4 * i + 3] = alpha
      height[i] = relief
    }
}
for (let i = 0; i < N * N; i++) {
  const dx = i % stripe === 0 || i % stripe === stripe - 1 ? 0 : (height[i - 1] - height[i + 1]) * 0.55
  const dy = i < N || i >= N * (N - 1) ? 0 : (height[i + N] - height[i - N]) * 0.39
  const s = 127 / Math.hypot(dx, dy, 1)
  normal[4 * i] = byte(128 + s * dx)
  normal[4 * i + 1] = byte(128 + s * dy)
  normal[4 * i + 2] = byte(128 + s)
}
for (const [data, channels, suffix] of [
  [color, 4, ''],
  [normal, 4, '-n'],
])
  await sharp(data, { raw: { width: N, height: N, channels } })
    .webp({ quality: 92, alphaQuality: 100 })
    .toFile(sourceMap('musa' + suffix))
