// Original, tileable 0.64 m relief. R is eroded grain, G is shell height,
// B is the shell and occlusion mask (128 is uncolonised). No source photos.
import sharp from 'sharp'
import { rng, clamp, smooth } from '../src/coast.js'
import { fileURLToPath } from 'node:url'

const random = rng(19335)
const n = 768
const bytes = Buffer.alloc(n * n * 3)
const periodic = (rate) => {
  const field = Float32Array.from({ length: rate * rate }, random)
  return (x, y) => {
    const u = (x * rate) / n,
      v = (y * rate) / n
    const i = Math.floor(u),
      j = Math.floor(v)
    const a = smooth(0, 1, u - i),
      b = smooth(0, 1, v - j)
    const row = (k) => field[k * rate + i] * (1 - a) + field[k * rate + ((i + 1) % rate)] * a
    return row(j) * (1 - b) + row((j + 1) % rate) * b
  }
}
const grain = periodic(293),
  grit = periodic(107),
  vein = periodic(27),
  fault = periodic(9)
for (let y = 0, k = 0; y < n; y++)
  for (let x = 0; x < n; x++, k += 3) {
    const pits = smooth(0.62, 0.85, 0.48 * grit(x, y) + 0.52 * vein(x, y))
    const ridge = Math.abs(fault(x, y) + 0.19 * vein(x, y) - 0.59)
    const h = 0.38 * grain(x, y) + 0.25 * grit(x, y) + 0.21 * vein(x, y) + 0.16 * random()
    bytes[k] = Math.round(255 * clamp(h - 0.26 * pits - 0.18 * (1 - smooth(0, 0.057, ridge))))
    bytes[k + 2] = 128
  }
// Irregular crowded cones, fluted plates, a weathered rim and the
// dark opening between opercular plates. Keep the highest overlapping lip.
const wrap = (i) => (i + n) % n
for (let k = 0; k < 37; k++) {
  const cx = n * random(),
    cy = n * random(),
    spread = 18 + 54 * random()
  const count = 6 + Math.floor(0.45 * spread * random())
  for (let j = 0; j < count; j++) {
    const angle = random() * Math.PI * 2,
      d = spread * Math.sqrt(random())
    const x = cx + d * Math.cos(angle),
      y = cy + d * Math.sin(angle)
    const r = 3.4 + random() ** 1.6 * 8.2,
      pad = 1.35 * r
    const phase = random() * 6.28,
      a = Math.sin(phase),
      b = Math.cos(phase)
    const flutes = 9 + Math.floor(8 * random())
    const value = 0.66 + 0.34 * random()
    for (let i = Math.floor(y - pad); i < y + pad; i++)
      for (let h = Math.floor(x - pad); h < x + pad; h++) {
        const u = ((h - x) * b + (i - y) * a) / r,
          v = ((i - y) * b - (h - x) * a) / r
        const theta = Math.atan2(v, u)
        const ribs = Math.cos(theta * flutes + phase)
        const radius = Math.hypot(u, 1.09 * v) + 0.035 * ribs + 0.08 * Math.sin(5 * theta + phase)
        if (radius >= 1.22) continue
        const at = 3 * (wrap(h) + n * wrap(i))
        const opening = 1 - smooth(0.16, 0.39, Math.abs(u) + 1.72 * Math.abs(v))
        const cone = smooth(0, 0.79, 1.14 - radius)
        const height = Math.round(
          255 * clamp(cone * (0.84 + 0.09 * ribs + 0.1 * random()) - 0.59 * opening),
        )
        if (height < bytes[at + 1]) continue
        const edge = smooth(0.81, 1.18, radius)
        const plate = value * (0.67 + 0.33 * cone + 0.11 * ribs)
        const light = plate * (1 - edge) - 1.42 * opening - 0.57 * edge
        bytes[at + 1] = height
        bytes[at + 2] = Math.round(255 * clamp(0.5 + 0.5 * light))
      }
  }
}
await sharp(bytes, { raw: { width: n, height: n, channels: 3 } })
  .webp({ lossless: true, effort: 6 })
  .toFile(fileURLToPath(new URL('../public/assets/intertidal.webp', import.meta.url)))
