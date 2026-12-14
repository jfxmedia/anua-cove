import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'
import { layout, islandLayout } from '../src/probe-layout.js'
const island = process.argv.includes('--island')
const { nx, nz, ny, keys: directions } = island ? islandLayout : layout
const keys = process.argv.includes('--sky-only') ? 0 : directions
const b = await readFile(join(process.argv[2], 'probes.bin'))
const a = new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4)
const n = nx * nz * ny,
  stride = 4 * (1 + keys)
if (a.length !== n * stride) throw Error('Probe count does not match tile dimensions')
// Filter the secondary light over one neighbour in each axis to soften
// Monte Carlo variance, leaving the direct shadow pass entirely dynamic.
for (const [skip, width] of [
  [1, nx],
  [nx, nz],
  [nx * nz, ny],
]) {
  const data = a.slice()
  for (let i = 0; i < n; i++) {
    let x = Math.floor(i / skip) % width
    if (x === 0 || x === width - 1) continue
    for (let j = i * stride; j < (i + 1) * stride; j++) {
      const w = j % stride < 4 ? 0.155 : 0.239
      a[j] += w * (data[j - skip * stride] + data[j + skip * stride] - 2 * data[j])
    }
  }
}
// A lossless RGB atlas avoids loss of precision from browser alpha handling.
// 2 tiles for sky + local occlusion, one per sun time, then Y moments.
const width = nx * (2 + keys + Math.ceil(keys / 3)),
  height = nz * ny
const bytes = Buffer.alloc(width * height * 3)
const byte = (v) => Math.round(255 * Math.max(0, Math.min(1, v)))
for (let i = 0; i < n; i++) {
  const p = i * stride,
    r = (Math.floor(i / nx) * width + (i % nx)) * 3
  bytes[r] = byte(a[p])
  bytes[r + 1] = byte(0.5 + a[p + 1])
  bytes[r + 2] = byte(0.5 + a[p + 2])
  bytes[r + 3 * nx] = byte(a[p + 3])
  for (let k = 0; k < keys; k++) {
    const c = 4 * (1 + k) + p,
      q = r + nx * 3 * (2 + k)
    const e = a[c] * 0.2126 + a[c + 1] * 0.7152 + a[c + 2] * 0.0722
    for (let j = 0; j < 3; j++) bytes[q + j] = byte(Math.sqrt(a[c + j] * 2.5))
    bytes[r + nx * 3 * (2 + keys + Math.floor(k / 3)) + (k % 3)] = byte(
      0.5 + (0.5 * a[c + 3]) / (e + 0.002),
    )
  }
}
if (keys)
  await sharp(bytes, { raw: { width, height, channels: 3 } })
    .png({ compressionLevel: 9 })
    .toFile('tools/gi/study/light.png')
const output = await sharp(bytes, { raw: { width, height, channels: 3 } })
  .extract({ left: 0, top: 0, width: 2 * nx, height })
  .png({ compressionLevel: 9 })
  .toFile(island ? 'public/assets/island-light.png' : 'public/assets/light.png')
console.log('Light atlas', output.width, output.height, output.size)
if (!island)
  for (const [x, z, y] of [
    [-0.5, 14, 2.5],
    [0.5, 11, 1.5],
    [0.5, 7.5, 1],
    [0, 3, 1],
    [0, -3, 0.5],
    [0.5, 0, 0.5],
    [2, 0, 2.5],
    [1.5, 14, 2],
  ]) {
    const p =
      stride * (Math.round(x * 2 + 40) + nx * (Math.round(z * 2 + 20) + nz * Math.round(y * 2 + 3)))
    console.log(
      [x, z, y],
      Array.from(
        [...a.slice(p, p + 4), ...(keys ? a.slice(p + 12, p + 16) : [])],
        (v) => +v.toFixed(3),
      ).join(' '),
    )
  }
