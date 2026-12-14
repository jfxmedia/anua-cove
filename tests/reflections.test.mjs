import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mirrorHeight } from '../src/reflection.js'
import { head, section } from '../src/spring-layout.js'

test('the mirror tracks the resting surface from the sea to the raised spring', () => {
  assert.equal(mirrorHeight(-2.6, -1), 0)
  assert.equal(mirrorHeight(6.85, -4), 0)
  assert.equal(mirrorHeight(-4, 14.48), 0)
  assert.equal(mirrorHeight(6.83, 14.72), 0.234)
  for (let z = 0; z < 17; z += 0.3) {
    assert.equal(mirrorHeight(section(z), z), head(z))
  }
})

test('moving across the curved banks never jumps the reflected camera to sea level', () => {
  for (const z of [1, 4, 7.5, 10.75, 14.7, 16.25]) {
    let last = 0
    for (let x = 0; x <= 18; x += 0.01) {
      const h = mirrorHeight(x, z)
      assert(h >= 0 && h <= head(z))
      assert(Math.abs(h - last) < 0.003)
      last = h
    }
    assert.equal(last, 0)
  }
})
