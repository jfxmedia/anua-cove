import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { refractionGLSL } from '../src/refraction.js'

test('above-water transmission uses one scene pixel for depth and colour in both cameras', () => {
  const source = readFileSync(new URL('../src/water.js', import.meta.url), 'utf8')
  const start = source.indexOf('void main()', source.indexOf('const waveFrag'))
  const surface = source.slice(start, source.indexOf('`', start))
  assert.match(surface, /ivec2 pixelCoord=ivec2\(gl_FragCoord.xy\);/)
  assert.match(surface, /baseDepth=bedDepth\(pixelCoord\);/)
  // The haze blend may skip a hidden bed. Require the sole remaining
  // colour lookup to use the exact coordinates and depth sampled above.
  const calls = [...surface.matchAll(/\bbedLight\(([^)]*)\)/g)]
  assert.deepEqual(calls.map((call) => call[1]), ['pixelCoord,baseDepth,direct'])
  assert.doesNotMatch(surface.replace(/\/\/.*/g, ''), /\b(?:under|depth|travelerLow|travelerHigh)\b/)
  assert.match(refractionGLSL, /texelFetch\(depth,pixel,0\)/)
  assert.match(refractionGLSL, /texelFetch\(under,pixel,0\)/)
})
