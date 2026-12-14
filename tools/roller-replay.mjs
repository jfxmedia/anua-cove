// Package the frames from the running game with an earlier shore trace at
// exactly the same world-space sample. No rendering or motion interpolation.
import { readFile, writeFile } from 'node:fs/promises'
import * as T from 'three'
import sharp from 'sharp'
import { land } from '../src/coast.js'
import { setSwellField, tide } from '../src/surf.js'
import assert from 'node:assert/strict'
const base = 'docs/rollers/'
const read = async (name) => JSON.parse(await readFile(base + name + '.json', 'utf8'))
const dir = process.env.FRAMES || 'captures/rollers'
const { log, fps, frames } = await read('film')
const old = await read('previous')
const before = old.trace.find((q) => q.x === -2 && q.z === -2).mm
const c = new T.PerspectiveCamera(64, 16 / 9, 0.035, 425)
c.position.set(-2.68, land(-2.68, 0.85) + 1.62, 0.85)
c.rotation.set(-0.35, -0.53, 0, 'YXZ')
c.updateMatrixWorld()
setSwellField(await sharp('public/assets/swell.png').raw().toBuffer())
const stills = [],
  rows = []
for (const [i, { t, surface }] of log.entries()) {
  const y = tide(-2, -2, t),
    v = new T.Vector3(-2, y, -2).project(c)
  const check = tide(-2, -3, t)
  assert(Math.abs(surface[1] - check) < 0.0001)
  const frame = dir + '/' + String(i).padStart(3, '0') + '.png'
  const b = await sharp(frame).webp({ quality: 85 }).toBuffer()
  stills.push(b.toString('base64'))
  rows.push([before[Math.round(t * old.hz)] * 0.1, y * 100, 50 * (1 + v.x), 50 * (1 - v.y)])
}
assert.equal(rows.length, frames)
const shell = await readFile('tools/pool-replay.html', 'utf8')
const html = (await readFile('tools/roller-replay.html', 'utf8'))
  .replace('SHARED_STYLE', () => shell.match(/<style>([\s\S]*?)<\/style>/)[1])
  .replace('DATA_RECORD', () => JSON.stringify({ stills, rows, fps }))
await writeFile(base + 'compare.html', html)
