import { readFile, writeFile } from 'node:fs/promises'
import sharp from 'sharp'
const base = 'docs/swim/'
const names = [
  'shore/incoming',
  'shore/surge',
  'shore/runoff',
  'shore/sand',
  'shore/pools',
  'float',
  'dive',
  'window',
  'bottom',
]
const frames = []
for (const name of names) {
  const image = await sharp(base + name + '.png')
    .webp({ quality: 94 })
    .toBuffer()
  frames.push('data:image/webp;base64,' + image.toString('base64'))
}
const load = async (name) => JSON.parse(await readFile(base + name + '.json', 'utf8'))
const r = await load('swash'),
  s = await load('swim')
const depth = (t) => 100 * r.ledger[Math.round(10 * t)].heights[0][0]
const cm = (n) => Math.abs(n).toFixed(1) + ' cm'
const link = 'https://anua-cove.jesf777.workers.dev/?start='
const comparisons = [
  [
    0,
    1,
    'West shelf',
    'Incoming',
    'Crest',
    'The larger swell',
    'At the same spot on this shelf, ordinary waves peaked ' +
      cm(100 * r.calm.peakLedgeDepth) +
      ' below the top. The larger swell covered it with ' +
      cm(100 * r.energetic.peakLedgeDepth) +
      ' of water.',
    'set&view=first&hour=9.2',
  ],
  [
    1,
    2,
    'Runoff',
    'Crest',
    'Retreat',
    'The rock drains',
    'The waterline drops first. A thin film, dark stain and drips remain. During the five seconds around the swell the simulation generated ' +
      r.energetic.runoff +
      ' runoff drops, compared with ' +
      r.calm.runoff +
      ' in a quieter five seconds.',
    'set&view=first&hour=9.2',
  ],
  [
    3,
    4,
    'Sand',
    'Run-up',
    'Retreat',
    'Water left in the sand',
    'Depth at the center of the hollow fell from ' +
      cm(depth(21.2)) +
      ' to ' +
      cm(depth(25.9)) +
      ' in 4.7 seconds. The surrounding sand holds a reflective film as the shallower edges drain.',
    'pools&view=first&hour=9.5',
  ],
  [
    5,
    6,
    'Swim',
    'Floating',
    'Diving',
    'Below the surface',
    'One press of Space or Dive took the swimmer’s eyes ' +
      (s.dive.waterY - s.dive.pos[1]).toFixed(2) +
      ' m below the surface in this test. Swim forward and look down to descend. Press again to surface.',
    'swim',
  ],
  [
    7,
    8,
    'Light',
    'Look up',
    'Look down',
    'Light through the waves',
    'Look up to see a refracted patch of sky surrounded by reflections. Look down to see the same moving surface focus sunlight onto the seabed. Switch to first person for these views.',
    'swim&view=first',
  ],
].map((q) => [...q.slice(0, 7), link + q[7]])
const html = (await readFile('tools/swim-gallery.html', 'utf8')).replace('GALLERY_DATA', () =>
  JSON.stringify({ frames, comparisons }),
)
await writeFile(base + 'compare.html', html)
