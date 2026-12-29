import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { land, forestSurvey } from '../src/coast.js'
import { creekAt } from '../src/jungle-creek.js'
import { route, nearestTrail, trailStart } from '../src/mountain.js'
import { stones, walkingSurface } from '../src/trail-stones.js'
import { floorSample, floorCell } from '../src/trail-floor.js'
import { sceneryVisibility } from '../src/visibility.js'

test('the eastern route rises from the cove to the original summit with supported steps', () => {
  assert.equal(route.length, 1059)
  assert.deepEqual(route.at(-1), [734, 119, 152.4])
  assert.deepEqual(trailStart(-1).slice(0, 2), [734, 119])
  assert(land(48, 43) > 6)
  assert.equal(stones.length, 145)
  for (const [x, z, h] of route) {
    const sample = nearestTrail(x, z)
    assert(sample.distance < 1e-5)
    assert(Math.abs(sample.height - h) < 1e-5)
    if (z > 33) {
      assert(Math.abs(forestSurvey(x, z) - h) < 1e-5)
      // The original survey remains exact on either side of the ford.
      if (x < 10 || x > 25 || z < 38 || z > 40) assert(Math.abs(land(x, z) - h) < 1e-5)
    }
    assert(walkingSurface(x, z) >= land(x, z))
  }
  for (const { x, z, top } of stones) assert(walkingSurface(x, z) >= top)
})
test('the creek crosses the summit trail at one wadeable ford with graded approaches', () => {
  let previous, depth = 0, wet = false, crossings = 0
  for (const [i, [a, b]] of route.entries()) {
    if (a < 7 || a > 25 || b < 37 || b > 41) continue
    const [endX, endZ] = route[i + 1]
    for (let step = 0; step < 30; step++) {
      const x = a + (endX - a) * step / 30, z = b + (endZ - b) * step / 30
      const y = land(x, z)
      if (previous !== undefined) assert(Math.abs(y - previous) < .026)
      previous = y
      const cell = creekAt(x, z)
      const water = cell?.bank < 0 ? cell.level - y : 0
      if (water > .02 && !wet) crossings++
      wet = water > .02
      depth = Math.max(depth, water)
    }
  }
  assert.equal(crossings, 1)
  assert(depth > .1 && depth < .22)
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
