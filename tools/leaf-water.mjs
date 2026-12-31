// Numerical film texture, 10 cm per repeat at nominal scale. R and G carry
// the curved cap normal in image space, B the lens thickness, A a wetting
// threshold. The largest drops form last as the surface condenses.
import sharp from 'sharp'
import { rng, clamp, smooth } from '../src/coast.js'

export const side = 512
export function leafWater() {
  const random = rng(483713)
  const pixels = Buffer.alloc(side * side * 4, Buffer.from([128, 128, 0, 255]))
  const height = new Float32Array(side * side)
  for (let i = 0; i < 1750; i++) {
    const x = random() * side, y = random() * side
    const size = random() ** 3
    const radius = 1.05 + 8.7 * size
    const stretch = 1 + .31 * size * random()
    const onset = .10 + .37 * size + .30 * random()
    const lean = (random() - .5) * .45
    const pad = Math.ceil(radius * 1.7)
    for (let j = Math.floor(y) - pad; j <= y + pad; j++) {
      const v = (j - y) / (radius * stretch)
      for (let k = Math.floor(x) - pad; k <= x + pad; k++) {
        const u = (k - x) / radius + v * lean
        const d = u * u + v * v
        if (d >= 1) continue
        const cap = Math.sqrt(1 - d)
        const index = ((j + side) % side) * side + ((k + side) % side)
        if (height[index] > cap * radius) continue
        height[index] = cap * radius
        const offset = 4 * index
        const rim = smooth(0, .65, (1 - Math.sqrt(d)) * radius)
        pixels[offset] = Math.round(128 + 109 * u * rim)
        pixels[offset + 1] = Math.round(128 + 109 * (v + lean * u) / stretch * rim)
        pixels[offset + 2] = Math.round(255 * cap * rim)
        pixels[offset + 3] = Math.round(255 * clamp(onset + .15 * d))
      }
    }
  }
  return pixels
}
if (import.meta.main) {
  await sharp(leafWater(), { raw: { width: side, height: side, channels: 4 } })
    .png({ compressionLevel: 9 }).toFile('public/assets/leaf-water.png')
}
