// Refract incoming parallel rays through a periodic wave patch. Deposit
// energy bilinearly on the bed. A second warped sample breaks the repeat.
import sharp from 'sharp'
import { rng, clamp } from '../src/coast.js'
const n = 512,
  res = 1536,
  patch = 3.6,
  rand = rng(421),
  r = 1 / 1.333
const field = new Float32Array(n * n)
const slopes = Array.from({ length: 30 }, () => {
  const k = 4 + Math.floor(rand() * 10),
    a = rand() * Math.PI * 2
  const x = Math.round(k * Math.cos(a)),
    z = Math.round(k * Math.sin(a))
  return [x * 2 * Math.PI, z * 2 * Math.PI, 0.022 * (0.4 + rand()), rand() * Math.PI * 2]
})
function deposit(x, z, w) {
  field[((x + n) % n) + n * ((z + n) % n)] += w
}
for (let i = 0; i < res * res; i++) {
  const u = (i % res) / res,
    v = Math.floor(i / res) / res
  let dx = 0,
    dz = 0
  for (const [kx, kz, amplitude, phase] of slopes) {
    const s = Math.cos(u * kx + v * kz + phase) * amplitude
    dx += (s * kx) / 50
    dz += (s * kz) / 50
  }
  const ny = 1 / Math.hypot(dx, 1, dz)
  const t = r * ny - Math.sqrt(1 - r * r * (1 - ny * ny))
  const shift = (((ny * t) / (r - ny * t)) * 1.42) / patch
  const x = (u + dx * shift) * n,
    z = (v + dz * shift) * n
  const x0 = Math.floor(x),
    z0 = Math.floor(z),
    a = x - x0,
    b = z - z0
  deposit(x0, z0, (1 - a) * (1 - b))
  deposit(x0 + 1, z0, a * (1 - b))
  deposit(x0, z0 + 1, (1 - a) * b)
  deposit(x0 + 1, z0 + 1, a * b)
}
const pixels = Buffer.alloc(n * n)
for (let i = 0; i < field.length; i++) pixels[i] = 255 * clamp(Math.sqrt(field[i] / 65))
await sharp(pixels, { raw: { width: n, height: n, channels: 1 } })
  .blur(0.86)
  .webp({ quality: 96 })
  .toFile('public/assets/caustic.webp')
