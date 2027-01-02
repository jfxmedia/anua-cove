import assert from 'node:assert/strict'
import test from 'node:test'
import { land, originalForestSurvey } from '../src/coast.js'
import { valleyFloor } from '../src/creek-valley.js'
import { originalNearestTrail } from '../src/mountain.js'
import { creekBed } from '../src/jungle-creek.js'
import { cliffStart, cliffX, cliffWidth, exposure, pocketStart, summit } from '../src/headland.js'
import { Walker } from '../src/physics.js'
import { waterTile } from '../src/water.js'

test('inland-up atlas puts the cliff on the marked bends and open sea on the +X side', () => {
  for (const [x, z] of [
    [540,-150], [546,-105], [602,-70], [650,-10], [625,50], [593,90],
    [578,125], [599,185], [576,215], [518,250],
  ]) {
    const edge = cliffX(z), width = cliffWidth(z)
    // Bays may retreat inside the trace. The projecting points stay on it.
    assert(edge < x && edge >= x - 32, `rim at ${edge},${z}`)
    if (exposure(z) === 1) assert(Math.abs(edge + .76 * width - x) < 3)
    assert(land(edge, z) > 0 && land(x + 10, z) < 0)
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

test('low limestone points step down from the terrace and alternate with four shelving bays', () => {
  let bays = 0, sand = false, tallest = 0
  for (let z = -150; z <= 240; z += .25) {
    const x = cliffX(z), width = cliffWidth(z), rock = exposure(z)
    const lip = land(x, z)
    assert(lip > .8 && lip <= 4.572)
    tallest = Math.max(tallest, lip)
    for (let d = 0; d <= 4; d += .5) assert(land(x - d, z) <= 4.572)
    if (!rock && !sand) bays++
    sand = !rock
    let last = lip, steepest = 0, shelf = Infinity
    for (let i = 1; i <= 32; i++) {
      const y = land(x + width * i / 32, z)
      const slope = (last - y) * 32 / width
      assert(slope >= -1e-6)
      steepest = Math.max(steepest, slope)
      if (i > 9 && i < 21) shelf = Math.min(shelf, slope)
      last = y
    }
    assert(last < -.5)
    if (rock === 1) assert(steepest > .45 && shelf < .2, `ledge at ${z}`)
    if (sand) {
      assert(land(x + 8, z) > 0 && steepest < .21)
      assert(land(x - 4, z) < 2)
    }
  }
  assert.equal(bays, 4)
  assert(tallest > 4)
  assert(land(...pocketStart) > .2 && land(...pocketStart) < .6)
})

test('the old high escarpment descends inland of the beaches and shelves', () => {
  for (const z of [19, 75, 105, 122, 165, 190]) {
    const x = cliffX(z)
    assert(land(x - 10, z) < 5)
    assert(land(x - 35, z) > 10 && land(x - 35, z) < 48)
    assert(land(x - 70, z) > 28)
    // Below the surveyed mountain crags, check the full 35 m transition
    // from the terrace to the foothills, plus ten metres on the slope.
    for (let d = 1; d <= 45; d++)
      assert(Math.abs(land(x - d, z) - land(x - d + 1, z)) < 2.5, `inland grade at ${d},${z}`)
  }
})

test('the star is the island high point and the cove and surviving lowlands retain their survey', () => {
  assert.deepEqual(summit, { x: 458, z: 160, y: 118 })
  assert.equal(land(458, 160), summit.y)
  for (let z = -220; z <= 396; z += 2) {
    for (let x = -48; x <= cliffX(z); x += 2) {
      const y = land(x, z)
      if (x !== summit.x || z !== summit.z) assert(y < summit.y)
      if (x > 385) continue
      // Compare summit surveys under the same creek and coastal earthworks.
      const floor = valleyFloor(x, z, originalForestSurvey(x, z), originalNearestTrail)
      assert.equal(y, creekBed(x, z, floor), `land at ${x},${z}`)
    }
  }
})

test('swimmers can tread water and swim away from the low bluffs before reaching the return flow', () => {
  for (const [x, z] of [cliffStart, [cliffX(-90) + 30, -90], [cliffX(215) + 30, 215]]) {
    const p = new Walker([], () => {}, undefined, () => 0)
    const yaw = -Math.PI / 2
    Object.assign(p, { x, z, yaw, heading: yaw, y: .22 })
    p.move({ forward: 0, side: 0 }, .8, 2.22)
    assert(p.swimming && Math.hypot(p.x - x, p.z - z) < .1)
    p.move({ forward: 1, side: 0 }, 3, 5.22)
    assert(p.x > x + 2)
    p.x = cliffX(z) + 150
    p.move({ forward: 0, side: 0 }, 2, 7.22)
    assert(p.x < cliffX(z) + 149)
  }
})
