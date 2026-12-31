import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { land } from '../src/coast.js'
import { cliffX, summit } from '../src/headland.js'
import {
  mountainHeight,
  nearestTrail,
  originalNearestTrail,
  originalRoute,
  route,
  trailStart,
} from '../src/mountain.js'
import { STEP_HEIGHT } from '../src/rock-floor.js'
import { stones, walkingSurface } from '../src/trail-stones.js'
import { floorSample, floorCell } from '../src/trail-floor.js'
import { sceneryVisibility } from '../src/visibility.js'

test('the ascent turns inland at the fig grove without lifting the new coastal slope', () => {
  assert.deepEqual(route.slice(0, 627), originalRoute.slice(0, 627))
  const [footX, footZ] = originalRoute[680]
  assert.equal(nearestTrail(footX, footZ), null)
  assert.equal(land(footX, footZ), mountainHeight(footX, footZ))
  assert(land(footX, footZ) < 5)
  const [oldX, oldZ, oldHeight] = originalRoute.at(-1)
  assert.equal(originalNearestTrail(oldX, oldZ).height, oldHeight)
  assert.equal(nearestTrail(oldX, oldZ), null)
  assert(land(oldX, oldZ) < 0)
  assert.deepEqual(route.at(-1), [summit.x, summit.z, summit.y])
  assert.deepEqual(trailStart(-1).slice(0, 2), [summit.x, summit.z])
  for (let i = 627; i < route.length; i++) {
    const [x, z, y] = route[i]
    const [lastX, lastZ, lastY] = route[i - 1]
    const run = Math.hypot(x - lastX, z - lastZ)
    assert(x < cliffX(z) - 60)
    assert(Math.abs(y - lastY) < 0.26 * run, `grade at station ${i}`)
    assert(Math.abs(y - mountainHeight(x, z)) < 1, `cut or fill at station ${i}`)
    const midX = (lastX + x) / 2, midZ = (lastZ + z) / 2
    assert(Math.abs((lastY + y) / 2 - mountainHeight(midX, midZ)) < 1, `cut or fill before station ${i}`)
    const mid = walkingSurface(midX, midZ)
    assert(Math.abs(mid - walkingSurface(lastX, lastZ)) < STEP_HEIGHT)
    assert(Math.abs(mid - walkingSurface(x, z)) < STEP_HEIGHT)
  }
})
test('the worn route and limestone steps are supported from the cove to the summit', () => {
  assert(land(48, 43) > 6)
  assert.equal(stones.length, 157)
  for (const [x, z, h] of route) {
    const sample = nearestTrail(x, z)
    assert(sample.distance < 1e-5)
    assert(Math.abs(sample.height - h) < 1e-5)
    if (z > 33) assert(Math.abs(land(x, z) - h) < 1e-5)
    assert(walkingSurface(x, z) >= land(x, z))
  }
  for (const { x, z, top } of stones) assert(walkingSurface(x, z) >= top)
})
test('trail floor follows both triangles and reproduces the same plants on a return walk', () => {
  const points = new T.Float32BufferAttribute([510, 20, 60, 516, 21, 60, 510, 22, 66, 516, 21, 66], 3)
  const patches = [{ points, x: [510, 516], z: [60, 66] }]
  assert.equal(floorSample(patches, 511, 61).y, 20.5)
  assert.equal(floorSample(patches, 515, 65).y, 21 + 1 / 6)
  assert.equal(floorSample(patches, 508, 61), null)
  const a = floorCell(patches, 170, 20)
  assert(a.length > 10)
  floorCell(patches, 171, 21)
  assert.deepEqual(a, floorCell(patches, 170, 20))
})
test('distant instance blocks clear their masks and leave a partially visible last block intact', () => {
  const mesh = new T.InstancedMesh(
    new T.BoxGeometry(),
    new T.ShaderMaterial({ defines: { FOLIAGE: 1, COMPOUND: 1, RANGE_FADE: 1 } }),
    259,
  )
  mesh.userData.foliageRange = 66
  for (let i = 0; i < 259; i++) {
    mesh.setMatrixAt(i, new T.Matrix4().makeTranslation(i < 256 ? 500 : 0, 0, -8))
    mesh.setColorAt(i, new T.Color(1, 1, 1))
  }
  const selection = new Uint32Array(18)
  const camera = new T.PerspectiveCamera(66, 1, 0.1, 900)
  const visibility = sceneryVisibility(mesh, new T.Vector3(0, 1, 0), false, {
    register: () => selection,
  })
  for (const x of [0, 500, 0]) {
    camera.position.x = x
    camera.updateMatrixWorld()
    visibility.cameras(camera, camera, false)
    visibility.prepare(camera, 0)
    assert.equal(mesh.count, x === 0 ? 3 : 256)
    assert.equal(selection[1], x === 0 ? 0 : 0xffffffff)
    assert.equal(selection[17], x === 0 ? 7 : 0)
    assert.equal(mesh.userData.fadeSphere.x, x)
  }
})

test('third-person range fades stay with the runner as the camera retracts', () => {
  const mesh = new T.InstancedMesh(
    new T.BoxGeometry(0.1, 0.1, 0.1),
    new T.ShaderMaterial({ defines: { RANGE_FADE: 1 } }),
    1,
  )
  mesh.userData.foliageRange = 26
  mesh.setMatrixAt(0, new T.Matrix4().makeTranslation(100, 20, -25.9))
  mesh.setColorAt(0, new T.Color())
  const camera = new T.PerspectiveCamera(66, 1, 0.1, 900)
  const visibility = sceneryVisibility(mesh, new T.Vector3(0, 1, 0))
  const player = { x: 100, y: 20, z: 0 }
  for (const distance of [1.8, 0.25, 1.8]) {
    camera.position.set(100, 20, distance)
    camera.updateMatrixWorld()
    visibility.cameras(camera, camera, false, null, player)
    visibility.prepare(camera, 0)
    assert.equal(mesh.count, 1)
    assert.deepEqual(mesh.userData.fadeSphere.toArray(), [100, 20, 0, 26])
  }
  // A free camera still selects scenery around its own position.
  visibility.cameras(camera, camera, false)
  visibility.prepare(camera, 0)
  assert.equal(mesh.count, 0)
  assert.equal(mesh.userData.fadeSphere.z, 1.8)
  camera.rotation.y = Math.PI
  camera.updateMatrixWorld()
  visibility.cameras(camera, camera, false, null, player)
  visibility.prepare(camera, 0)
  assert.equal(mesh.count, 0)
  visibility.dispose()
})
