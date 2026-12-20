// BASISU points to Basis Universal 1.16.3 (@gpu-tex-enc/basis 1.16.4).
// Use the same unflipped, numeric RGB and linear mip averages as the GPU.
import { execFileSync } from 'node:child_process'
import { mkdir } from 'node:fs/promises'
import sharp from 'sharp'
import { sceneryMaps } from '../src/scenery-maps.js'

await mkdir('.build/scenery', { recursive: true })
for (const id of sceneryMaps) {
  const input = '.build/scenery/' + id + '.png'
  const image = sharp('public/assets/' + id + '.webp')
  if ((await image.metadata()).hasAlpha) throw Error('Expected opaque RGB for ' + id)
  await image.png().toFile(input)
  execFileSync(
    process.env.BASISU || 'basisu',
    [
      '-file',
      input,
      '-output_file',
      'public/assets/' + id + '.ktx2',
      '-ktx2',
      '-no_alpha',
      '-mipmap',
      '-mip_linear',
      '-q',
      '240',
      '-comp_level',
      '1',
      '-max_threads',
      '4',
    ],
    { stdio: 'inherit' },
  )
}
