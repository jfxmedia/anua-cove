import assert from 'node:assert/strict'
import test from 'node:test'
import { waveFrag } from '../src/water.js'

test('a clear rising face cannot dim the composed water in any shader path', () => {
  // The wave mask may open the film and suppress submerged froth. At
  // zero coverage the same crest must leave the bed and mirror alone.
  const shading = waveFrag.slice(waveFrag.indexOf('vec3 transmitted=water*'))
  assert.match(shading, /if\(clearColumn\)/)
  assert.match(shading, /SEA_PROFILE_FOAM_TAIL/)
  for (const line of shading.split('\n')) {
    if (line.includes('faceWindow')) assert.match(line, /^\s*foam\s*\*=/)
  }
  assert.match(shading, /water-=transmitted\*shade;/)
})
