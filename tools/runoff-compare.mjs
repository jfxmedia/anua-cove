// Compare the same patch of the low slab in matched 591 x 1070 captures.
// A 2x2 derivative block makes one pixel parity jump more than the other.
// Normalizing by total contrast helps separate that from the brightness of the sun.
import sharp from 'sharp'
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'

const dir = 'docs/runoff/'
const patch = { left: 224, top: 370, width: 86, height: 66 }
const file = (version, t) => dir + version + '/' + t + '.png'
async function measure(version, t) {
  const p = await sharp(file(version, t)).extract(patch).greyscale().raw().toBuffer()
  const { width: w, height: h } = patch
  const sums = [0, 0, 0, 0]
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x
      sums[x % 2] += Math.abs(p[i] - p[i - 1])
      sums[2 + (y % 2)] += Math.abs(p[i] - p[i - w])
    }
  const [a, b, c, d] = sums
  const edges = (w - 2) * (h - 2) * 0.5
  return {
    evenOddX: [a / edges, b / edges],
    evenOddY: [c / edges, d / edges],
    imbalance: (Math.abs(a - b) + Math.abs(c - d)) / (a + b + c + d),
  }
}
const shots = async (version) => JSON.parse(await readFile(dir + version + '/report.json', 'utf8'))
const before = await shots('before'),
  after = await shots('after')
const frames = [],
  comparisons = [],
  records = []
const moments = [
  [
    21.4,
    'Retreat',
    'Sun on the wet slab',
    'Drag through the bright reflection on the left. The new highlights curve around the raised center of the slab.',
  ],
  [
    16.4,
    'Approach',
    'Between waves',
    'The higher stone dries first. Small low spots hold water as the next wave approaches.',
  ],
  [
    18.65,
    'Rise',
    'Rising water',
    'The fresh layer of water follows the wave up the face and spreads into the hollows.',
  ],
  [
    19.85,
    'Wash',
    'Over the ledge',
    'Foam covers the lower edge. The upper surface stays dark where the previous wash soaked into the stone.',
  ],
  [
    24.2,
    'Drain',
    'The next backwash',
    'Runoff follows the same grooves at a different water level. The shine fades faster than the wet stain.',
  ],
]
assert.deepEqual(before.errors, [])
assert.deepEqual(after.errors, [])
assert.equal(after.frames.length, before.frames.length)
for (const [i, frame] of before.frames.entries()) {
  const { t, width, height, level } = frame
  const fixed = after.frames[i]
  assert.equal(width, 591)
  assert.equal(height, 1070)
  assert.deepEqual([fixed.t, fixed.width, fixed.height, fixed.level], [t, width, height, level])
  const a = await measure('before', t),
    b = await measure('after', t)
  records.push({ t, before: a, after: b })
}
const average = (side) => records.reduce((v, m) => v + m[side].imbalance, 0) / records.length
const report = { patch, meanBefore: average('before'), meanAfter: average('after'), records }
console.log('Parity imbalance', report.meanBefore, report.meanAfter)
console.table(
  records.map(({ t, before, after }) => ({ t, before: before.imbalance, after: after.imbalance })),
)
await writeFile(dir + 'check.json', JSON.stringify(report, null, 2))
for (const [t, name, title, caption] of moments) {
  const i = frames.length
  for (const side of ['before', 'after']) {
    const crop = await sharp(file(side, t))
      .extract({ left: 78, top: 252, width: 435, height: 300 })
      .png()
      .toBuffer()
    frames.push('data:image/png;base64,' + crop.toString('base64'))
  }
  comparisons.push([
    i,
    i + 1,
    name,
    'Before',
    'After',
    title,
    caption,
    'https://anua-cove.jesf777.workers.dev/?start=runoff',
  ])
}
const html = (await readFile('tools/swim-gallery.html', 'utf8'))
  .replaceAll('Water studies', 'Rock runoff')
  .replace('aspect-ratio: 1.81', 'aspect-ratio: 1.45')
  .replace('Measurements from the simulation', 'Same camera, sun and wave time')
  .replace('GALLERY_DATA', () => JSON.stringify({ frames, comparisons }))
await writeFile(dir + 'compare.html', html)
assert(report.meanAfter < report.meanBefore * 0.5)
