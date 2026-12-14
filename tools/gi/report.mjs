// Bundle the four matched pairs and measurement table. No CDN or network.
import { readFile, writeFile } from 'node:fs/promises'
import sharp from 'sharp'
import assert from 'node:assert/strict'
const root = 'docs/gi/'
const images = {},
  differences = {}
for (const name of ['stone', 'trail', 'palms', 'tide']) {
  const pair = []
  for (const mode of ['Base', 'Full']) {
    const file = (name === 'trail' ? 'mobile' : 'high') + '/' + name + '-' + mode + '.png'
    const png = await readFile(root + file)
    images[file] = 'data:image/png;base64,' + png.toString('base64')
    pair.push(await sharp(png).removeAlpha().raw().toBuffer())
  }
  assert.equal(pair[0].length, pair[1].length)
  let sum = 0,
    threshold = 0
  for (let i = 0; i < pair[0].length; i += 3) {
    let largest = 0
    for (let j = 0; j < 3; j++) {
      const d = Math.abs(pair[0][i + j] - pair[1][i + j])
      sum += d
      largest = Math.max(largest, d)
    }
    if (largest >= 8) threshold++
  }
  differences[name] = {
    meanAbsoluteRGB: sum / pair[0].length,
    fractionAtLeast8: (threshold * 3) / pair[0].length,
  }
  assert(threshold > 0)
}
console.table(differences)
await writeFile(root + 'frame-differences.json', JSON.stringify(differences, null, 2) + '\n')
const measurements = JSON.parse(await readFile(root + 'measurement.json', 'utf8'))
const html = await readFile(root + 'compare.html', 'utf8')
await writeFile(
  process.argv[2] || 'Anua-GI-study.html',
  html
    .replace('const images = {}', () => 'const images = ' + JSON.stringify(images))
    .replace('const data = null', () => 'const data = ' + JSON.stringify(measurements)),
)
