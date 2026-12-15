// Keep the summed RGB and first moment of the two traced diffuse bounces.
// Read pixels straight into one 3D texture. Each depth slice is a row of
// XZ planes with RGB on the left and direction on the right.
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'
import { bounceLayout } from '../../src/probe-layout.js'
const { nx, nz, ny, keys } = bounceLayout
const n = nx * nz * ny
const file = await readFile(join(process.argv[2], 'transport.bin'))
const path = new Float32Array(file.buffer, file.byteOffset, file.byteLength / 4)
if (path.length !== n * keys * 22) throw Error('Unexpected transport volume')
const values = new Float32Array(n * keys * 6)
for (let i = 0; i < n; i++)
  for (let k = 0; k < keys; k++) {
    const src = (i * keys + k) * 22
    const dst = (i + n * k) * 6
    for (let j = 0; j < 6; j++) values[dst + j] = path[src + j] + path[src + j + 11]
  }
// Smooth energy and moments together before normalizing. Do not blend
// different hours, adjacent rows or opposite faces of the volume.
for (const [stride, size] of [
  [1, nx],
  [nx, nz],
  [nx * nz, ny],
]) {
  const prev = values.slice()
  for (let i = 0; i < n * keys; i++) {
    const q = Math.floor(i / stride) % size
    if (q === 0 || q === size - 1) continue
    for (let j = i * 6; j < i * 6 + 6; j++)
      values[j] += 0.16 * (prev[j - 6 * stride] + prev[j + 6 * stride] - 2 * prev[j])
  }
}
const rgb = Buffer.alloc(n * keys * 6)
const byte = (x) => Math.round(255 * Math.min(1, Math.max(0, x)))
for (let i = 0; i < n * keys; i++) {
  const j = i * 6
  const y = 0.2126 * values[j] + 0.7152 * values[j + 1] + 0.0722 * values[j + 2]
  const pixel = (i + nx * Math.floor(i / nx)) * 3
  for (let c = 0; c < 3; c++) {
    rgb[pixel + c] = byte(Math.sqrt(values[j + c] * 2.5))
    rgb[pixel + nx * 3 + c] = byte(0.5 + (0.5 * values[j + 3 + c]) / (y + 0.00025))
  }
}
// Reshape the byte stream to stay below the 2D canvas size limit.
const info = await sharp(rgb, { raw: { width: 2 * nx * keys, height: ny * nz, channels: 3 } })
  .png({ compressionLevel: 9 })
  .toFile('public/assets/gi-island.png')
console.log('Directional island lighting', info.size, 'bytes')
