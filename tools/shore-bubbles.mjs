// Regenerate with node tools/shore-bubbles.mjs. Pack a repeating 20 cm
// patch of bubbles. Wrapped distances keep neighbours touching at the seam.
import sharp from 'sharp'
import { rng, smooth } from '../src/coast.js'

const random = rng(17944)
// Keep the packing in the original units. Rasterize at the resolution of
// the ripple map so both can live in the same WebGPU texture array.
const units = 320
const size = 512
const bubbles = []
function wrap(d) {
  return d - units * Math.round(d / units)
}
for (let trial = 0; trial < 36000; trial++) {
  const x = units * random()
  const y = units * random()
  // Rare broad caps sit in the same packing as the fine bubbles. Let
  // later, smaller discs fill the spaces between their neighbours.
  const draw = random()
  let r = 1.1 + 12.4 * draw ** 2.7 + 8 * draw ** 42
  for (const other of bubbles) {
    const dx = wrap(x - other.x)
    const dy = wrap(y - other.y)
    const d2 = dx * dx + dy * dy
    if (d2 < (r + other.r) ** 2) r = Math.sqrt(d2) - other.r
    if (r < 1.1) break
  }
  if (r >= 1.1) bubbles.push({ x, y, r, life: 0.25 + 0.6 * random() })
}

// Extrapolate each paraboloid just beyond its rim. The two highest
// surfaces meet on a curved boundary when the bubbles differ in size.
// Only close neighbours can share a wall. A third retains a wet junction.
const scale = 3
const width = scale * size
const pixelsPerUnit = width / units
const reach = 0.8 // mm
const field = () => new Float32Array(width * width)
const top = field().fill(-reach)
const second = field().fill(-reach)
const third = field().fill(-reach)
const owner = field()
const neighbour = field()
for (const { x, y, r, life } of bubbles) {
  const peak = (100 * r) / units // mm
  const extent = r * Math.sqrt(1 + reach / peak)
  for (let j = Math.floor((y - extent) * pixelsPerUnit); j < (y + extent) * pixelsPerUnit; j++) {
    for (let i = Math.floor((x - extent) * pixelsPerUnit); i < (x + extent) * pixelsPerUnit; i++) {
      const u = ((i + 0.5) / pixelsPerUnit - x) / r
      const v = ((j + 0.5) / pixelsPerUnit - y) / r
      const h = peak * (1 - u * u - v * v)
      const at = ((j + width) % width) * width + ((i + width) % width)
      if (h > top[at]) {
        third[at] = second[at]
        second[at] = top[at]
        neighbour[at] = owner[at]
        top[at] = h
        owner[at] = life
      } else if (h > second[at]) {
        third[at] = second[at]
        second[at] = h
        neighbour[at] = life
      } else if (h > third[at]) third[at] = h
    }
  }
}
// At contact, the difference of the heights gives a trough between
// domes. Both films feed its wall, which thins before the junctions.
const height = new Float32Array(size * size)
const persistence = new Float32Array(size * size)
for (let z = 0; z < width; z++) {
  for (let x = 0; x < width; x++) {
    const i = z * width + x
    const wall = smooth(-reach, -0.21, second[i])
    const node = wall * smooth(-reach, -0.36, third[i])
    const h = Math.max(0, top[i] + wall * (0.07 - 0.5 * (top[i] + second[i])))
    const life = top[i] > 0 ? owner[i] : 40 / 255
    const shared = (owner[i] + neighbour[i]) * 0.5 + 0.04
    const out = Math.floor(z / scale) * size + Math.floor(x / scale)
    height[out] += h / (scale * scale)
    persistence[out] += (life * (1 - wall) + shared * (wall - node) + node) / (scale * scale)
  }
}
// Derive both slopes from the filtered surface, including shared walls
// and the repeat seam. Pack linear RG, height over 7 mm and persistence.
const spacing = 200 / size
const pixels = new Uint8ClampedArray(size * size * 4)
for (let i = 0; i < height.length; i++) {
  const x = i % size
  const left = height[x === 0 ? i + size - 1 : i - 1]
  const right = height[x === size - 1 ? i - size + 1 : i + 1]
  const up = height[(i - size + height.length) % height.length]
  const down = height[(i + size) % height.length]
  pixels[4 * i] = 127.5 + (127 * (left - right)) / (2 * spacing)
  pixels[4 * i + 1] = 127.5 + (127 * (up - down)) / (2 * spacing)
  pixels[4 * i + 2] = (255 * height[i]) / 7
  pixels[4 * i + 3] = 255 * persistence[i]
}
await sharp(pixels, { raw: { width: size, height: size, channels: 4 } })
  .webp({ lossless: true })
  .toFile('public/assets/shore-bubbles.webp')
