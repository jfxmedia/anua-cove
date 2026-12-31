// Albedo + opacity and tangent-space normal + light transmission
// share identical coverage in the plant atlas generators.
import sharp from 'sharp'
import { sourceMap } from './leaf-materials.mjs'
import { clamp } from '../src/coast.js'
const { hypot, round } = Math
export function plate(side) {
  const color = new Uint8ClampedArray(side * side * 4)
  const norm = new Uint8ClampedArray(color.length)
  for (let i = 0; i < color.length; i += 4) {
    norm[i] = norm[i + 1] = 128
    norm[i + 2] = 255
    norm[i + 3] = 142
  }
  // Gradient normal is in the image frame. The shader inverts Y on upload.
  function ink(x, y, alpha, r, g, b, nx, ny, through) {
    const i = (y * side + x) * 4
    if (alpha < 0.01 || (alpha < 0.94 && alpha * 255 < color[i + 3])) return
    color[i] = r
    color[i + 1] = g
    color[i + 2] = b
    color[i + 3] = alpha * 255
    const m = 127 / hypot(nx, ny, 1)
    norm[i] = 128 + m * nx
    norm[i + 1] = 128 - m * ny
    norm[i + 2] = 128 + m
    norm[i + 3] = 64 + 10 * round(18 * clamp(through))
  }
  async function save(name) {
    for (const [suffix, pixels] of [
      ['', color],
      ['-n', norm],
    ]) {
      await sharp(Buffer.from(pixels), { raw: { width: side, height: side, channels: 4 } })
        .webp({ quality: 91, alphaQuality: 96, effort: 5 })
        .toFile(sourceMap(name + suffix))
    }
  }
  return { ink, save }
}
