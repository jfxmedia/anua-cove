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

// Open the film from the centres of clear pockets. Space their centres
// on the torus, letting larger gaps displace smaller ones. Use a soft
// minimum of squared distances so neighbouring openings join through
// saddles, leaving the thickest material where several walls meet.
function network(count, strength) {
  const spacing = Math.sqrt(92 / count)
  const density = new Float32Array(field.length)
  const centres = []
  for (let k = 0; k < count; k++) {
    const radius = spacing * (19 + 17 * random())
    let best, score = -1
    for (let trial = 0; trial < 32; trial++) {
      const x = random() * size, y = random() * size
      let clear = Infinity
      for (const p of centres) {
        const dx = Math.abs(x - p.x), dy = Math.abs(y - p.y)
        const d2 = Math.min(dx, size - dx) ** 2 + Math.min(dy, size - dy) ** 2
        clear = Math.min(clear, d2 / (radius + p.radius) ** 2)
      }
      if (clear > score) {
        best = { x, y, radius }
        score = clear
      }
    }
    centres.push(best)
  }
  for (const { x, y, radius } of centres) {
    const bias = 0.1 * (radius / spacing - 27) + random() - 0.5
    const reach = 3 * radius
    for (let j = Math.ceil(y - reach); j <= y + reach; j++) {
      const row = ((j + size) % size) * size
      for (let i = Math.ceil(x - reach); i <= x + reach; i++) {
        const d2 = ((i - x) ** 2 + (j - y) ** 2) / (radius * radius)
        density[row + (i + size) % size] += Math.exp(bias - 3 * d2)
      }
    }
  }
  for (let i = 0; i < field.length; i++) field[i] -= strength * Math.log(density[i]) / 3
}

// Combine log thickness before ranking. A broad opening can break
// through several smaller cells, leaving the wet junctions on its rim.
// One rank drives both water and shadow as the two flow paths move.
network(92, 0.8)
network(36, 0.9)
// Uneven drainage breaks up long runs of equally wide walls.
patches(180, 31, 68, 0.28)
patches(480, 14, 31, 0.09)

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
