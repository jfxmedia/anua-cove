import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { waterSettings } from '../src/quality.js'
import { irradiance } from '../src/irradiance.js'

test('one fixed water profile, maximum detail', () => {
  assert.deepEqual(waterSettings, { caustics: 2, reflections: 2, wavelets: 2, mist: true, foam: 1.5 })
  assert.throws(() => {
    waterSettings.foam = 1
  }, TypeError)
})

test('the panel offers resolution alongside play and measurement controls', async () => {
  const html = await readFile('index.html', 'utf8')
  const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]))
  for (const id of [
    'firstPerson',
    'thirdPerson',
    'hour',
    'renderScale',
    'pin',
    'benchmark',
    'reset',
    'jump',
    'drop',
  ])
    assert(ids.has(id), id)
  for (const id of [
    'gi',
    'giFull',
    'graphicsTab',
    'waterTab',
    'graphicsPage',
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
  assert.doesNotMatch(input, /KeyG\b|selectGI|toggleGI/)
  assert.doesNotMatch(
    main,
    /params\.(get|has)\(['"](quality|lighting|scale|gi|caustics|reflections|wavelets|mist|foam)['"]\)/,
  )
})

test('the game ships only the visibility atlas and rejects old full lighting maps', async () => {
  const files = await readdir('public/assets')
  assert(files.includes('light.png'))
  assert.deepEqual(
    files.filter((file) => file.startsWith('gi-')),
    [],
  )
  assert.throws(() => irradiance({}, { width: 1134, height: 1625 }), /Sky atlas/)
})
