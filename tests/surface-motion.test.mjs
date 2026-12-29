import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import { leafMotionGLSL, leafDriftWGSL, waterMotionGLSL } from '../src/surface-motion.js'

test('slow leaf codes resolve subpixel wind and preserve all faster offsets', () => {
  // Check the actual decoder table, including signs across the two axes.
  const directions = [...leafDriftWGSL.matchAll(/vec2f\(([-.\d]+),([-.\d]+)\)/g)]
    .map(([, x, y]) => [Number(x), Number(y)])
  assert.equal(directions.length, 14)
  const offsets = [[0, 0]]
  for (const radius of [.16, .5, 1.25, 3, .065]) {
    const ring = radius === .065 ? directions.slice(0, 6) : directions.slice(6)
    for (const [i, [x, y]] of ring.entries()) {
      const angle = 2 * Math.PI * i / ring.length
      assert(Math.hypot(x - Math.cos(angle), y - Math.sin(angle)) < 1e-6)
      offsets.push([radius * x, radius * y])
    }
  }
  assert.equal(offsets.length, 255 - 216)
  assert.match(leafMotionGLSL, /leafDrift.z<\.999\|\|dot\(v,v\)>16\./)
  assert.match(leafMotionGLSL, /249\.\+axis/)
  assert.match(leafDriftWGSL, /slow\[k-249u\]\*\.065/)
  // Compare the two projected lengths used in the fragment shader with
  // an exhaustive nearest-offset search across every angular boundary.
  for (let degrees = 0; degrees < 360; degrees += 2) {
    const angle = degrees * Math.PI / 180
    for (const r of [.02, .05, .065, .11, .12, .16, .34, .89, 1.7, 2.16, 4]) {
      const x = r * Math.cos(angle), y = r * Math.sin(angle)
      const ax = Math.abs(x), ay = Math.abs(y)
      const slow = Math.max(ax, .5 * ax + .8660254 * ay)
      const along = Math.max(ax, ay, .7071068 * (ax + ay))
      const useSlow = .065 * (slow - .0325) > .16 * (along - .08)
      const level = along < .33 ? 0 : along < .875 ? 1 : along < 2.125 ? 2 : 3
      const count = useSlow ? 6 : 8
      const axis = Math.round(degrees * count / 360) % count
      const code = slow < .0325 ? 216 : (useSlow ? 249 : 217 + 8 * level) + axis
      const error = ([u, v]) => Math.hypot(x - u, y - v)
      assert(error(offsets[code - 216]) <= Math.min(...offsets.map(error)) + 1e-6)
      if (r === .065) assert(code >= 249 && code <= 254)
    }
  }
})

test('clear windows use a distinct bed code and strong glints or foam stay reactive', async () => {
  const sea = await readFile(new URL('../src/water.js', import.meta.url), 'utf8')
  assert.match(waterMotionGLSL, /if\(bed\)return 226\.\/255\./)
  assert.match(waterMotionGLSL, /1\.\+q.x\+15\.\*q.y/)
  assert.match(sea, /trackWater=specular<\.09\*total && reflectedLight<\.52\*total/)
  assert.match(sea, /trackBed=optical<\.65 && bedLightShare>\.68\*total/)
  assert.match(sea, /trackWater && foam<\.025 && bridge<\.02 && cover<\.02 && sheet>\.98/)
  // Offshore, certified open columns and the full shore path.
  assert.equal(sea.match(/waterByte\(trackBed,/g).length, 3)
})
