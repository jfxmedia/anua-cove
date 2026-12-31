// Albedo + opacity and tangent-space normal + light transmission
// share identical coverage in the plant atlas generators.
import sharp from 'sharp'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { packLeaf, sourceMap } from './leaf-materials.mjs'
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
  // During scan registration record the winning leaflet at overlaps. Store
  // transverse and longitudinal coordinates and its direction in image space.
  const dir = process.env.COVE_LEAF_FRAME_DIR
  const frame = dir && new Float32Array(color.length)
  function ink(x, y, alpha, r, g, b, nx, ny, through, u, v, dx = 0, dy = 0) {
    const i = (y * side + x) * 4
    if (alpha < 0.01 || (alpha < 0.94 && alpha * 255 < color[i + 3])) return
    if (frame) {
      frame[i] = u ?? 0
      frame[i + 1] = v ?? 0
      frame[i + 2] = dx
      frame[i + 3] = dy
    }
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
    if (dir) {
      await writeFile(join(dir, name + '.f32'), frame)
      if (name !== 'frond' && name !== 'parlor') return
      // Newly drawn palms use a larger grid than the archived base plates.
      // Register scans on uncompressed pixels and keep the source normal.
      await writeFile(join(dir, name + '.rgba'), color)
      await writeFile(join(dir, name + '-n.rgba'), packLeaf(name, side, side, color, norm, true))
    }
    for (const [suffix, pixels] of [
      ['', color],
      ['-n', norm],
    ]) {
      if (dir && !suffix) continue
      await sharp(Buffer.from(pixels), { raw: { width: side, height: side, channels: 4 } })
        .webp({ quality: 91, alphaQuality: 96, effort: 5 })
        .toFile(sourceMap(name + suffix))
    }
  }
  return { ink, save }
}
