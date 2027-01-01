import assert from 'node:assert/strict'
import test from 'node:test'
import { brinkLift } from '../src/brink.js'
import { land } from '../src/coast.js'
import { fallsGeology } from '../src/falls-geology.js'
import { falls } from '../src/jungle-creek.js'

const colliders = []
fallsGeology({ colliders, add: () => ({}), material: () => ({}) })
const { shape } = colliders[0]
const top = falls.y + falls.drop
const height = (side, run = 0) => shape.height(falls.x + run, falls.z + side)

test('the sill contains high water and uncovers two distinct channels as the creek falls', () => {
  assert.equal(colliders.length, 1)
  const dry = top + brinkLift(0, .16)
  for (let i = -62; i <= 62; i++) {
    const side = i / 100, y = height(side)
    if (Math.abs(side) >= .41) assert(y > top)
    if (Math.abs(side) <= .36) {
      for (const run of [-.03, 0, .03, .06]) assert(height(side, run) < top - .012)
    }
    if ((side >= -.16 && side <= .03) || (side >= .265 && side <= .32)) assert(y < dry - .01)
    if ((side >= -.36 && side <= -.21) || (side >= .09 && side <= .21)) assert(y > dry + .005)
  }
})

test('the worn nose rolls under the jet and returns below the gravel upstream', () => {
  for (const side of [-.28, -.1, 0, .14, .29, .46]) {
    const first = height(side) - height(side, -.04)
    const next = height(side, -.04) - height(side, -.08)
    assert(first > 0 && next > first, 'the face steepens under the crest')
    const apron = .225
    assert(height(side, apron) < land(falls.x + apron, falls.z + side))
  }
})
