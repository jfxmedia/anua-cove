import assert from 'node:assert/strict'
import test from 'node:test'
import { land, originalForestSurvey } from '../src/coast.js'
import { creekBed } from '../src/jungle-creek.js'
import { cliffX, cliffWidth, summit } from '../src/headland.js'
import { nearestTrail, originalNearestTrail } from '../src/mountain.js'
import { waterTile } from '../src/water.js'

test('inland-up atlas puts the cliff on the marked bends and open sea on the +X side', () => {
  for (const [x, z] of [
    [540,-150], [546,-105], [602,-70], [650,-10], [625,50], [593,90],
    [578,125], [599,185], [576,215], [518,250],
  ]) {
    const edge = cliffX(z)
    assert(edge < x && edge >= x - 6, `lip at ${edge},${z}`)
    assert(land(x - 6, z) > 0 && land(x + 10, z) < 0)
  }
  // Include both termini of the cut, offshore ridges and the former summit.
  for (let z = -240; z <= 408; z += 2) {
    const toe = cliffX(z) + cliffWidth(z)
    assert(land(toe + .01, z) < 0)
    for (let x = Math.ceil(toe); x < 1100; x += 2) {
      assert(land(x, z) < 0)
      assert(waterTile(x, z))
    }
  }
  assert.equal(land(734,119), -12)
})

test('exposed wall varies from low shore to high bluffs with a bench between drops', () => {
  const heights = new Set()
  for (let z = -140; z <= 240; z += 5) {
    const x = cliffX(z), width = cliffWidth(z)
    const lip = land(x, z)
    heights.add(Math.floor(lip / 10))
    let steepest = 0, shelf = Infinity
    for (let i = 1; i <= 20; i++) {
      const a = x + width * (i - 1) / 20
      const fall = (land(a, z) - land(a + width / 20, z)) / lip
      steepest = Math.max(steepest, fall)
      if (i > 4 && i < 16) shelf = Math.min(shelf, fall)
    }
    assert(steepest > .075 && shelf < .03, `profile at ${z}`)
  }
  assert(heights.size >= 8)
})

test('the star is the island high point and the cove and surviving lowlands retain their survey', () => {
  assert.deepEqual(summit, { x: 458, z: 160, y: 118 })
  assert.equal(land(458, 160), summit.y)
  for (let z = -220; z <= 396; z += 2) {
    for (let x = -48; x <= cliffX(z); x += 2) {
      const y = land(x, z)
      if (x !== summit.x || z !== summit.z) assert(y < summit.y)
      if (x > 385 && x < 535 && z > 90 && z < 235) continue
      if (x > 385 && (nearestTrail(x, z)?.distance < 2.1 || originalNearestTrail(x, z)?.distance < 2.1)) continue
      assert.equal(y, creekBed(x, z, originalForestSurvey(x, z)), `land at ${x},${z}`)
    }
  }
})
