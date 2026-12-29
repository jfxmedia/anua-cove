import assert from 'node:assert/strict'
import test from 'node:test'
import { fallsObstacles, firstContact, sweepBodies, sweptBounds } from '../src/cascade-contact.js'

test('the swept broad phase includes a retracting limb and both ends of a moving rock', () => {
  const arm = (x, y) => fallsObstacles({}, [{
    from: { name: 'forearm' }, radius: .04,
    a: { x: 14, y: 1.15, z: 22 }, b: { x, y, z: 22 },
  }])
  const rock = { id: 'rock', x: 13.7, y: 1, z: 22, rx: .05, ry: .06, rz: .04 }
  const before = [...arm(14.5, 1.55), rock]
  const after = [...arm(14.02, 1.17), { ...rock, x: 13.9, y: .9 }]
  const bodies = sweepBodies(before, after)
  const bounds = sweptBounds(bodies)
  assert(bounds.left <= 13.65 && bounds.right >= 14.54)
  assert(bounds.bottom <= .84 && bounds.top >= 1.59)
  for (const [x, y, id] of [[14.5, 1.55, 'traveler:forearm'], [13.66, 1, 'rock'], [13.9, .9, 'rock']]) {
    const p = { x, y, z: 22 }
    const hit = firstContact(p, p, bodies, .005, bounds)
    assert.equal(hit?.obstacle.id, id)
    assert.deepEqual(hit, firstContact(p, p, bodies, .005))
  }
})

test('a crossing parcel can hit the first obstacle even with both endpoints outside the swept bounds', () => {
  const bodies = sweepBodies([], [14, 14.2].map(x => ({ id: x, x, y: 1, z: 22, rx: .04, ry: .04, rz: .04 })))
  const from = { x: 14.4, y: 1, z: 22 }, to = { x: 13.8, y: 1, z: 22 }
  const hit = firstContact(from, to, bodies, .01, sweptBounds(bodies))
  assert.equal(hit?.obstacle.id, 14.2)
  assert(Math.abs(hit.u - .25) < 1e-12)
})
