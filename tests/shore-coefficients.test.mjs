import assert from 'node:assert/strict'
import { Swash } from '../src/swash.js'
import { coefficients } from '../src/surf.js'
import { swellTest } from './swell-fixture.mjs'

swellTest('survey waves share storage without overwriting a neighbour or a moving inlet', () => {
  const s = new Swash(true, true)
  const buffers = new Set(s.cells.map((c) => c.wave.buffer))
  assert(buffers.size <= Math.ceil(s.cells.length / 8))
  // Check the survey before Wasm takes over, including the reordered outer blocks.
  function verify(c) {
    assert.deepEqual(c.wave || c.coeff, coefficients(c.x, c.z))
  }
  for (const c of s.cells) verify(c)
  s.flow.bake()
  s.installPool(true)
  assert(s.kernel)
  for (const list of [s.pool.mouth, s.sand.mouth, s.spring.open]) {
    for (const c of list) {
      assert.equal((c.wave || c.coeff).buffer, s.foam.buffer)
      verify(c)
    }
  }
  let time = 18
  for (const z of [20, 20.5, 21, 20]) {
    time += 0.05
    s.update(time, 12, { x: 42.54, z })
    assert(s.windowActive && s.roaming.mouth.length)
    for (const c of s.roaming.mouth) {
      assert.notEqual(c.coeff.buffer, s.foam.buffer)
      verify(c)
    }
  }
})
