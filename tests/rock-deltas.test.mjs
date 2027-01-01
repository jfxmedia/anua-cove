import test from 'node:test'
import assert from 'node:assert/strict'
import { deltaStats } from '../tools/rock-deltas.mjs'

test('count color changes per pixel, separating single steps and alpha', () => {
  const a = Uint8Array.of(2,1,0,255, 30,40,50,255, 1,2,3,0)
  const b = Uint8Array.of(1,2,0,255, 33,40,46,255, 1,2,3,255)
  const result = { pixels:3, changed:2, aboveOne:1, max:4, sum:9, alpha:1 }
  assert.deepEqual(deltaStats(a,b), result)
  assert.deepEqual(deltaStats(b,a), result)
  assert.deepEqual(deltaStats(a,a), { pixels:3, changed:0, aboveOne:0, max:0, sum:0, alpha:0 })
  assert.throws(() => deltaStats(a,b.slice(1)))
  assert.throws(() => deltaStats(a.slice(1),b.slice(1)))
})
