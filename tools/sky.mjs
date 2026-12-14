import { readFile } from 'node:fs/promises'
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js'
import { FloatType } from 'three'
import sharp from 'sharp'

// The disc and surrounding aerosol scattering are rendered at the clock's
// actual altitude. Remove the photographed sun without flattening the clouds.
export async function packSky(input, output) {
  const b = await readFile(input)
  const { data, width, height } = new HDRLoader()
    .setDataType(FloatType)
    .parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength))
  const rgb = Buffer.alloc((width * height * 3) / 2)
  for (let y = 0; y < height / 2; y++) {
    for (let x = 0; x < width; x++) {
      const dist = Math.hypot(4.21 * (x / width - 0.595), Math.PI * (y / height - 0.2339))
      const a = Math.min(1, Math.max(0, (dist - 0.083) / 0.22))
      const weight = a * a * (3 - 2 * a)
      for (let c = 0; c < 3; c++) {
        const value = data[(y * width + x) * 4 + c]
        const cloud = Math.min(value, 1 + 0.12 * c + weight * 7)
        rgb[(y * width + x) * 3 + c] = Math.round((255 * Math.log2(1 + cloud * 3.875)) / 5)
      }
    }
  }
  await sharp(rgb, { raw: { width, height: height / 2, channels: 3 } })
    .webp({ quality: 95, smartSubsample: true })
    .toFile(output)
}
