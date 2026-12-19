// Regenerate with node tools/shore-bubbles.mjs. Pack a repeating 20 cm
// patch of bubbles. Wrapped distances keep neighbours touching at the seam.
import sharp from 'sharp'
import { rng, smooth } from '../src/coast.js'

const random = rng(17944)
const size = 320
const bubbles = []
function wrap(d) {
  return d - size * Math.round(d / size)
}
for (let trial = 0; trial < 36000; trial++) {
  const x = size * random()
  const y = size * random()
  let r = 1.1 + 12.4 * random() ** 2.7
  for (const other of bubbles) {
    const dx = wrap(x - other.x)
    const dy = wrap(y - other.y)
    const d2 = dx * dx + dy * dy
    if (d2 < (r + other.r) ** 2) r = Math.sqrt(d2) - other.r
    if (r < 1.1) break
  }
  if (r >= 1.1) bubbles.push({ x, y, r, life: 0.25 + 0.6 * random() })
}

// RG stores the horizontal dome normal, B the light scattered at the wall,
// A the persistence of the film. Resolve the smallest rims before mipmapping.
const scale = 3
const width = scale * size
const data = new Uint8Array(width * width * 4)
for (let i = 0; i < data.length; i += 4) {
  data[i] = data[i + 1] = 128
  data[i + 2] = 155
  data[i + 3] = 40
}
for (const { x, y, r, life } of bubbles) {
  const fine = 1 - smooth(1.1, 6, r)
  for (let j = Math.floor((y - r) * scale); j < (y + r) * scale; j++) {
    for (let i = Math.floor((x - r) * scale); i < (x + r) * scale; i++) {
      const u = ((i + 0.5) / scale - x) / r
      const v = ((j + 0.5) / scale - y) / r
      const d = Math.sqrt(u * u + v * v)
      if (d >= 1) continue
      const at = 4 * (((j + width) % width) * width + ((i + width) % width))
      const rim = smooth(0.69 - 0.22 * fine, 0.97, d)
      const core = 0.055 + 0.28 * fine
      data[at] = Math.round(127.5 + 127 * u)
      data[at + 1] = Math.round(127.5 + 127 * v)
      data[at + 2] = Math.round(255 * (core + (1 - core) * rim))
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

// The moving lip needs only the scattering pattern. Pack it into the spare
// alpha of the water map so the portable shader still fits 16 samplers.
// Keep alpha above half to preserve RGB precision when a browser premultiplies.
const file = 'public/assets/foam.png'
const { data: foam, info } = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true })
const walls = Buffer.alloc(width * width)
for (let i = 0; i < walls.length; i++) walls[i] = 128 + (data[4 * i + 2] >> 1)
const alpha = await sharp(walls, { raw: { width, height: width, channels: 1 } })
  .resize(info.width, info.height, { kernel: 'linear' })
  .greyscale()
  .raw()
  .toBuffer()
await sharp(foam, { raw: info })
  .joinChannel(alpha, { raw: { width: info.width, height: info.height, channels: 1 } })
  .png()
  .toFile(file)
