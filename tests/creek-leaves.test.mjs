import assert from 'node:assert/strict'
import test from 'node:test'
import { Scene } from 'three'
import { land } from '../src/coast.js'
import { creekLeaves, creekLeafCount } from '../src/creek-leaves.js'
import { creekRows, creekWater } from '../src/creek-water.js'
import { falls, fallsView, pool } from '../src/jungle-creek.js'
import { Spring } from '../src/spring.js'
import { streamLife } from '../src/stream-life.js'

const image = { width: 516, height: creekRows, data: new Uint8Array(516 * creekRows * 4) }
const creek = creekWater({ image, userData: { updateRects: new Map() } })
const spring = new Spring()
// Use the two measured faces at the waterline. A miss on either ray
// must remove that trap without changing the other side.
const stone = { creek: true, shape: {
  face(x, z, dx, dz, y) {
    assert.deepEqual([x, dx, dz, y], [pool.x, 1, 0, falls.y])
    return (z < pool.z ? 13.04 : 12.90) - x
  },
} }
const player = { x: fallsView[0], z: fallsView[1], colliders: [stone] }

test('low runoff turns litter behind emergent rocks; the delayed storm pulse flushes it through both charts', () => {
  const litter = creekLeaves(creek, spring)
  const blades = litter.step(260, 0, player)
  const held = blades.filter(a => a.lee)
  assert.equal(held.length, 4)
  const initial = held.map(a => a.spin)
  const arrivals = new Set()
  let released = 0
  // The wider gravel apron slows the last leaf near the outlet.
  // It crosses into the lower chart 126.05 s after this start.
  for (let tick = 1; tick <= 127 * 20; tick++) {
    const t = 260 + tick / 20
    const previous = held.map(a => ({ x: a.x, z: a.z, y: a.y }))
    litter.step(t, .05, player)
    for (const [i, a] of held.entries()) {
      if (arrivals.has(i)) continue
      assert(a.fade > 0 && a.y - land(a.x, a.z) > .025)
      assert(Math.hypot(previous[i].x - a.x, previous[i].z - a.z, previous[i].y - a.y) < .05)
      if (t === 300) {
        assert(a.lee && Math.hypot(a.x - a.lee.x, a.z - a.lee.z) < .35)
        assert((initial[i] - a.spin) * a.lee.side > Math.PI)
      }
      if (t === 330 && !a.lee) released++
      if (a.z < 13) {
        assert.equal(a.y, spring.level(a.x, a.z, t))
        arrivals.add(i)
      }
    }
  }
  assert(released > 0 && released < held.length)
  assert.equal(arrivals.size, held.length)
  litter.reset()
  assert(!litter.step(260, 0, { ...player, colliders: [] }).some(a => a.lee))
})

test('close litter shares the moving leaf draw with particles disabled, resets, and sleeps on the beach', () => {
  const scene = new Scene()
  const life = streamLife(scene, {}, spring, creek)
  const beach = { x: -5.83, z: 2.27 }
  life.step(0, false, beach)
  const lower = life.leaves.count
  assert(lower > 0)
  life.step(.05, false, player)
  const matrices = life.leaves.instanceMatrix
  assert.equal(scene.children.length, 2)
  assert.equal(life.leaves.userData.moving, true)
  assert.equal(life.leaves.count, lower + creekLeafCount)
  assert.equal(life.points.geometry.drawRange.count, 0)
  const initial = matrices.array.slice()
  assert.deepEqual(matrices.updateRanges, [{ start: 0, count: 16 * life.leaves.count }])
  life.step(.1, false, beach)
  assert.equal(life.leaves.count, lower)
  life.step(0, false, beach)
  life.step(.05, false, player)
  assert.deepEqual(matrices.array, initial)
})

test('a local entry changes the nearby leaf and leaves the opposite pocket alone', () => {
  const control = creekLeaves(creek, spring)
  const disturbed = creekLeaves(creek, spring)
  control.step(260, 0, player)
  const [a] = disturbed.step(260, 0, player)
  const [first, other] = control.step(260.05, .05, player)
  creek.splash(a.x, a.z, 1, { speed: 1, closure: .4, tx: -1, tz: 0 })
  const [, remote] = disturbed.step(260.05, .05, player)
  assert(a.x < first.x - .005)
  assert.deepEqual(remote, other)
  creek.reset()
})
