// Package actual unedited, matched High captures as a standalone A/B viewer.
import { readFile, writeFile } from 'node:fs/promises'
import sharp from 'sharp'
import assert from 'node:assert/strict'
const root = 'docs/hybrid/'
const shots = {},
  results = {}
for (const name of ['stone', 'trail', 'tide']) {
  const rgb = []
  for (const mode of ['Base', 'Full']) {
    const path = 'high/' + name + '-' + mode + '.png'
    const png = await readFile(root + path)
    const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true })
    assert.deepEqual([info.width, info.height, info.channels], [800, 450, 3])
    shots[path] = 'data:image/png;base64,' + png.toString('base64')
    rgb.push(data)
  }
  let changed = 0,
    sum = 0
  for (let i = 0; i < rgb[0].length; i += 3) {
    let max = 0
    for (let j = 0; j < 3; j++) {
      const d = Math.abs(rgb[0][i + j] - rgb[1][i + j])
      sum += d
      max = Math.max(max, d)
    }
    if (max >= 8) changed++
  }
  assert(changed > 0)
  results[name] = { changedAtLeast8: changed, pixels: 800 * 450, meanAbsoluteRGB: sum / rgb[0].length }
}
console.table(results)
await writeFile(root + 'frame-differences.json', JSON.stringify(results, null, 2) + '\n')
const html = await readFile(root + 'compare.html', 'utf8')
await writeFile(
  process.argv[2] || '../Anua-Cove-lighting.html',
  html.replace('const images = {}', () => 'const images = ' + JSON.stringify(shots)),
)
