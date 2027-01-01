import { test } from 'node:test'
import assert from 'node:assert/strict'
import { land, forestSurvey } from '../src/coast.js'
import { course, stationAt } from '../src/upper-course.js'
import { obstacles } from '../src/upper-obstacles.js'
import { creekAt } from '../src/jungle-creek.js'

test('the lower valley has a continuous coastal divide and a submerged toe', () => {
  let closed = 0
  for (let x = 38; x <= 64; x += .5) {
    assert.ok(land(x, -34) < -.5)
    for (let z = 0; z < 32; z += .5) {
      if (forestSurvey(x, z) < 0) closed++
      assert.ok(land(x, z) > .37, `tidal channel under valley at ${x}, ${z}`)
    }
  }
  assert.ok(closed * .25 > 350)
  // Keep the mouth of the original cove and its tidal survey.
  for (let x = -24; x < 24; x += .5)
    for (let z = -12; z < 6; z += .5) assert.equal(land(x, z), forestSurvey(x, z))
})

test('two rising shoulders contain every bend above the falls approach', () => {
  for (const p of course) {
    if (p.s < 11) continue
    for (const side of [-1, 1]) {
      for (const offset of [.5, 1, 2, 3, 4, 5, 6]) {
        const d = side * (p.width + offset)
        const rise = land(p.x - p.tz * d, p.z + p.tx * d) - p.level
        assert.ok(rise > .03 && (offset !== 3 || rise > .41), `hanging bank at ${p.s}, ${d}`)
      }
    }
  }
})

test('rock trains break up the descent and leave open water between them', () => {
  for (const s of [47, 90.6, 119.3, 214]) {
    const p = stationAt(s), c = creekAt(p.x, p.z)
    assert.ok(p.width * 2 > 2.8 && c.depth > .35)
    assert.ok(Math.hypot(c.vx, c.vz) < .23 && c.foam === 0 && c.air === 0)
    assert.ok(!obstacles.some(b => Math.abs(b.s - s) < 1.15))
  }
  for (const s of [53, 106, 147, 188, 237]) {
    const stones = obstacles.filter(b => Math.abs(b.s - s) < 2)
    assert.ok(stones.length >= 3)
    assert.ok(stones.some(b => {
      const p = stationAt(b.s + b.r)
      return creekAt(p.x - b.side * p.tz, p.z + b.side * p.tx).air > .2
    }), `no white water near ${s}`)
  }
})
