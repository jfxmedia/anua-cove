// Offline only. The red, green and blue channels stay conventional. Height
// travels in the normal map's alpha, roughness in diffuse alpha. Material
// scans are packed directly from the originals, never re-encoded from WebP.
import sharp from 'sharp'
import { map, out, src } from './scan-utils.mjs'
import { clamp } from '../src/coast.js'
import { readFileSync } from 'node:fs'
const file = (id, channel) => src + '/' + id + '/' + channel + '.jpg'
const target = (id) => out + id + '.webp'
const gray = (path, size) => sharp(path).greyscale().resize(size, size).raw().toBuffer()
const rgb = (path, size) => sharp(path).removeAlpha().resize(size, size).raw().toBuffer()
const raw = (size, channels) => ({ raw: { width: size, height: size, channels } })
// Normalize only the height ranges. Scans use different black levels. Reserve
// the bottom of alpha to avoid large roundoff errors after browser decoding.
const layers = [
  ['coast_sand_01', 'sand', 135, 168],
  ['sand_01', 'dune', 155, 258],
  ['forest_ground_04', 'earth', 99, 65],
  ['palm_tree_bark', 'bark', 124, 108],
  ['forest_leaves_02', 'strata0', 111, 166],
  ['dry_decay_leaves', 'strata1', 88, 104],
  ['brown_mud_leaves_01', 'strata2', 73, 85],
  ['coast_sand_03', 'strata3', 170, 122],
]
const pack = (v) => Math.round(255 * clamp(0.52 + 0.78 * v, 0.14, 0.96))
async function save(data, id, size, quality = 89) {
  await sharp(data, raw(size, 4)).webp({ quality, alphaQuality: 48, effort: 4 }).toFile(target(id))
}
for (const normal of [true, false]) {
  const pieces = []
  for (const [asset, name, center, range] of layers) {
    const atlas = name.startsWith('strata')
    const size = atlas ? 992 : 1024
    const diffuse = await rgb(file(asset, normal ? 'nor_gl' : 'Diffuse'), size)
    const scan = await gray(file(asset, normal ? 'Displacement' : 'Rough'), size)
    const a = Buffer.alloc(4 * size * size)
    for (let i = 0; i < scan.length; i++) {
      for (let j = 0; j < 3; j++) a[4 * i + j] = diffuse[3 * i + j]
      a[4 * i + 3] = normal ? pack((scan[i] - center) / range) : Math.max(40, scan[i])
    }
    if (atlas) {
      const i = pieces.length
      const input = await sharp(a, raw(size, 4))
        .extend({ top: 16, bottom: 16, left: 16, right: 16, extendWith: 'repeat' })
        .png()
        .toBuffer()
      pieces.push({ input, left: (i % 2) * 1024, top: (i >> 1) * 1024 })
    } else await save(a, name + (normal ? '-n' : ''), size, normal ? 87 : 89)
  }
  const data = await sharp({
    create: { width: 2048, height: 2048, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  })
    .composite(pieces)
    .raw()
    .toBuffer()
  await save(data, normal ? 'strata-n' : 'strata', 2048, normal ? 84 : 88)
  console.log('Baked', normal ? 'height' : 'roughness', 'for eight ground and bark swatches.')
}
// The landmark and reef 1K displacement files have almost no usable
// contrast. Integrate the local slopes of the original GL normal map
// instead. The damped Poisson solve recovers short-range relief without
// accumulating a slope across unrelated UV islands. Green points up in
// the source. Image-space Y increases downwards.
function integrate(a, n) {
  const N = n * n,
    source = new Float32Array(N)
  let h = new Float32Array(N),
    next = new Float32Array(N)
  for (let i = n + 1; i < N - n - 1; i++) {
    source[i] = (a[3 * (i + 1)] - a[3 * (i - 1)] - a[3 * (i + n) + 1] + a[3 * (i - n) + 1]) / 254
  }
  for (let pass = 0; pass < 30; pass++) {
    for (let i = n + 1; i < N - n - 1; i++)
      next[i] = (h[i - 1] + h[i + 1] + h[i - n] + h[i + n] + source[i]) / 4.095
    ;[h, next] = [next, h]
  }
  return h
}
for (const [asset, name, size, center, range] of [
  ['namaqualand_boulder_04', 'tor', 2048],
  ['namaqualand_boulder_03', 'reef', 1024],
  ['namaqualand_boulder_06', 'granite', 1024, 188, 9],
  ['rock_07', 'shard', 768, 179, 25],
  ['root_cluster_02', 'roots', 1024, 184, 55],
  ['rock_09', 'pebble', 512, 121, 43],
]) {
  const model = JSON.parse(readFileSync(src + '/' + asset + '/model.gltf'))
  const path = (key) =>
    src + '/' + asset + '/' + model.images.find((i) => i.uri.includes('_' + key + '_')).uri
  const source = await rgb(name === 'tor' ? file(asset, 'nor_gl') : path('nor_gl'), size)
  const relief = integrate(source, size)
  const disp = range ? await gray(file(asset, 'Displacement'), size) : null
  const arm = await rgb(path('arm'), size)
  const a = Buffer.alloc(4 * size * size)
  for (let i = 0; i < relief.length; i++) {
    for (let j = 0; j < 3; j++) a[4 * i + j] = source[3 * i + j]
    const detail = relief[i] * 0.85 + 0.35 * (arm[i * 3] / 255 - 0.84)
    a[4 * i + 3] = pack(
      disp?.length ? detail * 0.67 + 0.34 * clamp((disp[i] - center) / range, -0.6, 0.6) : detail,
    )
  }
  await save(a, name + '-n', size, 86)
  console.log('Baked local relief on', name)
}
await map(src + '/lambis_shell/textures/lambis_shell_nor_gl_1k.jpg', 'shell-n', 512, null, 87)
await map(
  src + '/pachira_aquatica_01/textures/pachira_aquatica_01_bark_nor_gl_2k.jpg',
  'tree-n',
  1536,
  null,
  87,
)
// Pack caustic flux alongside the two water slopes, saving one fragment
// sampler for the local impressions field on 16-unit WebGL 2 devices.
const field = await rgb(out + 'capillary.png', 512)
const flux = await gray(out + 'caustic.webp', 512)
for (let i = 0; i < flux.length; i++) field[i * 3 + 2] = flux[i]
await sharp(field, raw(512, 3))
  .png()
  .toFile(out + 'capillary.png')
