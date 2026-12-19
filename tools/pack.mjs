import { readFileSync as read, existsSync } from 'node:fs'
import { packSky } from './sky.mjs'
import { map, mesh, src, out } from './scan-utils.mjs'
for (const [k, id] of [
  ['coast_sand_01', 'sand'],
  ['sand_01', 'dune'],
  ['forest_ground_04', 'earth'],
  ['palm_tree_bark', 'bark'],
]) {
  const folder = src + '/' + k
  await map(folder + '/Diffuse.jpg', id)
  await map(folder + '/nor_gl.jpg', id + '-n', 1024, null, 82)
}
for (const [k, id, num, high, low, prefix = '', size = 1024] of [
  ['namaqualand_boulder_03', 'reef', 0, 14400, 1300],
  ['fern_02', 'fern', 0, 1350, 410],
  ['namaqualand_boulder_06', 'granite', 0, 7100, 660],
  ['namaqualand_boulder_04', 'tor', 0, 18100, 1150, '', 2048],
  ['rock_07', 'shard', 0, 4200, 530, '', 768],
  ['rock_09', 'pebble', 0, 490, 110, '', 512],
  ['lambis_shell', 'shell', 0, 1250, 0, '', 512],
  ['calathea_orbifolia_01', 'calathea', 0, 1960, 440],
  ['anthurium_botany_01', 'arum', 0, 2300, 457],
  ['pachira_aquatica_01', 'tree', 2, 1350, 235, 'bark_', 1536],
  ['pachira_aquatica_01', 'leaves', 6, 3800, 790, 'leaves_'],
]) {
  const f = src + '/' + k,
    doc = mesh(f, id, num, high)
  if (low) mesh(f, id + '-lo', num, low)
  const tex = (key) =>
    id === 'tor' && key !== '_arm'
      ? f + '/' + (key === 'diff' ? 'Diffuse' : 'nor_gl') + '.jpg'
      : f + '/' + doc.images.find((im) => im.uri.includes(prefix + key)).uri
  await map(
    id === 'tree' ? tex('diff').replace('_1k.jpg', '_2k.jpg') : tex('diff'),
    id,
    size,
    existsSync(f + '/alpha.jpg') && id !== 'tree' ? f + '/alpha.jpg' : null,
  )
  if (!['pebble', 'shell', 'tree'].includes(id)) await map(tex('nor_gl'), id + '-n', size, null, 82)
  if (['tor', 'reef', 'granite', 'shard'].includes(id)) await map(tex('_arm'), id + '-arm', 768)
}
await packSky(src + '/kloofendal_48d_partly_cloudy_puresky/hdri.hdr', out + 'sky.webp')
