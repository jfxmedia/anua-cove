// A seamless 128 mm swatch. See the species notes in docs/FLORA.md.
// R is shoot relief, G is colony density, B is leaf light and tip age.
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { rng, smooth } from '../src/coast.js'

const random = rng(934871)
const n = 1024, scale = n / 128
const { cos, sin, floor, ceil, max, min, sqrt, PI } = Math
const bytes = Buffer.alloc(n * n * 3)
const index = (x, y) => 3 * (((y + n) % n) * n + (x + n) % n)
const byte = x => 4 * Math.round(63 * min(1, max(0, x)))

// Periodic hollows between overlapping lobes. Sample this channel again
// at rock scale so the individual shoots don't define the whole outline.
function field(size) {
  const grid = Float32Array.from({ length: size * size }, random)
  const cell = (x, y) => grid[(y % size) * size + x % size] - .5
  return (x, y) => {
    const u = size * (1 + x / n), v = size * (1 + y / n)
    const i = floor(u), j = floor(v), a = smooth(0, 1, u - i), b = smooth(0, 1, v - j)
    return (1 - b) * ((1 - a) * cell(i, j) + a * cell(i + 1, j)) +
      b * ((1 - a) * cell(i, j + 1) + a * cell(i + 1, j + 1))
  }
}
const curl = field(6), drift = field(9), lobes = field(4), gaps = field(13), turf = field(29)
for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
  const u = x + 115 * curl(x, y), v = y + 76 * drift(x, y)
  bytes[index(x, y) + 1] = byte(.37 + .78 * lobes(u, v) + .45 * gaps(u, v) + .27 * turf(x, y))
}

// Draw an ovate blade, widest below the midpoint, with a shallow
// channel, raised sides and a fine point. Keep the uppermost blade.
function leaf(x, y, angle, length, width, lift, light) {
  const c = cos(angle), s = sin(angle)
  const r = width * .5 + .5
  const x1 = x + c * length, y1 = y + s * length
  for (let j = floor(min(y, y1) - r); j <= ceil(max(y, y1) + r); j++) {
    for (let i = floor(min(x, x1) - r); i <= ceil(max(x, x1) + r); i++) {
      const t = ((i - x) * c + (j - y) * s) / length
      if (t <= 0 || t >= 1) continue
      const half = width * sqrt(t * (1 - t)) * (1.33 - .73 * t)
      const side = ((j - y) * c - (i - x) * s) / (half + .24)
      const arc = 1 - side * side
      if (arc <= 0) continue
      const k = index(i, j)
      const h = byte((lift + .23 * t + .13 * arc) * min(1, arc * 3))
      if (h <= bytes[k]) continue
      bytes[k] = h
      bytes[k + 2] = byte(light * (.43 + .38 * t + .25 * arc - .15 * arc ** 7 + .11 * side))
    }
  }
}

// Taxithelium planum creeps in thin, overlapping sprays. Thuidium
// urceolatum carries finer second-order branchlets on feathery shoots.
// Coordinates are texels. Shoot and leaf dimensions below are mm.
function shoot(x, y, angle, length, fern, order, lift) {
  const step = fern ? [.42, .19, .115][order] : .33
  const bend = (random() - .5) * 1.8
  let next = random() * 2, side = 1
  const tone = .58 + .38 * random()
  for (let i = 0; i * step < length; i++) {
    const t = i * step / length
    angle += bend * step / length + .11 * (random() - .5)
    const height = lift + .14 * t + .035 * sin(9 * t)
    const size = fern ? (order ? .2 + .1 * random() : 1 + .6 * random()) : .63 + .57 * random()
    const a = angle + (i % 2 ? 1 : -1) * (.56 + .48 * random())
    leaf(x, y, angle, step * scale * 1.65, order ? 1.1 : 1.8, height - .08, tone * .58)
    leaf(x, y, a, size * scale, (.41 + .13 * random()) * size * scale,
      height, tone * (.79 + .42 * t))
    if (i * step >= next && t < .93 && order < (fern ? 2 : 1)) {
      const span = (order ? 2.7 : fern ? 13 : 8) * (.45 + .55 * random()) * sqrt(1 - t)
      shoot(x, y, angle + side * (.77 + .56 * random()), span, fern, order + 1, height + .035)
      next += order ? .48 : fern ? 1.2 : 2.6
      side = -side
    }
    x += scale * step * cos(angle)
    y += scale * step * sin(angle)
  }
}

for (let i = 0; i < 168; i++) {
  const x = random() * n, y = random() * n
  const fern = drift(x, y) + .42 * random() > .4
  shoot(x, y, 2 * PI * curl(x, y) + random() * 1.2, 26 + 46 * random(), fern, 0, .08 + .26 * random())
}
await sharp(bytes, { raw: { width: n, height: n, channels: 3 } })
  .webp({ lossless: true, effort: 6 })
  .toFile(fileURLToPath(new URL('../public/assets/falls-moss.webp', import.meta.url)))
