import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import { leafMotionGLSL, leafDriftWGSL, waterMotionGLSL, foamDriftWGSL } from '../src/surface-motion.js'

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

test('clear windows use a distinct bed code and strong glints stay reactive', async () => {
  const sea = await readFile(new URL('../src/water.js', import.meta.url), 'utf8')
  assert.match(waterMotionGLSL, /if\(bed\)return 226\.\/255\./)
  assert.match(waterMotionGLSL, /1\.\+q.x\+15\.\*q.y/)
  assert.match(sea, /trackWater=specular<\.09\*total && reflectedLight<\.52\*total/)
  assert.match(sea, /trackBed=optical<\.65 && bedLightShare>\.68\*total/)
  assert.match(sea, /fineStrength>\.36 && sun.y>\.1 && vis\*direct.g>\.06 && causticQuality>\.5 && bedLightShare>\.32\*total\)\s+trackWater=false;/)
  assert(sea.indexOf('if(fineStrength>.36') < sea.indexOf('waterByte(trackBed,'))
  assert.match(sea, /trackWater && foam<\.025 && bridge<\.02 && cover<\.02 && sheet>\.98/)
  assert.match(sea, /bool trackWater=!rainHit && trackFrame/)
  assert(sea.indexOf('rainHit=dot(rings,rings)') < sea.indexOf('bool trackWater='))
  // Offshore, certified open columns and the full shore path.
  assert.equal(sea.match(/waterByte\(trackBed,/g).length, 3)
})

test('water motion rounds to the nearest decoded displacement on both axes', () => {
  // The codebook stores q²*.1, so adjacent codes are separated by unequal
  // distances. Check the actual encoder expression rather than rounding the
  // square root, which assigns some slow water to the wrong displacement.
  assert.match(waterMotionGLSL, /sqrt\(max\(vec2\(0\.\),abs\(v\)\*10\.-\.25\)\)\+\.5/)
  assert.match(waterMotionGLSL, /if\(max\(abs\(v.x\),abs\(v.y\)\)>4\.9\)return 1\.;/)
  const offset = q => q * Math.abs(q) * .1
  const levels = Array.from({ length: 15 }, (_, k) => offset(k - 7))
  const q = v => Math.sign(v) * Math.floor(Math.sqrt(Math.max(0, Math.abs(v) * 10 - .25)) + .5)
  // All 225 codes must continue to round trip.
  for (let x = -7; x <= 7; x++) for (let y = -7; y <= 7; y++) {
    const code = 1 + (q(offset(x)) + 7) + 15 * (q(offset(y)) + 7)
    assert.equal(code, 1 + (x + 7) + 15 * (y + 7))
  }
  let oldError = 0, newError = 0, slowOld = 0, slowNew = 0
  const oldQ = v => Math.sign(v) * Math.floor(Math.sqrt(Math.abs(v) * 10) + .5)
  const check = v => {
    const a = Math.abs(v - offset(oldQ(v))), b = Math.abs(v - offset(q(v)))
    assert(b <= Math.min(...levels.map(k => Math.abs(v - k))) + 1e-12)
    assert(b <= a + 1e-12)
    return [a, b]
  }
  for (let i = -49000; i <= 49000; i++) {
    const [a, b] = check(i / 10000)
    oldError += a
    newError += b
    if (Math.abs(i) <= 1000) { slowOld += a; slowNew += b }
  }
  for (let k = 0; k < 7; k++) for (const sign of [-1,1]) {
    const mid = (k * k + k + .5) * .1
    for (const delta of [-1e-6,0,1e-6]) check(sign * (mid + delta))
  }
  assert(newError < oldError)
  assert(slowNew < slowOld * .81)
})

test('only exposed solved foam can transport its colour between frames', async () => {
  const sea = await readFile(new URL('../src/water.js', import.meta.url), 'utf8')
  assert.equal(sea.match(/foamByte\(/g).length, 1)
  const gate = sea.slice(sea.indexOf('bool trackFilm='), sea.indexOf('gl_FragColor.a=foamByte'))
  assert.match(gate, /trackWater && beachFlow>\.98 && channel==0\./)
  assert.match(gate, /history.g>\.025 && exposure>\.98 && impact<\.04 && layers<\.02/)
  assert.match(gate, /trackFilm && sheet>\.98 && cap<\.02 && bow<\.02/)
  assert.match(gate, /rimAlpha<\.02 && pocketAlpha<\.02/)
  assert.match(gate, /trackWater && thickness>\.035 && column>\.025 && aerated<\.055/)
  assert.match(gate, /wallAlpha>\.55 && webWeight>\.85 && toe.z\+toe.w<\.02/)
  assert.match(waterMotionGLSL, /flow=velocity\*\(1\.\+slip\)/)
})

test('signed film offsets fit between bed and spray with at most a quarter pixel of drift error', () => {
  assert.match(waterMotionGLSL, /239\.\+q.x\+5\.\*q.y/)
  assert.match(waterMotionGLSL, /dot\(error,error\)>\.0625/)
  assert.match(foamDriftWGSL, /code-227u/)
  assert.match(foamDriftWGSL, /f32\(k%5u\),f32\(k\/5u\)/)
  assert.match(foamDriftWGSL, /q\*abs\(q\)\*\.25/)
  const level = v => Math.sign(v) * (Number(Math.abs(v) >= .125) + Number(Math.abs(v) >= .625))
  const offset = q => q * Math.abs(q) * .25
  const codes = new Set()
  for (let x = -2; x <= 2; x += 1 / 16) {
    for (let y = -2; y <= 2; y += 1 / 16) {
      const u = level(x), v = level(y)
      if (Math.hypot(x - offset(u), y - offset(v)) > .25) continue
      const code = 239 + u + 5 * v
      assert(code > 226 && code < 252)
      codes.add(code)
      const k = code - 227
      assert(Math.hypot(x - offset(k % 5 - 2), y - offset(Math.floor(k / 5) - 2)) <= .25)
    }
  }
  assert.equal(codes.size, 25)
})
