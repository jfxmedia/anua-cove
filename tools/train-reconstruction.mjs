// Fit a small spatial interpolation table on the game's own source maps.
// No frames, game saves or player data. Run with Node from the project root.
import { writeFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'

// The two candidates share the four taps already fetched for reconstruction.
// Fit a convex combination, so even glints can never exceed those samples.
// Continuous contrast interpolation avoids a sharp threshold in moving water.
export function basis(contrast, scale) {
  const x = Math.min(3, 6 * contrast),
    a = Math.min(2, Math.floor(x))
  const y = Math.min(1, Math.max(0, 2 * scale - 1))
  const b = new Float64Array(8)
  for (let j = 0; j < 2; ++j) {
    const w = j ? y : 1 - y
    b[a + j * 4] = (1 - (x - a)) * w
    b[a + j * 4 + 1] = (x - a) * w
  }
  return b
}

export function fit(samples) {
  // Constrained least squares. Mild regularization keeps rare contrasts stable.
  const gram = Array.from({ length: 8 }, () => new Float64Array(8))
  const rhs = new Float64Array(8),
    w = new Float64Array(8)
  for (const { b, error, delta } of samples) {
    for (let i = 0; i < 8; ++i)
      if (b[i]) {
        rhs[i] += b[i] * delta * error
        for (let j = 0; j < 8; ++j) gram[i][j] += b[i] * b[j] * delta * delta
      }
  }
  for (let k = 0; k < 64; ++k)
    for (let i = 0; i < 8; ++i) {
      let v = rhs[i]
      for (let j = 0; j < 8; ++j) if (i !== j) v -= gram[i][j] * w[j]
      w[i] = Math.min(1, Math.max(0, v / (gram[i][i] + 0.0001)))
    }
  return Array.from(w, (v) => +v.toFixed(6))
}

const mix = (a, b, f) => a + (b - a) * f
const ease = (x) => x * x * (3 - 2 * x)
const lerp = (a, b, c, d, x, y) => mix(mix(a, b, x), mix(c, d, x), y)
// Scalar equivalent of the shader for each training channel. When one
// diagonal has stronger contrast, interpolate across the other triangle.
export function diagonalFilter(a, b, c, d, u, v) {
  const m = Math.abs(a - d), n = Math.abs(b - c)
  const corner = m < n ? Math.min(u, v) : Math.max(0, u + v - 1)
  const weight = Math.abs(m - n) / (0.04 + m + n)
  return { weight, correction: (a - b - c + d) * (corner - u * v) * weight }
}

export const materialMaps = [
  ['foam.png', 1],
  ['shore-bubbles.webp', 0],
  ['frond.webp', 3],
  ['fern.webp', 3],
  ['sand.webp', 1],
]

export async function samplesPerMap(count) {
  const { default: sharp } = await import('sharp')
  let seed = 0xdbc0fe
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const train = [],
    validation = []
  for (const [map, channel] of materialMaps) {
    const {
      data,
      info: { width, height },
    } = await sharp('public/assets/' + map)
      .ensureAlpha()
      .extractChannel(channel)
      .raw()
      .toBuffer({ resolveWithObject: true })
    const read = (x, y) => {
      const i = Math.floor(x),
        j = Math.floor(y),
        n = j * width + i
      return lerp(data[n], data[n + 1], data[n + width], data[n + width + 1], x - i, y - j) / 255
    }
    // The palm atlas has an opaque strip down its right side. Hold out
    // the bottom fifth there so validation includes leaflet edges. Keep
    // the other splits and the guard band wider than a footprint.
    const splitY = map === 'frond.webp'
    const extent = splitY ? height : width
    const split = Math.floor(0.8 * extent)
    for (let i = 0; i < count; ++i) {
      const hold = i % 5 === 0
      const start = hold ? split : 0
      const span = (hold ? extent : split) - start
      const x = (splitY ? 0 : start) + 5 + random() * ((splitY ? width : span) - 10)
      const y = (splitY ? start : 0) + 5 + random() * ((splitY ? span : height) - 10)
      const scale = 0.5 + 0.5 * random()
      const step = (1 + random()) / scale
      const u = random(),
        v = random()
      const a = read(x, y),
        b = read(x + step, y),
        c = read(x, y + step),
        d = read(x + step, y + step)
      const base = lerp(a, b, c, d, u, v)
      const { weight, correction } = diagonalFilter(a, b, c, d, u, v)
      const delta = (lerp(a, b, c, d, ease(u), ease(v)) - base) * (1 - weight)
      const bilinearError = read(x + u * step, y + v * step) - base
      const error = bilinearError - correction
      const contrast = Math.max(a, b, c, d) - Math.min(a, b, c, d)
      ;(hold ? validation : train).push({ b: basis(contrast, scale), error, delta, bilinearError })
    }
  }
  return { train, validation }
}

export function score(samples, weights) {
  let mse = 0
  for (const { b, error, delta } of samples) {
    const w = b.reduce((s, v, i) => s + v * weights[i], 0)
    mse += (error - w * delta) ** 2
  }
  return mse / samples.length
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { train, validation } = await samplesPerMap(30000)
  const weights = fit(train)
  const base = validation.reduce((sum, s) => sum + s.bilinearError ** 2, 0) / validation.length,
    trained = score(validation, weights)
  console.log({ train: train.length, validation: validation.length, weights, base, trained })
  if (!(trained < base)) throw Error('No reduction in held-out interpolation error')
  await writeFile(
    'gpu/reconstruction-weights.js',
    '// Generated by node tools/train-reconstruction.mjs\nexport const weights = ' +
      JSON.stringify(weights) +
      '\n',
  )
}
