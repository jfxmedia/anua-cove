// KTX-Software 4.4.2 (native ASTC, not Basis). Explicit numerical box
// averages mirror the existing RGBA8 mip pass, including straight alpha.
// TOKTX and KTX can point at an unpacked official release.
import { execFileSync } from 'node:child_process'
import { mkdir } from 'node:fs/promises'
import sharp from 'sharp'
import { foliageMaps, foliageBlock } from '../src/scenery-maps.js'

const root = '.build/foliage'
await mkdir(root, { recursive: true })
const targets = process.argv.slice(2)
for (const id of targets.length ? targets : foliageMaps) {
  if (!foliageMaps.has(id)) throw Error('Unknown foliage map ' + id)
  let { data, info: { width, height } } = await sharp('public/assets/' + id + '.webp')
    .ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const files = []
  while (true) {
    const output = root + '/' + id + '-' + files.length.toString().padStart(2, '0') + '.png'
    await sharp(data, { raw: { width, height, channels: 4 } }).png().toFile(output)
    files.push(output)
    if (width === 1 && height === 1) break
    if (width !== height || width % 2) throw Error('Expected square power-of-two foliage source')
    const next = Buffer.alloc(width * height)
    for (let y = 0; y < height / 2; y++) for (let x = 0; x < width / 2; x++) {
      const a = 4 * (2 * y * width + 2 * x), b = 4 * (y * width / 2 + x)
      for (let c = 0; c < 4; c++) {
        const sum = data[a+c]+data[a+c+4]+data[a+c+4*width]+data[a+c+4*width+4]
        // RGBA8 round-to-nearest-even (ties may differ by one GPU code).
        const low = sum >> 2, rem = sum & 3
        next[b+c] = low + Number(rem > 2 || (rem === 2 && (low & 1) !== 0))
      }
    }
    width /= 2
    height /= 2
    data = next
  }
  const raw = root + '/' + id + '.ktx2'
  const edge = foliageBlock(id)
  const dest = 'public/assets/' + id + '-astc.ktx2'
  execFileSync(process.env.TOKTX || 'toktx', [
    '--t2','--encode','astc','--astc_blk_d',edge + 'x' + edge,'--astc_quality','thorough',
    '--assign_oetf','linear','--mipmap','--threads','3',raw,...files,
  ], { stdio: 'inherit' })
  execFileSync(process.env.KTX || 'ktx', ['deflate','--zstd','9',raw,dest], {stdio:'inherit'})
  execFileSync(process.env.KTX || 'ktx', ['validate',dest], {stdio:'inherit'})
}
