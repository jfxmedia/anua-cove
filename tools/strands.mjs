// Bake three root-to-tip clump patterns and a darker opaque underlayer.
// The atlas and geometry share a single material and alpha-tested sun pass.
import sharp from 'sharp'

const { sin, cos, abs, floor } = Math
const width = 640,
  height = 384
const data = Buffer.alloc(4 * width * height)
const hash = (n) => {
  const v = sin(n * 57.317) * 43758.5453
  return v - floor(v)
}
const sat = (x) => Math.min(1, Math.max(0, x))
for (let y = 0; y < height; y++) {
  const t = y / height
  for (let x = 0; x < width; x++) {
    const band = floor(x / 128)
    const u = (x % 128) / 64 - 1
    const w =
      x + sin(10 * t + band) * 2.4 + sin(t * 21 + band) * 0.7 + sin(x * 0.15 + band + t * 8) * 1.9
    const lock = hash(floor(w / 6))
    const fiber = hash(floor(w))
    const shine = 11 * sin(8 * t + band + lock) + 5 * cos(0.2 * w + 5 * t)
    const ends = 0.68 + 0.17 * lock + 0.15 * fiber
    const edge = 0.68 + 0.18 * lock + 0.15 * fiber
    let alpha = band === 3 ? 1 : sat((edge - abs(u)) * 16) * sat((ends - t) * 28)
    if (band === 4) alpha *= sat((t - 0.19 * fiber - 0.1 * lock) * 12)
    const c =
      (band === 4 ? 30 + 41 * sat(1 - 3.2 * t) + 20 * fiber : band === 3 ? 20 : 25 + 9 * band) +
      10 * lock +
      24 * fiber +
      shine +
      13 * t
    const offset = (y * width + x) * 4
    data[offset] = c
    data[offset + 1] = c * 0.736
    data[offset + 2] = c * 0.566
    data[offset + 3] = 255 * alpha
  }
}
await sharp(data, { raw: { width, height, channels: 4 } })
  .webp({ quality: 90, alphaQuality: 90 })
  .toFile('public/assets/hair.webp')
