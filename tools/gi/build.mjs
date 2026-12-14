// Split the production GI field into first-order and optional shape data.
// Keep coefficients lossless, in three-channel planes. A phone on Compact
// needs only the first file. Full reuses it and adds five moments.
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { layout } from '../../src/probe-layout.js'
import sharp from 'sharp'
import assert from 'node:assert/strict'
const folder = process.argv[2]
if (!folder) throw Error('Supply the directory containing encoded.bin from tools/gi/measure.mjs')
const data = await readFile(join(folder, 'encoded.bin'))
const { nx, ny, nz, keys } = layout
const count = nx * ny * nz
assert.equal(data.length, count * keys * 11)
for (const [name, first, channels] of [
  ['bounce', 0, 6],
  ['shape', 6, 5],
]) {
  const width = (nx * channels * keys) / 3,
    height = ny * nz
  const pixels = Buffer.alloc(width * height * 3)
  for (let k = 0; k < keys; k++)
    for (let i = 0; i < count; i++) {
      const col = i % nx,
        row = Math.floor(i / nx)
      for (let j = 0; j < channels; j++) {
        const c = k * channels + j
        pixels[3 * (row * width + nx * Math.floor(c / 3) + col) + (c % 3)] =
          data[11 * (i + k * count) + j + first]
      }
    }
  const info = await sharp(pixels, { raw: { width, height, channels: 3 } })
    .png({ compressionLevel: 9 })
    .toFile('tools/gi/study/gi-' + name + '.png')
  console.log(name, width, height, info.size)
}
