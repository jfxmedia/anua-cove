// Original botanical plates. Draw in growth coordinates, building a relief
// field alongside the pigment. No external imagery or network inputs.
import sharp from 'sharp'
import { sourceMap } from './leaf-materials.mjs'
import { smooth, clamp, rng } from '../src/coast.js'
import { atlasSize as N, plates } from '../src/herbarium.js'

const { sin, cos, exp, abs, floor, round, PI, max, min, sqrt } = Math
const rand = rng(79795)
const lattice = Float32Array.from({ length: 65536 }, () => rand() - 0.5)
function noise(x, y) {
  const i = floor(x),
    j = floor(y),
    u = smooth(0, 1, x - i),
    v = smooth(0, 1, y - j)
  const at = (x, y) => lattice[(x & 255) + 256 * (y & 255)]
  return (
    ((1 - u) * at(i, j) + u * at(i + 1, j)) * (1 - v) +
    ((1 - u) * at(i, j + 1) + u * at(i + 1, j + 1)) * v
  )
}
const color = Buffer.alloc(N * N * 4),
  normal = Buffer.alloc(N * N * 4)
const relief = new Float32Array(N * N)
const byte = (x) => min(255, max(0, round(x)))
const ridge = (x) => exp(-x * x)
const repeat = (x) => x - round(x)
const edges = (d, width) => clamp(0.5 + d * width)

