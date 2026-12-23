// Regenerate the one-metre drainage field with node tools/foam-lace.mjs.
// The RGB channels of foam.png also supply terrain, sky and spray detail.
// Only alpha carries this rank from clear holes (low) to dense clusters (high).
import sharp from 'sharp'
import { rng } from '../src/coast.js'

const file = 'public/assets/foam.png'
const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
const size = info.width
if (size !== 512 || info.height !== size || info.channels !== 4) throw Error('Unexpected foam layout')
const random = rng(920741)
const field = new Float32Array(size * size)

// Scatter rounded groups of bubbles and clear pockets at several scales.
// Sum smooth caps so adjacent patches can join at a thick neck. As the
// water drains, the neck opens before the round ends disappear. Wrap
// each splat across the metre tile, including both edges at a corner.
function patches(count, minRadius, maxRadius, strength) {
  for (let k = 0; k < count; k++) {
    const x = random() * size
    const y = random() * size
    const radius = minRadius + random() * (maxRadius - minRadius)
    const height = (k % 2 ? -1 : 1) * strength
    for (let j = Math.ceil(y - radius); j <= y + radius; j++) {
      const row = ((j + size) % size) * size
      for (let i = Math.ceil(x - radius); i <= x + radius; i++) {
        const r2 = ((i - x) ** 2 + (j - y) ** 2) / (radius * radius)
        if (r2 < 1) field[row + (i + size) % size] += height * (1 - r2) ** 2
      }
    }
  }
}

// Form long ridges on the boundaries of broad patches. As the film
// drains, the two sides of a ridge recede toward the same curved line.
// A second, independent field widens the junctions and breaks the
// weakest links. Keep individual bubble windows out of this metre tile.
patches(310, 24, 54, 1)
patches(650, 13, 31, 0.42)
const ridges = field.map(x => Math.exp(-4.5 * x * x))
field.fill(0)
patches(180, 31, 68, 0.39)
patches(480, 14, 31, 0.135)
for (let i = 0; i < field.length; i++) field[i] += 1.27 * ridges[i]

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
