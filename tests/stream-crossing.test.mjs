import test from 'node:test'
import assert from 'node:assert/strict'
import { indexObstacles } from '../src/collisions.js'
import { creekAt } from '../src/jungle-creek.js'
import { deadfall } from '../src/upper-deadfall.js'
import { Walker } from '../src/physics.js'
import { stationAt } from '../src/upper-course.js'
import { obstacles } from '../src/upper-obstacles.js'
import { upperStones } from '../src/upper-stones.js'

test('a wader keeps moving through the surveyed stones in both directions', () => {
  const colliders = []
  upperStones({ meshes: {}, colliders, material() {}, batch() {}, flush() {} })
  deadfall({ colliders, material() {}, add: () => ({ userData: {} }) })
  indexObstacles(colliders)
  assert(obstacles.length > 100 && colliders.length >= obstacles.length)
  for (const b of obstacles) {
    const station = stationAt(b.s)
    for (const sign of [1, -1]) {
      const dx = sign * station.tx, dz = sign * station.tz
      const x = b.x - 1.05 * dx, z = b.z - 1.05 * dz
      const p = new Walker(colliders, () => {}, () => {}, (x, z) => creekAt(x, z).level)
      p.relocate([x, z, Math.atan2(-dx, -dz), 0])
      let distance = 0
      for (let i = 1; i <= 90 && distance < 1.7; i++) {
        p.move({ forward: 1, side: 0 }, 1 / 30, i / 30)
        distance = (p.x - x) * dx + (p.z - z) * dz
      }
      assert(distance > 1.6 && !p.jumps, 'stalled at station ' + b.s + ' direction ' + sign)
    }
  }
})
