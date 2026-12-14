// Repack the scans by species. Variants of a species share a material.
import sharp from 'sharp'
import { map, mesh, src, out } from './scan-utils.mjs'
for (const [source, id, variants, res] of [
  [
    'root_cluster_02',
    'roots',
    [
      [7, 4900],
      [1, 1360],
      [0, 1000],
    ],
    1024,
  ],
  [
    'dry_branches_medium_01',
    'stick',
    [
      [0, 410],
      [1, 420],
      [2, 620],
    ],
    768,
  ],
  [
    'bark_debris_01',
    'chip',
    [
      [0, 210],
      [2, 245],
    ],
    512,
  ],
  [
    'rock_moss_set_01',
    'moss',
    [
      [3, 1550],
      [1, 1310],
    ],
    1024,
  ],
  [
    'periwinkle_plant',
    'bloom',
    [
      [0, 960],
      [3, 1610],
      [4, 1070],
    ],
    1024,
  ],
]) {
  const f = src + '/' + source
  let doc
  for (const [i, [index, count]] of variants.entries()) doc = mesh(f, id + i, index, count)
  const url = (key) => f + '/' + doc.images.find((i) => i.uri.includes('_' + key + '_')).uri
  await map(url('diff'), id, res, id === 'bloom' ? f + '/opacity.jpg' : null, 88)
  if (id === 'roots') await map(url('arm'), 'roots-arm', 1024)
  await map(url('nor_gl'), id + '-n', res, null, 85)
}
// One pair of samplers holds all four biomes. Border pixels extend the
// closest edge of each scan so even coarse filtering stays in its tile.
for (const [channel, name] of [
  ['Diffuse', 'strata'],
  ['nor_gl', 'strata-n'],
]) {
  const parts = []
  for (const [i, id] of [
    'forest_leaves_02',
    'dry_decay_leaves',
    'brown_mud_leaves_01',
    'coast_sand_03',
  ].entries()) {
    const input = await sharp(src + '/' + id + '/' + channel + '.jpg')
      .resize(992)
      .extend({ top: 16, bottom: 16, left: 16, right: 16, extendWith: 'repeat' })
      .png()
      .toBuffer()
    parts.push({ input, left: (i % 2) * 1024, top: (i >> 1) * 1024 })
  }
  await sharp({ create: { width: 2048, height: 2048, channels: 3, background: 'black' } })
    .composite(parts)
    .webp({ quality: name === 'strata' ? 88 : 82, effort: 5 })
    .toFile(out + name + '.webp')
}
