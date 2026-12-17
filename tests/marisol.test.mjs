import test from 'node:test'
import assert from 'node:assert/strict'
import { Object3D, Vector3 } from 'three'
import sharp from 'sharp'
import { flotation } from '../src/marisol.js'
import { indexObstacles, nearby } from '../src/collisions.js'
import { resolve } from '../src/physics.js'
import { land } from '../src/coast.js'
import { setSwellField, tide } from '../src/surf.js'

const tie = new Vector3(-16.7, 1.76, -4.42)

test('Marisol follows a tilted surface, holds still at pause and resets on seek', () => {
  const body = new Object3D()
  const sea = { level: (x, z, t) => 0.07 * (x + 12) + 0.095 * (z + 8) + 0.1 * t }
  const boat = flotation(body, tie, sea)
  boat.update(0)
  const origin = body.matrix.clone()
  const nx = new Vector3(0, 1, 0).applyQuaternion(body.quaternion)
  assert(nx.dot(new Vector3(-0.07, 1, -0.095).normalize()) > 0.9999)
  boat.update(0.05)
  const copy = body.matrix.clone()
  assert(copy.elements[13] > origin.elements[13])
  boat.update(0.05)
  assert(body.matrix.equals(copy))
  boat.update(0)
  assert(body.matrix.equals(origin))
})

test('a full swell cycle keeps the bow tethered and hull above the bed with moving contact', async () => {
  setSwellField(await sharp('public/assets/swell.png').removeAlpha().raw().toBuffer())
  const body = new Object3D()
  const boat = flotation(body, tie, { level: tide })
  const list = [boat.collider]
  indexObstacles(list)
  let high = -Infinity,
    low = Infinity
  for (let i = 0; i < 57 * 30; i++) {
    boat.update(i / 30)
    const eye = new Vector3(-1.509, 0.486, 0).applyMatrix4(body.matrix)
    assert(eye.distanceTo(tie) <= boat.length + 1e-6)
    const { x, y, z } = body.position
    high = Math.max(y, high)
    low = Math.min(y, low)
    for (const u of [-1, 0, 1]) {
      const keel = new Vector3(u, 0.025, 0).applyMatrix4(body.matrix)
      assert(keel.y > land(keel.x, keel.z))
      assert(nearby(list, keel.x, keel.z).includes(boat.collider))
    }
    const walker = { x, y: y + 0.7, z }
    resolve(walker, list)
    assert(Math.hypot(walker.x - x, walker.z - z) > 0.7)
  }
  assert(high - low > 0.16)
})
