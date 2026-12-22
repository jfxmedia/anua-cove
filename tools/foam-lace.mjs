// Regenerate the one-metre drainage field with node tools/foam-lace.mjs.
// The RGB channels of foam.png also supply terrain, sky and spray detail.
// Only alpha carries this rank from clear holes (low) to wet knots (high).
import sharp from 'sharp'
import { rng, smooth } from '../src/coast.js'

const file = 'public/assets/foam.png'
const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
const size = info.width
if (size !== 512 || info.height !== size || info.channels !== 4) throw Error('Unexpected foam layout')
const random = rng(920741)
const wrap = (d) => d - Math.round(d / size) * size

// Fit unequal openings to a periodic patch. Let small holes nest in the
// spaces between large ones. Each texel spans about 2 mm before stretching.
const holes = []
for (let i = 0; i < 1750; i++) {
  const x = random() * size
  const y = random() * size
  let r = 8 + 37 * random() ** 2
  for (const hole of holes) {
    r = Math.min(r, Math.hypot(wrap(x - hole.x), wrap(y - hole.y)) - hole.r)
    if (r < 7) break
  }
  if (r >= 7) holes.push({ x, y, r })
}

function noise(cells) {
  const values = Float32Array.from({ length: cells * cells }, () => random() - 0.5)
  const at = (x, y) => values[(x % cells) + (y % cells) * cells]
  return (u, v) => {
    const x = Math.floor(u * cells)
    const y = Math.floor(v * cells)
    const sx = smooth(0, 1, u * cells - x)
    const sy = smooth(0, 1, v * cells - y)
    const a = (1 - sx) * at(x, y) + sx * at(x + 1, y)
    const b = (1 - sx) * at(x, y + 1) + sx * at(x + 1, y + 1)
    return a * (1 - sy) + b * sy
  }
}

const bend = noise(6),
  swirl = noise(15),
  curl = noise(39)
const ridge = noise(9),
  link = noise(32),
  grain = noise(118)
const shift = (u, v) => 37 * bend(u, v) + 15 * swirl(u, v) + 5.5 * curl(u, v)
const field = new Float32Array(size * size)
for (let i = 0; i < field.length; i++) {
  const u = ((i % size) + 0.5) / size
  const v = (Math.floor(i / size) + 0.5) / size
  const x = u * size + shift(u, v)
  const y = v * size + shift(v + 0.3, u)
  let nearest = Infinity,
    next = Infinity,
    third = Infinity
  for (const hole of holes) {
    const dx = wrap(x - hole.x)
    const dy = wrap(y - hole.y)
    const d = (Math.sqrt(dx * dx + dy * dy) - hole.r) / (10 + 0.3 * hole.r)
    if (d < nearest) {
      third = next
      next = nearest
      nearest = d
    } else if (d < next) {
      third = next
      next = d
    } else if (d < third) third = d
  }
  // A wall between two openings lasts longer than an isolated rim.
  // Three-way junctions hold on after the narrow links between them tear.
  // Keep a narrow spine between the two nearest openings. The broad
  // shoulders empty before the spine and the last three-way beads.
  const gap = next - nearest
  const wall = 1 - smooth(0, 0.64, gap)
  const spine = 1 - smooth(0, 0.235, gap)
  const knot = 1 - smooth(0, 0.53, third - nearest)
  const variation = 0.47 * ridge(u, v) + 0.37 * link(u, v) + 0.31 * grain(u, v)
  field[i] = 0.48 * nearest + 0.51 * wall + 0.68 * spine + 0.46 * knot + variation
}

// A second, rotated copy branches along the shoulders of the main walls.
// Integer steps preserve the repeat. Filter the small forks over one texel
// so the thinnest links become rounded fragments as the web drains.
const source = field.slice()
const sample = (x, y) => source[((x + size) % size) + size * ((y + size) % size)]
const fray = noise(215)
const strength = noise(5)
for (let i = 0; i < field.length; i++) {
  const x = i % size
  const y = Math.floor(i / size)
  const u = (x + 0.5) / size
  const v = (y + 0.5) / size
  const a = 2 * (x - y) + size + 45
  const b = 2 * (x + y) + 122
  const around = sample(a - 1, b) + sample(a + 1, b) + sample(a, b - 1) + sample(a, b + 1)
  const branches = 0.5 * sample(a, b) + 0.125 * around
  field[i] += (0.32 + 0.36 * strength(u, v)) * branches + 0.13 * fray(u, v)
}

// As in Zicore/Swash's foamBake.wgsl, use a near-normal distribution so
// two drifting samples can trade places at nearly constant coverage.
// Map ranks to the cumulative histogram of a Gaussian in byte space.
const order = Uint32Array.from(field.keys()).sort((a, b) => field[a] - field[b])
const counts = Float64Array.from({ length: 256 }, (_, i) => Math.exp(-0.5 * ((i - 127.5) / 46) ** 2))
const scale = order.length / counts.reduce((sum, count) => sum + count)
let assigned = 0
let cumulative = 0
for (let a = 0; a < counts.length; a++) {
  cumulative += scale * counts[a]
  while (assigned < Math.round(cumulative)) data[4 * order[assigned++] + 3] = a
}
await sharp(data, { raw: { width: size, height: size, channels: 4 } }).png().toFile(file)
