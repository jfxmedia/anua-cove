// Regenerate with node tools/shore-bubbles.mjs. Pack a repeating 20 cm
// patch of bubbles. Wrapped distances keep neighbours touching at the seam.
import sharp from 'sharp'
import { rng } from '../src/coast.js'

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

// A parabolic cap has h = radius * (1 - u² - v²) / 2 metres. Store its
// negative gradient in RG, height over 7 mm in B and persistence in A.
// Prefilter all four linear fields before building the GPU mip chain.
const scale = 3
const width = scale * size
const pixelsPerUnit = width / units
const data = new Uint8Array(width * width * 4)
for (let i = 0; i < data.length; i += 4) {
  data[i] = data[i + 1] = 128
  data[i + 3] = 40
}
for (const { x, y, r, life } of bubbles) {
  const peak = (0.1 * r) / units
  for (let j = Math.floor((y - r) * pixelsPerUnit); j < (y + r) * pixelsPerUnit; j++) {
    for (let i = Math.floor((x - r) * pixelsPerUnit); i < (x + r) * pixelsPerUnit; i++) {
      const u = ((i + 0.5) / pixelsPerUnit - x) / r
      const v = ((j + 0.5) / pixelsPerUnit - y) / r
      const profile = 1 - u * u - v * v
      if (profile <= 0) continue
      const at = 4 * (((j + width) % width) * width + ((i + width) % width))
      data[at] = Math.round(127.5 + 127 * u)
      data[at + 1] = Math.round(127.5 + 127 * v)
      data[at + 2] = Math.round((255 * peak * profile) / 0.007)
      data[at + 3] = Math.round(255 * life)
    }
  }
}
// Average the four independent data channels without premultiplying by age.
const sums = new Uint16Array(size * size * 4)
for (let z = 0; z < width; z++) {
  for (let x = 0; x < width; x++) {
    const out = 4 * (Math.floor(z / scale) * size + Math.floor(x / scale))
    for (let k = 0; k < 4; k++) {
      sums[out + k] += data[4 * (z * width + x) + k]
    }
  }
}
const pixels = Buffer.from(sums.map((sum) => Math.round(sum / (scale * scale))))
await sharp(pixels, { raw: { width: size, height: size, channels: 4 } })
  .webp({ lossless: true })
  .toFile('public/assets/shore-bubbles.webp')
