import assert from 'node:assert/strict'
import test from 'node:test'
import { land } from '../src/coast.js'
import { indexObstacles } from '../src/collisions.js'
import { fallsGeology } from '../src/falls-geology.js'
import { ledgeBack, ledgeFront } from '../src/falls-rock.js'
import { falls, fallsView } from '../src/jungle-creek.js'
import { Walker } from '../src/physics.js'

const colliders = []
fallsGeology({ colliders, add: () => ({}), material: () => ({}) })
indexObstacles(colliders)
const [x, z, yaw, pitch] = fallsView

function start() {
  const p = new Walker(colliders, () => {}, () => {}, () => falls.y)
  return Object.assign(p, { x, z, yaw, heading: yaw, pitch, y: land(x, z) + 1.62 })
}

function settle(p, hz) {
  const moving = p.pebble
  for (let i = 1; i <= 2 * hz && p.pebble; i++)
    p.move({ forward: 0, side: 0 }, 1 / hz, i / hz)
  assert.equal(p.pebble, null)
  const rock = p.lodgedStone
  if (rock) {
    assert.equal(rock.id, moving)
    assert.equal(rock.radius, moving.radius)
    // A tilted block supports an off-centre patch of the rock. Survey
    // the underside independently, including the space above a fissure.
    const shape = colliders[0].shape
    let height = -Infinity
    for (let i = -14; i <= 14; i++) for (let j = -14; j <= 14; j++) {
      const u = .01 * i, v = .01 * j
      const h2 = rock.radius ** 2 - u ** 2 - v ** 2
      if (h2 < 0) continue
      height = Math.max(height, shape.height(rock.x + u, rock.z + v) + Math.sqrt(h2))
    }
    assert(Math.abs(rock.y - height) < .002, JSON.stringify([rock.x, rock.z, rock.y, height]))
  }
  return rock
}

test('the direct falls throw intersects the lower flow and aiming higher reaches the upper shelf', () => {
  for (const stage of [1, 0]) {
    const landings = [30, 60, 144].map(hz => {
      const p = start()
      if (stage === 0) p.pitch = .07
      p.drop()
      const rock = settle(p, hz)
      assert(rock)
      assert(rock.x > ledgeFront(stage, rock.z))
      assert(rock.x < (stage ? ledgeFront(0, rock.z) : ledgeBack(rock.z)))
      assert(Math.abs(rock.z - falls.z) < rock.radius)
      assert(Math.abs(rock.x - (stage ? 14.37 : 15.05)) < rock.radius)
      assert.equal(p.splashes, 0)
      return rock
    })
    const [a] = landings
    for (const b of landings.slice(1))
      assert(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < .0002)
  }
})

test('a second throw can move the obstruction sideways, then reset clears it', () => {
  const p = start()
  p.drop()
  const first = settle(p, 60)
  assert(first)
  p.move({ forward: -1, side: 0 }, .3, 2)
  assert.equal(p.lodgedStone, first)
  p.yaw -= .064
  p.drop()
  assert.equal(p.lodgedStone, null)
  const second = settle(p, 60)
  assert(second && second.z > first.z + .16)
  p.reset()
  assert.equal(p.lodgedStone, null)
})

test('a glancing throw rebounds from the chute onto the upper step', () => {
  let first
  for (const hz of [30, 60, 144]) {
    const p = start()
    p.pitch = .1
    p.drop()
    const b = p.pebble
    assert(b.vx > 0)
    const rock = settle(p, hz)
    assert(rock && b.vx < 0)
    assert(rock.x > ledgeFront(0, rock.z) && rock.x < ledgeBack(rock.z))
    first ??= rock
    assert(Math.hypot(rock.x - first.x, rock.y - first.y, rock.z - first.z) < .0002)
  }
})

test('low shots splash in the pool and ordinary throws retain their short range', () => {
  const p = start()
  p.pitch = -.22
  p.drop()
  assert(p.pebble.radius > 0)
  assert.equal(settle(p, 60), null)
  assert.equal(p.splashes, 1)
  p.yaw += Math.PI
  p.drop()
  assert.equal(p.pebble.radius, undefined)
  assert(Math.abs(Math.hypot(p.pebble.vx, p.pebble.vz) - 3.58 * Math.cos(p.pitch)) < 1e-6)
})
