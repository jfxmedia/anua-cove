// Botanical texture study. Each quarter has its own venation, cuticle,
// pigmentation, edge scars and pattern of water retention. Coordinates
// run up the midrib rather than across the rectangular silhouette.
import sharp from 'sharp'
import { clamp, rng, smooth } from '../src/coast.js'
const { cos, sin, exp, sqrt, abs, max, min, floor, hypot, PI } = Math
const N = 640,
  W = N * 2,
  R = rng(218350),
  n = W * W
const color = new Uint8ClampedArray(4 * n),
  normal = new Uint8ClampedArray(4 * n)
const channel = new Float32Array(n),
  droplets = new Float32Array(n)
function noise(size) {
  const samples = Float32Array.from({ length: size * size }, () => R() - 0.5)
  const get = (x, y) => samples[((x + size) % size) + ((y + size) % size) * size]
  return (x, y) => {
    x *= size
    y *= size
    const i = floor(x),
      j = floor(y),
      a = smooth(0, 1, x - i),
      b = smooth(0, 1, y - j)
    return (
      (1 - b) * ((1 - a) * get(i, j) + a * get(i + 1, j)) +
      b * ((1 - a) * get(i, j + 1) + a * get(i + 1, j + 1))
    )
  }
}
const [cloud, mottle, freckle, pore] = [4, 17, 51, 206].map(noise)
const gauss = (x) => exp(-x * x)
const byte = (i, base, gain, red, green, blue, alpha = 255) => {
  color[4 * i] = base[0] * gain + red
  color[4 * i + 1] = base[1] * gain + green
  color[4 * i + 2] = base[2] * gain + blue
  color[4 * i + 3] = alpha
}
for (let species = 0; species < 4; species++) {
  const offset = (species % 2) * N + (species >> 1) * W * N
  const old = species === 3
  const tint = [
    [81, 123, 47],
    [49, 99, 54],
    [85, 128, 54],
    [152, 94, 42],
  ][species]
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const k = offset + i + j * W,
        u = clamp((i - 12) / (N - 24)),
        v = clamp((j - 12) / (N - 24))
      const signed = 2 * u - 1 - 0.012 * sin(v * 13) * sin(v * PI),
        a = abs(signed),
        f = signed < 0
      const fuzz = freckle(u, v),
        fine = pore(u, v),
        patina = cloud(u, v) * 0.25 + 0.15 * mottle(u, v) + 0.085 * fuzz
      const mid = gauss(a / (0.009 + 0.023 * (1 - v) ** 1.9))
      const lip = gauss((a - 0.04) / 0.031)
      // Straight parallel ribs in ginger, arched loops on taro, radiating
      // veins on beach morning glory, denser minor veins on the dry leaves.
      const cross = [
        v - 0.088 * a * (1.2 - v * 0.57) + 0.01 * sin(8 * v + a * 2),
        v - 0.105 * a - 0.115 * a * a * (1 - v) - 0.02 * sin(a * 3.7 + v * 8),
        v / (1 + 0.41 * a) - a * a * 0.22 * (1 - v),
        v - a * 0.19 * (1 - 0.27 * v) - 0.012 * sin(v * 18 + 5 * a),
      ][species]
      const rate = [22, 7.8, 6.5, 10.7][species]
      const along = cross * rate + (f ? 0.23 : 0) + fuzz * 0.018 + fine * 0.007
      const fade = smooth(0, 0.06, a) * (1 - 0.65 * smooth(0.5, 1, a))
      const vein = gauss((along - Math.round(along)) / (species === 0 ? 0.048 : 0.025)) * fade
      const hairline = gauss((along * 4.0 - Math.round(along * 4.0)) / 0.079) * fade
      const thread =
        0.45 * cos(along * PI * 12 + sin(v * 80) + 1.6 * fuzz) +
        0.42 * sin(100 * a + 12 * sin(v * 23) + 2.1 * fuzz)
      const rib = sin(along * PI * 2) * fade
      const edge = smooth(0.919, 0.999, a + 0.06 * patina + 0.025 * fuzz)
      const yellow = smooth(0.1, 0.34, patina + 0.21 * a ** 6 + 0.095 * v + 0.095 * fine)
      const body =
        0.75 +
        0.23 * v +
        patina +
        0.027 * fine +
        0.025 * thread +
        0.08 * rib +
        0.08 * (R() - 0.5) -
        0.1 * lip
      const bleached = mid * (0.6 + 0.46 * (1 - v)) + vein * 0.47 + hairline * 0.085 + 0.26 * edge
      const gain = body * (1 + 0.14 * yellow)
      byte(
        k,
        tint,
        gain,
        bleached * 83 + yellow * 39,
        bleached * 61 + yellow * 8,
        bleached * 18 - 13 * yellow,
      )
      // Normal alpha stores transmission. The color alpha is already
      // used for coverage, holes and dew. Thicker veins block more light.
      normal[4 * k + 3] =
        64 +
        12 *
          Math.round(
            15 * clamp((old ? 0.14 : 0.62 + 0.22 * v) - 0.72 * mid - 0.37 * vein - 0.08 * hairline),
          )
      channel[k] =
        1.88 * mid -
        0.24 * lip +
        0.56 * vein +
        0.084 * hairline +
        0.34 * rib +
        0.26 * edge +
        0.48 * patina +
        0.045 * thread +
        0.08 * fine
    }
  function spot(u, v, rx, ry, kind) {
    const x0 = 12 + u * (N - 24),
      y0 = 12 + v * (N - 24)
    for (let j = max(0, floor(y0 - ry)); j < min(N, y0 + ry); j++)
      for (let i = max(0, floor(x0 - rx)); i < min(N, x0 + rx); i++) {
        const r = hypot((i - x0) / rx, (j - y0) / ry),
          k = offset + i + j * W
        if (r >= 1) continue
        if (kind === 0) {
          const d = sqrt(1 - r * r)
          droplets[k] = max(droplets[k], d * min(rx, ry) * 0.65)
          color[k * 4 + 3] = max(142, 231 - 95 * d)
          const lens = 0.75 + 0.51 * max(0, (j - y0) / ry) * d + 0.36 * gauss((r - 0.76) / 0.15)
          for (let c = 0; c < 3; c++) color[k * 4 + c] *= lens
        } else {
          const scorch = smooth(0.07, 0.45, 1 - r + R() * 0.17)
          normal[4 * k + 3] = 64 + (normal[4 * k + 3] - 64) * (1 - 0.53 * scorch)
          const rim = gauss((r - 0.69) / 0.183)
          for (let c = 0; c < 3; c++)
            color[4 * k + c] =
              color[4 * k + c] * (1 - scorch) + [63, 39, 18][c] * scorch + [65, 37, 5][c] * rim
          if (kind === 2 && r < 0.69 + R() * 0.052) color[4 * k + 3] = 0
        }
      }
  }
  for (let i = 0; i < (old ? 420 : 91); i++) {
    const r = 0.32 + R() ** 4 * 6.4
    spot(R(), R(), r * 1.48, r, 1)
  }
  for (let i = 0; i < (old ? 35 : 7); i++)
    spot(i % 2 ? 0.997 : 0.008, 0.14 + 0.84 * R(), 3 + R() ** 3 * 64, 2 + R() * 9, 2)
  if (!old)
    for (let i = 0; i < 204; i++) {
      const r = 1.1 + R() ** 5 * 6
      spot(0.03 + 0.94 * R(), 0.065 + 0.92 * R(), r * (species === 1 ? 1.13 : 1.65), r * 0.89, 0)
    }
}
const at = (k) => (channel[k] || 0) + (droplets[k] || 0)
for (let k = 0; k < n; k++) {
  let x = (at(k - 1) - at(k + 1)) * 0.56,
    y = (at(k - W) - at(k + W)) * 0.76
  const l = 127 / hypot(x, y, 1)
  normal[k * 4] = 128 + x * l
  normal[k * 4 + 1] = 128 + y * l
  normal[k * 4 + 2] = 128 + l
}
for (const [name, data, channels] of [
  ['blade', color, 4],
  ['blade-n', normal, 4],
]) {
  await sharp(Buffer.from(data), { raw: { width: W, height: W, channels } })
    .webp({ quality: 91, alphaQuality: 98 })
    .toFile('public/assets/' + name + '.webp')
}
