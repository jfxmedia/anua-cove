// Package the actual mobile frames with the two corresponding grid samples.
// The points below use the same first-person camera and world coordinates.
import { readFile, writeFile } from 'node:fs/promises'
import * as T from 'three'
import sharp from 'sharp'
import { land } from '../src/coast.js'
import { poolBounds } from '../src/wave-layout.js'
import assert from 'node:assert/strict'
const dir = process.env.FRAMES || 'captures/pool'
const { log, fps, frames } = JSON.parse(await readFile('docs/pool/film.json', 'utf8'))
assert.equal(frames, log.length)
const camera = new T.PerspectiveCamera(64, 16 / 9, 0.035, 425)
camera.position.set(-8.28, land(-8.28, -0.27) + 1.62, -0.27)
camera.rotation.set(-0.78, -0.32, 0, 'YXZ')
camera.updateMatrixWorld()
function position(x, z, d) {
  const { left, south } = poolBounds
  const center = (v, origin) => origin + (Math.floor((v - origin) * 8) + 0.5) / 8
  x = center(x, left)
  z = center(z, south)
  const q = new T.Vector3(x, land(x, z) + d, z).project(camera)
  return [50 * (q.x + 1), 50 * (1 - q.y)]
}
const stills = []
for (const [i, row] of log.entries()) {
  row.a = position(-7.66, -2.29, row.inletDepth)
  row.b = position(-7.94, -1.24, row.depth)
  const file = dir + '/' + String(i).padStart(3, '0') + '.png'
  stills.push((await sharp(file).webp({ quality: 87 }).toBuffer()).toString('base64'))
}
const source = await readFile('tools/pool-replay.html', 'utf8')
const html = source.replace('DATA_RECORD', () => JSON.stringify({ log, fps, stills }))
assert(html.length > 1000000)
await writeFile('docs/pool/replay.html', html)
console.log('Replay bytes', Buffer.byteLength(html))
