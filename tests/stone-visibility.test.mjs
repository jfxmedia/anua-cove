import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { sceneryVisibility, viewVolume } from '../src/visibility.js'

function stones(geometry, count) {
  const mesh = new T.InstancedMesh(geometry, new T.ShaderMaterial({ defines: { STONE: 1 } }), count)
  mesh.layers.enable(1)
  mesh.layers.enable(2)
  for (let i = 0; i < count; i++) mesh.setColorAt(i, new T.Color(i / count, 1, 1))
  return mesh
}

test('side planes keep a clearance band and triangles crossing the view with no vertex inside', () => {
  const camera = new T.PerspectiveCamera(90, 1, 0.035, 425)
  const geometry = new T.BufferGeometry()
  // Each point lies on the right plane. Its world box extends into the lens.
  geometry.setAttribute('position', new T.Float32BufferAttribute([1, -0.5, -1, 2, 0.5, -2, 1.5, 0.5, -1.5], 3))
  const edge = stones(geometry, 3)
  for (const [i, x] of [0, 0.006, 0.009].entries()) edge.setMatrixAt(i, new T.Matrix4().makeTranslation(x, 0, 0))
  const data = new T.InterleavedBuffer(new Float32Array([1, -0.5, -1, 0, 2, 0.5, -2, 0, 1.5, 0.5, -1.5, 0]), 4)
  const interleaved = stones(new T.BufferGeometry().setAttribute('position',
    new T.InterleavedBufferAttribute(data, 3, 0)), 1)
  interleaved.setMatrixAt(0, new T.Matrix4().makeTranslation(0.009, 0, 0))
  const across = stones(new T.BufferGeometry().setAttribute('position',
    new T.Float32BufferAttribute([-4, -3, -1, 8, -3, -1, 3, 6, -1], 3)), 1)
  const world = new T.Group().add(edge, across, interleaved)
  const vis = sceneryVisibility(world, new T.Vector3(0, 1, 0))
  vis.prepare(camera, 0)
  assert.equal(edge.count, 2)
  assert.equal(across.count, 1)
  assert.equal(interleaved.count, 1)
  // A non-identity parent transform does not qualify for this refinement.
  world.position.x = -0.1
  world.updateMatrixWorld()
  vis.prepare(camera, 0)
  assert.equal(edge.count, 3)
  vis.dispose()
})

test('rotated stone masks, prefixes and fallback IDs match a world-space vertex oracle through turns', () => {
  const count = 337, geometry = new T.OctahedronGeometry(1)
  const resident = stones(geometry, count), fallback = stones(geometry, count)
  const world = new T.Group().add(resident, fallback)
  const transforms = [], matrix = new T.Matrix4()
  for (let i = 0; i < count; i++) {
    matrix.makeRotationFromEuler(new T.Euler(i * 0.71, i * 0.32, i * 0.54))
    matrix.scale(new T.Vector3(i % 2 ? -2 : 1.7, 0.45 + i % 4, 0.8))
    matrix.setPosition(2 * (i % 19 - 9), i % 7 - 3, Math.floor(i / 19) - 9)
    for (const mesh of [resident, fallback]) mesh.setMatrixAt(i, matrix)
    resident.getMatrixAt(i, matrix)
    transforms.push(matrix.clone())
  }
  const masks = new Uint32Array(Math.ceil(count / 32) * 2)
  const vis = sceneryVisibility(world, new T.Vector3(0, 1, 0), true, {
    register: mesh => mesh === resident ? masks : null,
    dispose() {},
  })
  const box = new T.Box3(), point = new T.Vector3(), color = new T.Color()
  const p = geometry.attributes.position
  const rejected = new Set()
  function check(camera, layer) {
    const frustum = camera && viewVolume(camera)
    if (camera) vis.prepare(camera, layer)
    else vis.prepareAll(layer)
    const expected = new Uint32Array(masks.length)
    let kept = 0
    for (const [i, transform] of transforms.entries()) {
      const word = (i >>> 5) * 2
      if (!(i & 31)) expected[word] = kept
      box.copy(geometry.boundingBox).applyMatrix4(transform)
      if (layer === 2 && box.max.y < -0.046) continue
      if (frustum && !frustum.intersectsBox(box)) continue
      if (frustum && layer === 0) {
        const outside = frustum.planes.slice(0, 4).findIndex(plane => {
          for (let k = 0; k < p.count; k++) {
            point.fromBufferAttribute(p, k).applyMatrix4(transform)
            if (plane.distanceToPoint(point) >= -0.005) return false
          }
          return true
        })
        if (outside >= 0) {
          rejected.add(outside)
          continue
        }
      }
      expected[word + 1] |= 1 << (i & 31)
      fallback.getMatrixAt(kept, matrix)
      fallback.getColorAt(kept, color)
      assert.deepEqual(matrix.elements, transform.elements)
      assert.equal(color.r, Math.fround(i / count))
      kept++
    }
    assert.deepEqual(masks, expected)
    for (const mesh of [resident, fallback]) {
      assert.equal(mesh.count, kept)
      assert.equal(mesh.visible, kept > 0)
    }
  }
  check(null, 0)
  for (const camera of [new T.PerspectiveCamera(83, 0.55, 0.035, 15), new T.OrthographicCamera(-3, 3, 4, -4, 1, 11)]) {
    for (const yaw of [0, 1.4, 3.8, -0.75, 0]) {
      camera.position.set(Math.sin(yaw), 1.2, Math.cos(yaw))
      camera.rotation.set(-0.24, yaw, 0.15, 'YXZ')
      camera.updateMatrixWorld()
      vis.cameras(camera, camera)
      for (const layer of [0, 1, 2, 0]) check(camera, layer)
    }
  }
  assert.equal(rejected.size, 4)
  check(null, 0)
  vis.dispose()
})
