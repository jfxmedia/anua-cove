import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import sharp from 'sharp'
import { bounceLayout } from '../src/probe-layout.js'
import { waterSettings } from '../src/quality.js'
import { bounceTime, irradiance } from '../src/irradiance.js'

test('one fixed water profile, maximum detail', () => {
  assert.deepEqual(waterSettings, { caustics: 2, reflections: 2, wavelets: 2, mist: true, foam: 1.5 })
  assert.throws(() => {
    waterSettings.foam = 1
  }, TypeError)
})

test('settings group graphics, island and tools without changing fixed simulation controls', async () => {
  const html = await readFile('index.html', 'utf8')
  const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]))
  for (const name of ['graphics', 'island', 'tools']) {
    assert.match(html, new RegExp('id="' + name + 'Tab"[^>]*role="tab"[^>]*aria-controls="' + name + 'Page"'))
    assert.match(html, new RegExp('id="' + name + 'Page"[^>]*role="tabpanel"[^>]*aria-labelledby="' + name + 'Tab"'))
  }
  for (const id of [
    'superResolution',
    'manualScale',
    'reconstructionProfile',
    'gi',
    'firstPerson',
    'thirdPerson',
    'hour',
    'renderScale',
    'effectScale',
    'pin',
    'benchmark',
    'reset',
    'jump',
    'drop',
  ])
    assert(ids.has(id), id)
  for (const id of [
    'giFull',
    'waterTab',
    'waterPage',
    'scale',
    'mobile',
    'high',
    'foam',
    'graphicsReset',
  ])
    assert(!ids.has(id), id)
  const main = await readFile('src/main.js', 'utf8')
  const input = await readFile('src/input.js', 'utf8')
  assert.match(html, /<button[^>]*id="gi"[^>]*aria-pressed="false"[^>]*aria-keyshortcuts="G"/)
  assert.match(input, /KeyG.*actions[.]active.*actions[.]toggleGI/)
  assert.doesNotMatch(
    main,
    /params\.(get|has)\(['"](quality|lighting|scale|gi|caustics|reflections|wavelets|mist|foam)['"]\)/,
  )
})

test('the only optional GI field matches the current island and rejects old lighting maps', async () => {
  const files = await readdir('public/assets')
  assert(files.includes('light.png'))
  assert.deepEqual(
    files.filter((file) => file.startsWith('gi-')),
    ['gi-island.png'],
  )
  const { nx, ny, nz, keys } = bounceLayout
  const { width, height, channels } = await sharp('public/assets/gi-island.png').metadata()
  assert.deepEqual([width, height, channels], [2 * nx * keys, ny * nz, 3])
  assert(Math.max(2 * nx, nz, ny * keys) <= 256, 'fits minimum WebGL 2 volume size')
  assert.throws(() => irradiance({}, { width: 1134, height: 1625 }), /Sky atlas/)
})

test('Bounce keys follow the day and moon arcs without wrapping into a different slice', () => {
  for (const [hour, expected] of [
    [6, 0],
    [7.5, 1],
    [12, 4],
    [16.5, 7],
    [18, 0],
    [21, 2],
    [0, 4],
    [24, 4],
  ])
    assert.equal(bounceTime(hour), expected)
  for (let h = -1; h < 27; h += 0.047) assert(bounceTime(h) >= 0 && bounceTime(h) < 8)
})
