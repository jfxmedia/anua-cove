// Tileable 0.64 m relief. R is eroded grain, G is shell height,
// B is the shell and occlusion mask (128 is uncolonised).
import { source } from './megascans/beach-source.mjs'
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
// Isolate the colonies from their backing rock. Use displacement for the
// raised lips and AO to shade the operculum. Bare areas stay neutral.
const reef = source('barnacles'), stone = source('cracks')
const plate = (read, name) => sharp(read('_' + name + '.jpg')).resize(n).extractChannel(0).raw().toBuffer()
const mask = await plate(reef, 'Opacity')
const height = await plate(reef, 'Displacement')
const relief = await plate(reef, 'Bump')
const shadow = await plate(reef, 'AO')
const color = await plate(reef, 'BaseColor')
const cracks = await plate(stone, 'Displacement')
const chips = await plate(stone, 'Bump')
const pits = await plate(stone, 'AO')
// Six bits per scalar limit download size while keeping neutral 128 exact.
const byte = value => 4 * Math.round(clamp(value, 0, 252) / 4)
for (let i = 0; i < n * n; i++) {
  const k = i * 3
  // Keep the old reference level and fine pores under the scanned fractures.
  const mineral = 117 + .82 * (cracks[i] - 116) + 2.7 * (chips[i] - 128) + .46 * (pits[i] - 252)
  bytes[k] = byte(.48 * bytes[k] + .52 * mineral)
  const coverage = smooth(.08, .90, mask[i] / 255)
  const lip = 53 + 2.1 * (height[i] - 79) + 2.8 * (relief[i] - 128)
  const light = 41 + 2 * (color[i] - 103) + 1.45 * (shadow[i] - 215) + .62 * (height[i] - 79)
  bytes[k + 1] = byte(coverage * clamp(lip, 0, 255))
  bytes[k + 2] = byte(128 + coverage * light)
}
await sharp(bytes, { raw: { width: n, height: n, channels: 3 } })
  .webp({ lossless: true, effort: 6 })
  .toFile(fileURLToPath(new URL('../public/assets/intertidal.webp', import.meta.url)))
