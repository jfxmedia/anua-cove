// Pack Poly Haven's CC0 Palm Bark scan for the existing bark shader.
import { join } from 'node:path'
import sharp from 'sharp'

const source = process.argv[2]
if (!source) throw Error('Pass the directory of the four 1K scan maps from docs/FLORA.md')

const size = 512
async function pack(rgb, scalar, name, quality) {
  const channel = await sharp(join(source, scalar)).resize(size, size).extractChannel(0).raw().toBuffer()
  await sharp(join(source, rgb)).resize(size, size).toColourspace('srgb').removeAlpha()
    .joinChannel(channel, { raw: { width: size, height: size, channels: 1 } })
    .webp({ quality, alphaQuality: 76, effort: 5 })
    .toFile('public/assets/' + name + '.webp')
}

await pack('diff.jpg', 'rough.jpg', 'coastal-palm-bark', 79)
await pack('normal.jpg', 'height.png', 'coastal-palm-bark-n', 85)
