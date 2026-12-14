import { readFile } from 'node:fs/promises'
import sharp from 'sharp'
import { leafLayout } from '../src/probe-layout.js'
const { nx, nz, ny } = leafLayout
const samples = await readFile(process.argv[2])
if (samples.length !== nx * nz * ny) throw Error('Unexpected leaf volume size')
await sharp(samples, { raw: { width: nx * 4, height: (nz * ny) / 4, channels: 1 } })
  .toColourspace('b-w')
  .png({ compressionLevel: 9 })
  .toFile('public/assets/leaf-shelter.png')
