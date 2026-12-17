import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera, Vector3, Vector4 } from 'three'
import { travelerBounds } from '../src/refraction.js'

test('the silhouette follows the posed arm and clears on a first-person switch', () => {
  const camera = new PerspectiveCamera()
  camera.position.set(0, 1, 3)
  camera.updateMatrixWorld()
  const lo = new Vector4(),
    hi = new Vector4()
  const arm = { a: new Vector3(0, 1, 0), b: new Vector3(0.6, 0.8, 0), radius: 0.08 }
  travelerBounds(camera, [arm], 0, lo, hi)
  assert(lo.x < 0 && hi.x > 0.2 && hi.x < 0.26)
  assert(hi.w > 0.18 && lo.y < -0.06)
  arm.b.x = -0.6
  travelerBounds(camera, [arm], 0, lo, hi)
  assert(lo.x < -0.2 && hi.x < 0.05)
  travelerBounds(camera, null, 0, lo, hi)
  assert(lo.x > hi.x)
})

test('submerged feet and fully submerged swimmers leave the lookup free', () => {
  const camera = new PerspectiveCamera()
  camera.position.set(0, 1, 3)
  camera.updateMatrixWorld()
  const lo = new Vector4(),
    hi = new Vector4()
  const leg = { a: new Vector3(0, 0.2, 0), b: new Vector3(0, -0.88, 0), radius: 0.08 }
  travelerBounds(camera, [leg], 0, lo, hi)
  assert(lo.y > -0.45 && hi.y < -0.2)
  travelerBounds(camera, [leg], 0.5, lo, hi)
  assert(lo.x > hi.x)
})
