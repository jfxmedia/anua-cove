// Original leaf plates for the eastern trail. Texture V increases from base
// to tip. All dimensions below are fractions of one 768 pixel tile.
import { clamp, rng, smooth } from '../src/coast.js'
import { plate } from './leaf-plate.mjs'

const { abs, cos, exp, floor, hypot, max, min, PI, round, sin, sqrt } = Math
const size = 768
const atlas = plate(2 * size)
const random = rng(706154)
const lattice = Float32Array.from({ length: 65536 }, () => random() - 0.5)
const sample = (x, y) => lattice[(x & 255) + 256 * (y & 255)]
function noise(x, y) {
  const i = floor(x),
    j = floor(y)
  const u = smooth(0, 1, x - i),
    v = smooth(0, 1, y - j)
  return (
    ((1 - u) * sample(i, j) + u * sample(i + 1, j)) * (1 - v) +
    ((1 - u) * sample(i, j + 1) + u * sample(i + 1, j + 1)) * v
  )
}
const ridge = (x) => exp(-x * x)
const repeat = (x) => x - round(x)

// Rays share one insertion in the peltate blade. Different lengths and
// the varying angles between them control the depth of each sinus.
// Cecropia peltata
const trumpet = [
  [0.521, 0.975, 0.114],
  [0.821, 0.815, 0.105],
  [0.963, 0.511, 0.099],
  [0.878, 0.176, 0.091],
  [0.637, 0.042, 0.076],
  [0.341, 0.062, 0.081],
  [0.114, 0.181, 0.089],
  [0.035, 0.528, 0.103],
  [0.215, 0.821, 0.098],
]
// Bursera simaruba has opposite pairs and a terminal leaflet. Entries give the insertion on
// the rachis, the tip of the midvein, and the leaflet half-width.
const mature = [
  [0.121, 0.13, 0.21, 0.059],
  [0.119, 0.873, 0.236, 0.056],
  [0.267, 0.044, 0.405, 0.065],
  [0.272, 0.949, 0.415, 0.066],
  [0.421, 0.091, 0.619, 0.067],
  [0.406, 0.916, 0.587, 0.063],
  [0.552, 0.175, 0.795, 0.06],
  [0.565, 0.825, 0.817, 0.068],
  [0.649, 0.449, 0.976, 0.067],
]
const flush = [
  [0.141, 0.062, 0.356, 0.072],
  [0.15, 0.902, 0.263, 0.062],
  [0.339, 0.04, 0.556, 0.078],
  [0.321, 0.964, 0.515, 0.077],
  [0.517, 0.157, 0.795, 0.071],
  [0.505, 0.853, 0.757, 0.076],
  [0.614, 0.538, 0.969, 0.079],
]
function paint(tile) {
  const peltate = tile === 0,
    grape = tile === 1,
    pinnate = tile > 1
  const aspect = pinnate ? 0.75 : 1
  const tone = [
    [85, 135, 60],
    [69, 116, 67],
    [73, 126, 47],
    [105, 147, 52],
  ][tile]
  const area = size * size
  const edge = new Float32Array(area).fill(-1)
  const relief = new Float32Array(area)
  const light = new Float32Array(area)
  const rgb = new Uint8ClampedArray(3 * area)
  const rachis = (v) => (tile === 2 ? 0.028 : -0.032) * sin(6 * (v - 0.02))
  function blade(x, y, tipX, tipY, width, stalk = false) {
    const dx = (tipX - x) * aspect,
      dy = tipY - y
    const length = hypot(dx, dy),
      tx = dx / length,
      ty = dy / length
    const bend = stalk ? 0 : grape ? 0.011 : (random() - 0.5) * 0.039
    const gain = 0.92 + random() * 0.15
    const upper = min(size, (max(y, tipY) + width * 1.6) * size)
    for (let j = max(0, floor((min(y, tipY) - width * 1.6) * size)); j < upper; j++) {
      for (let i = 0; i < size; i++) {
        const u = (i + 0.5) / size,
          v = (j + 0.5) / size
        const a = (u - x) * aspect,
          b = v - y
        const t = (a * tx + b * ty) / length
        if (t < (grape ? -0.026 : -0.01) || t > 1.005) continue
        const s = clamp(t)
        const curve = stalk ? aspect * rachis(v) : bend * sin(PI * s) * (1 - 0.34 * cos(7 * s))
        const cross = a * ty - b * tx - curve
        const d = abs(cross)
        if (d > 1.42 * width) continue
        const k = j * size + i
        const fine = noise(164 * u, 211 * v)
        const dust = noise(518 * u, 519 * v)
        const speck = noise(53 * u, 67 * v)
        const mottling = noise(9 * u, 8 * v) + 0.7 * noise(31 * u, 24 * v)
        const worn = 0.011 * speck + 0.005 * fine + 0.002 * dust
        const veinWidth = (pinnate ? 0.0019 : grape ? 0.0061 : 0.0038) * (1.19 - 0.88 * s)
        let span
        if (stalk) span = width * (1 - 0.57 * s)
        else if (grape) {
          // Coccoloba uvifera has a slight heart-shaped notch at the petiole.
          const h = t + (0.022 * (1 - ridge(d * 20)) + 0.002) * (1 - s)
          if (h <= 0) continue
          span = width * sqrt(4 * h * (1 - h)) * (1.05 - 0.1 * s)
        } else if (peltate) {
          span = width * (0.71 + 0.42 * smooth(0.22, 0.64, s)) * sqrt(1 - s ** 5)
          span *= 1 - 0.7 * smooth(0.81, 1, s)
        } else {
          const bladeT = clamp((s - 0.078) / 0.922)
          span = max(1.27 * veinWidth, width * sin(PI * bladeT) ** 0.79 * (1.2 - 0.48 * s))
        }
        const ripple = sin(s * 23 + 9 * cross) * 0.025 + 0.017 * sin(s * 46 + 17 * cross)
        if (!stalk) span += span * ripple + worn * smooth(0.01, 0.045, span)
        const base = grape ? 0.03 : peltate || stalk ? 0.004 : 0.0015
        const inside = min(span - d, (1 - t) * length, t * length + base)
        if (inside < -0.002 || inside <= edge[k]) continue
        edge[k] = inside
        const across = clamp(d / max(0.001, span))
        const mid = ridge(d / veinWidth)
        const stem = stalk || (pinnate && s < 0.085)
        // The larger side veins arch toward the margin. A finer network
        // branches between them and merges into the raised leaf edge.
        const rate = grape ? 7.1 : peltate ? 11 : 9
        const along = s - (d / length) * (0.48 + 0.32 * across) - 0.006 * sin(d * 24 + s * 9)
        const row = rate * along + (cross > 0 ? 0.09 : -0.09) + 0.12 * sin(13 * along) + 0.04 * speck
        const reach = smooth(0, 1.2 * veinWidth, d) * smooth(1, 0.71, across) * smooth(0.02, 0.17, s)
        const lateral = ridge(repeat(row) / (grape ? 0.024 : 0.041)) * reach
        const net = ridge(repeat(75 * cross + 0.28 * sin(6 * row) + 0.73 * speck + 0.28 * fine) / 0.1)
        const minor = ridge(repeat(4.1 * row + 0.36 * speck + 0.18 * fine) / 0.12)
        const tissue = 0.063 * minor + 0.046 * net
        const lip = smooth(0.005, 0.001, inside)
        const rib = stem ? 0.53 + mid * 0.46 : mid + lateral * 0.57 + tissue + lip * 0.18
        const amber = smooth(0.32, 0.65, speck + 0.31 * fine + 0.23 * across ** 6)
        const flushRed = tile === 3 ? smooth(0.32, 1, v) * (0.81 + 0.41 * mottling) : 0
        const furrow = ridge((d - veinWidth * 2.1) / (veinWidth * 1.5))
        const pigment =
          gain *
          (0.89 +
            0.13 * s +
            0.28 * mottling +
            0.135 * speck +
            0.086 * fine +
            0.096 * dust +
            0.046 * sin(row * 6.28) * reach -
            0.13 * furrow)
        rgb[3 * k] = tone[0] * pigment + (grape ? 109 : 86) * rib + 54 * amber + 66 * flushRed
        rgb[3 * k + 1] = tone[1] * pigment + (grape ? -29 : 56) * rib - 16 * amber - 60 * flushRed
        rgb[3 * k + 2] = tone[2] * pigment + 22 * rib - 13 * amber - 7 * flushRed
        relief[k] =
          1.7 * mid -
          0.38 * furrow +
          0.76 * lateral +
          tissue +
          0.19 * lip +
          0.22 * sin(row * 6.28) * reach +
          0.61 * mottling +
          0.16 * speck +
          0.074 * fine
        light[k] = (grape ? 0.54 : 0.76) + 0.1 * s - 0.54 * rib - 0.18 * amber
      }
    }
  }
  if (peltate) {
    for (const lobe of trumpet) blade(0.5, 0.38, ...lobe)
  } else if (grape) blade(0.5, 0.03, 0.494, 0.975, 0.439)
  else {
    const sprig = tile === 2 ? mature : flush
    const finish = sprig.at(-1)[0]
    blade(0.5, 0.02, 0.5, finish + 0.005, 0.008, true)
    for (const [y, ...shape] of sprig) blade(0.5 + rachis(y), y, ...shape)
  }
  // Preserve the same tiny scars in the colour, relief and transmitted sunlight.
  for (let i = 0; i < 170; i++) {
    const x = 12 + floor(random() * (size - 24)),
      y = 12 + floor(random() * (size - 24))
    if (edge[x + size * y] <= 0) continue
    const r = 0.52 + 5.6 * random() ** 5
    for (let j = -8; j <= 8; j++)
      for (let h = -8; h <= 8; h++) {
        const k = x + h + size * (y + j)
        const f = hypot(h, j * 1.27) / r
        const spot = smooth(1.04, 0.47, f)
        const halo = ridge((f - 0.81) / 0.18)
        rgb[k * 3] += 45 * halo - 7 * spot
        rgb[k * 3 + 1] -= 63 * spot
        rgb[k * 3 + 2] -= 25 * spot
        relief[k] -= 0.36 * spot
        light[k] -= 0.28 * spot
      }
  }
  for (let j = 1; j < size - 1; j++)
    for (let i = 1; i < size - 1; i++) {
      const k = i + j * size
      const alpha = clamp(0.5 + size * edge[k])
      if (alpha === 0) continue
      atlas.ink(
        i + (tile % 2) * size,
        j + floor(tile / 2) * size,
        alpha,
        rgb[k * 3],
        rgb[k * 3 + 1],
        rgb[k * 3 + 2],
        0.51 * (relief[k - 1] - relief[k + 1]),
        0.51 * (relief[k - size] - relief[k + size]),
        light[k],
      )
    }
}
for (let tile = 0; tile < 4; tile++) paint(tile)
await atlas.save('ridge')