// Opposite to alternate lobes on a continuous rachis. Fertile fronds
// have little paired rows of amber sori underneath, dimples on the face.
function fern(id, u, t, fine, cloud) {
  const young = id === 'young',
    lace = id === 'maidenhair',
    spike = id === 'spike'
  const count = young ? 8 : lace ? 13 : spike ? 10 : 12
  const v = (t - (spike ? 0.07 : lace ? 0.19 : 0.155)) * (count / (spike ? 0.87 : lace ? 0.735 : 0.77))
  const x = u + 0.024 * sin(t * 7 + count) + 0.007 * sin(21 * t)
  const r = abs(x),
    side = x > 0 ? 1 : -1
  const shift = (side === 1 ? 0 : 0.26) + 0.08 * sin(2.4 * v + side)
  const p = v - shift - r * (0.52 + 1.26 * t * t) - r * r * 0.23
  const j = round(p),
    f = j / count
  const span =
    (0.8 + 0.1 * sin(2.2 * j + side) + 0.03 * sin(11 * j)) * (1 - 0.68 * f ** 4) * (1 + 0.07 * side)
  const z = r / max(0.06, span)
  const d = p - j + 0.027 * cloud + 0.012 * fine
  const lobe = lace ? 0.14 + 0.33 * sqrt(clamp(z)) : 0.407 + 0.052 * sin(z * PI * 1.48)
  const width = lobe * sqrt(clamp((1 - z) * (lace ? 9 : 5))) * (1 - 0.04 * f)
  const stem = (spike ? 0.065 : 0.034) * (1 - 0.58 * t)
  const joins = lace ? 0.118 : 0.13 + 0.14 * f
  const stemWidth = stem + (j >= 0 && !lace && v > -0.31 ? joins * sqrt(clamp(1 - abs(d) * 1.4)) : 0)
  const mid = ridge(x / stem)
  const tip = (t - 0.935) / 0.058
  const crown = (spike ? 0.11 : 0.12) * sqrt(clamp(1 - tip * tip))
  const venation = 8 * z - 1.79 * abs(d) - 1.8 * d * d + 0.14 * cloud
  const vein = ridge(repeat(venation) / 0.098)
  const margin = (lace ? 0.045 * cos(63 * d) : 0) + 0.014 * fine
  let cut =
    j < 0 || j > count ? -1 : min((width - abs(d + (lace ? 0.19 * z : 0))) * 0.24, span - r + margin)
  if (spike && cut > -0.14) {
    const bud = repeat(11 * z - abs(d) * 1.8)
    cut = min(cut, (0.36 + 0.105 * cos(2 * PI * bud) - abs(d)) * 0.26)
  }
  const mask = max(min(cut, 4 * (0.983 - t)), min(stemWidth - r, 2.8 * (0.975 - t)), crown - r)
  const costa = ridge(d / (0.036 + 0.038 * clamp(1 - z))) * smooth(0.015, 0.19, z)
  const rim = ridge(mask / 0.014)
  const spots =
    id === 'mature'
      ? ridge((abs(d) - 0.206) / 0.059) *
        ridge(repeat(6.2 * z + 0.12 * side) / 0.17) *
        smooth(0.31, 0.46, z)
      : 0
  const fresh = young || spike
  const rib = mid + 0.66 * costa + 0.24 * vein
  const wash =
    1 + 0.22 * cloud + 0.106 * fine + 0.12 * sin(j * 7.83 + side) + 0.08 * cos(d * 6) + 0.17 * rim
  const woody = (lace ? 1 : 0.6) * (1 - smooth(0.12, 0.24, t))
  const b = (fresh ? 50 : 57) + 9 * vein
  return [
    ((fresh ? 115 : 70) + 24 * t + rib * 62 + spots * 49) * wash,
    ((fresh ? 178 : 145) + 15 * t + rib * 40 - spots * 34 - woody * 98) * wash,
    b * wash,
    1.74 * mid + 1.12 * costa + 0.46 * vein + 0.59 * cos(d * 5) + 0.62 * spots + 0.42 * rim,
    edges(mask, 180),
    (fresh ? 0.98 : 0.84) - 0.76 * mid - 0.49 * costa - 0.19 * vein - 0.25 * spots,
  ]
}
function leaf(id, u, t, fine, cloud, x, y) {
  const m = abs(u)
  if (id === 'moss') {
    const pad = noise(17 * u, 28 * t) + 0.68 * noise(43 * u, 70 * t) + 0.27 * cloud
    const glow = clamp(0.54 + 0.91 * pad + 0.34 * fine)
    return [
      45 + 85 * glow,
      67 + 95 * glow,
      32 + 20 * glow,
      1.99 * pad + 0.48 * fine,
      edges(0.925 + pad * 0.22 - Math.hypot(u, t * 2 - 1), 39),
      0,
    ]
  }
  if (id === 'coin' || id === 'fallen') {
    const litter = id === 'fallen'
    const span = (litter ? 0.85 : 0.96) * sin(t * PI) ** (litter ? 0.79 : 0.56)
    const shape = span * (1 - 0.12 * sin(t * 6)) + 0.036 * cloud + 0.012 * fine
    const cross = t - m * (0.23 + 0.12 * t) + 0.087 * m * m
    const lateral = ridge(repeat(cross * (litter ? 12 : 6) + 0.061 * cloud) / 0.05)
    const rib = ridge(u / (0.037 - 0.016 * t)),
      edge = ridge((m - shape) / 0.021)
    const tan = smooth(0.06, 0.28, cloud + 0.26 * fine)
    const wash = 1 + 0.35 * cloud + 0.1 * fine + 0.3 * rib + 0.15 * lateral + 0.27 * edge
    return [
      litter ? (154 - 56 * tan) * wash : (71 + 30 * t) * wash,
      litter ? (94 - 39 * tan) * wash : (135 + 18 * t) * wash,
      litter ? 39 * wash : 66 * wash,
      2.46 * rib + 0.67 * lateral + 0.37 * edge - 0.24 * tan,
      edges(max(shape - m, 0.025 - m), 146),
      litter ? 0.06 : 0.39 - 0.32 * rib - 0.12 * lateral,
    ]
  }
  // Straps and bracts taper in the mesh. Fine parallel conducting
  // bundles and tiny scales pick up the highlights across the folds.
  const air = id === 'air',
    red = id === 'bract'
  const fibers = noise(u * 68 + 1.1 * sin(3 * t + u), t * 8) + 0.52 * noise(x * 0.59, y * 0.035)
  const vein = cos((u + 0.039 * sin(t * 7 + u)) * 43)
  const mid = ridge(u / 0.074),
    edge = smooth(0.86, 0.98, m)
  const scales = air ? clamp((noise(x * 0.42, y * 0.38) + 0.18) * 2) : 0
  const wear = red ? 0 : smooth(0.28, 0.5, 0.6 * cloud + 0.7 * fine) * smooth(0.12, 0.75, t)
  const rust = smooth(0.929, 0.994, t + 0.046 * cloud + 0.021 * fine)
  const wash =
    1 + 0.145 * fibers + 0.15 * cloud + 0.041 * vein + 0.077 * fine - 0.32 * wear + 0.16 * edge
  const h = 0.58 * fibers + 0.13 * vein + 0.89 * mid + 0.24 * edge + 0.26 * scales - 0.22 * wear
  if (red)
    return [
      (215 + 30 * t) * wash,
      (33 + 61 * t + 32 * mid + 19 * edge) * wash,
      (37 - 17 * t) * wash,
      h,
      1,
      0.63 - 0.38 * mid,
    ]
  return [
    ((air ? 101 : 53) + 34 * mid + 24 * t + 34 * scales + 52 * rust) * wash,
    ((air ? 145 : 131) + 26 * mid + 18 * t + 22 * scales - 51 * rust) * wash,
    ((air ? 95 : 59) + 38 * scales + 10 * mid - 28 * rust) * wash,
    h,
    1,
    (air ? 0.42 : 0.28) + 0.23 * t - 0.23 * mid - 0.26 * rust,
  ]
}
const gutter = 8
for (const [id, [ox, oy, w, h]] of Object.entries(plates)) {
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y + oy) * N + x + ox
      const u = 2 * clamp((x - gutter) / (w - 2 * gutter)) - 1,
        t = clamp((y - gutter) / (h - 2 * gutter))
      const fine = noise(0.38 * x, 0.41 * y)
      const cloud =
        noise(u * 4, t * 9) + 0.58 * noise(u * 11, t * 18) + 0.34 * noise(x * 0.097, y * 0.082)
      const [r, g, b, height, a, light] =
        oy === 0 ? fern(id, u, t, fine, cloud) : leaf(id, u, t, fine, cloud, x, y)
      color.set([byte(r), byte(g), byte(b), byte(255 * a)], 4 * i)
      // Keep normal RGB accurate even on the least translucent tissue.
      normal[i * 4 + 3] = 64 + 12 * round(15 * clamp(light))
      relief[i] = height + 0.13 * fine + 0.23 * cloud
    }
}
// Derive GL normals in unflipped texture coordinates, with green pointing up.
for (let i = 0; i < N * N; i++) {
  const dx = (relief[i - 1] - relief[i + 1]) * 0.47 || 0
  const dy = (relief[i + N] - relief[i - N]) * 0.47 || 0
  const k = 127 / Math.hypot(dx, dy, 1)
  normal.set([byte(128 + k * dx), byte(128 + k * dy), byte(128 + k)], i * 4)
}
for (const [data, channels, suffix] of [
  [color, 4, ''],
  [normal, 4, '-n'],
])
  await sharp(data, { raw: { width: N, height: N, channels } })
    .webp({ quality: 91, alphaQuality: 100 })
    .toFile(sourceMap('epiphyte' + suffix))
