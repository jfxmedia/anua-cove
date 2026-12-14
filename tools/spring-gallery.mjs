import { readFile, writeFile } from 'node:fs/promises'
import sharp from 'sharp'
const frames = []
const dir = 'docs/spring/'
const url = 'https://anua-cove.jesf777.workers.dev/?start='
for (const name of ['cenote', 'creek', 'outlet', 'meet', 'back', 'bank', 'sea', 'trail']) {
  const bytes = await sharp(dir + name + '.png')
    .webp({ quality: 94 })
    .toBuffer()
  frames.push('data:image/webp;base64,' + bytes.toString('base64'))
}
const comparisons = [
  [
    2,
    3,
    'Swell',
    'Outflow',
    'Incoming wave',
    'Where the currents meet',
    'The same view, 3.65 seconds apart. The wave spreads a fan of foam across the clear channel and briefly pushes water back toward the palms.',
    url + 'outlet',
  ],
  [
    3,
    4,
    'Return',
    'High water',
    '1.3 s later',
    'The creek takes over',
    'Watch the sand appear on the right bank. The centre of the channel is already running seaward as the last of the foam disperses.',
    url + 'outlet',
  ],
  [
    0,
    5,
    'Pool',
    'At the source',
    'From the bank',
    'Under the palms',
    'The source well is about a metre deep. Look through the reflected canopy for the bright ridges of sunlight moving over the sand.',
    url + 'cenote',
  ],
  [
    1,
    6,
    'Bends',
    'Looking out',
    'Looking inland',
    'Follow the sandbars',
    'A winding channel connects the pool to the shore. The water spreads around the inside bars and narrows again between the rocks.',
    url + 'creek',
  ],
  [
    7,
    1,
    'Beach',
    'Trailhead',
    'Open sand',
    'A longer walk to the sea',
    'The jungle edge moved inland by about five metres along the path and eleven by the spring. Walk out of the shade and turn right to find the creek.',
    url + 'trail',
  ],
]
const template = await readFile('tools/swim-gallery.html', 'utf8')
await writeFile(
  dir + 'compare.html',
  template
    .replace('Water studies · Anua Cove', 'Spring to sea · Anua Cove')
    .replace('aspect-ratio: 1.81', 'aspect-ratio: 1.666667')
    .replace('Measurements from the simulation', '960 × 576 game captures')
    .replace('GALLERY_DATA', () => JSON.stringify({ frames, comparisons })),
)
