// Package actual unedited, matched High captures as a standalone A/B viewer.
import { readFile, writeFile } from 'node:fs/promises'
import sharp from 'sharp'
import assert from 'node:assert/strict'
const wavelets = process.argv.includes('--wavelets')
const root = wavelets ? 'docs/wavelets/' : 'docs/surf/'
const [width, height] = wavelets ? [1008, 567] : [960, 540]
const shots = {},
  results = {}
for (const [name, frames] of Object.entries(
  wavelets
    ? { waves: ['without-wavelets', 'rocks'], stone: ['without-history', 'wash'] }
    : {
        rays: ['no-rays', 'sun'],
        mist: ['clear', 'pool'],
        rock: ['break', 'retreat'],
      },
)) {
  const rgb = []
  for (const mode of frames) {
    const path = 'high/' + mode + '.png'
    const png = await readFile(root + path)
    const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true })
    assert.deepEqual([info.width, info.height, info.channels], [width, height, 3])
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
  results[name] = {
    changedAtLeast8: changed,
    pixels: width * height,
    meanAbsoluteRGB: sum / rgb[0].length,
  }
}
console.table(results)
await writeFile(root + 'frame-differences.json', JSON.stringify(results, null, 2) + '\n')
let html = await readFile(root + 'compare.html', 'utf8')
if (wavelets) {
  const trace = await readFile(root + 'trace.js', 'utf8')
  html = html.replace('<script src="trace.js"></script>', () => '<script>' + trace + '</script>')
} else {
  // The archived pair shows rock impacts. Fresh captures use a falling stone.
  const { frames } = JSON.parse(await readFile(root + 'high/checks.json', 'utf8'))
  if (frames.find((f) => f.name === 'pool')?.stones === 1) {
    html = html.replace(
      /Watch the two impact points on the boulder\.[^']+/,
      'Look for the faint mist just above the stone’s entry. The same drops and foam appear in both frames.',
    )
  }
}
await writeFile(
  wavelets ? '../Anua-Rock-Pools.html' : process.argv[2] || '../Anua-Cove-water.html',
  html.replace('const images = {}', () => 'const images = ' + JSON.stringify(shots)),
)
