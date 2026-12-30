import assert from 'node:assert/strict'
import test from 'node:test'
import { Box3, DoubleSide, MeshBasicMaterial, Raycaster, Scene, Vector3 } from 'three'
import { motionTag } from '../gpu/motion-inputs.js'
import { sanderlingModel } from '../src/sanderling-model.js'

const bird = (id = 0) => sanderlingModel(new Scene(), new MeshBasicMaterial({ side: DoubleSide }), id)
const parts = (root) => root.getObjectsByProperty('isMesh', true)

test('six independently posed birds share one set of indexed surfaces for instancing', () => {
  const rigs = Array.from({ length: 6 }, (_, i) => bird(i))
  const meshes = parts(rigs[0].root)
  for (const { root } of rigs.slice(1)) {
    const copy = parts(root)
    assert.equal(copy.length, meshes.length)
    for (const [i, mesh] of meshes.entries()) {
      assert.notEqual(copy[i].parent, mesh.parent)
      assert.equal(copy[i].geometry, mesh.geometry)
    }
  }
  rigs[1].blink(1)
  rigs[1].wings[0].fold(0)
  assert.equal(meshes.filter((m) => m.visible).length, 14)
  assert.equal(parts(rigs[1].root).filter((m) => m.visible).length, 15)
  assert.ok(meshes.filter((m) => m.geometry.attributes.foldedPosition).every((m) => m.userData.spread === 1))
  assert.equal(parts(rigs[1].root).filter((m) => m.userData.spread === 0).length, 2)
  const shapes = new Set()
  let faces = 0, bytes = 0
  for (const mesh of meshes) {
    assert.ok(mesh.userData.moving && mesh.layers.isEnabled(1) && mesh.layers.isEnabled(2))
    assert.equal(motionTag(mesh), 0)
    const g = mesh.geometry
    faces += g.index.count / 3
    if (shapes.has(g)) continue
    shapes.add(g)
    for (const a of [g.index, ...Object.values(g.attributes)]) bytes += a.array.byteLength
  }
  assert.ok(faces < 5500 && bytes < 256 * 1024)
})

test('the bill, tarsus and three toe contacts match the animation rig', () => {
  const { head, legs } = bird()
  const skull = head.getObjectByName('Head and bill').geometry.attributes
  const tip = new Vector3()
  for (let i = 0; i < skull.position.count; i++)
    if (skull.position.getZ(i) > tip.z) tip.fromBufferAttribute(skull.position, i)
  assert.ok(tip.distanceTo(new Vector3(0, -0.006, 0.042)) < 1e-7)
  for (const { shin, foot } of legs) {
    assert.equal(shin.position.length(), 0.031)
    assert.equal(foot.position.length(), 0.026)
    const a = parts(foot)[0].geometry.attributes.position
    const toes = new Map()
    for (let i = 0; i < a.count; i++) {
      assert.ok(a.getZ(i) >= -0.002)
      if (a.getZ(i) > 0.011 && a.getY(i) < -0.00199) {
        const x = Math.round(a.getX(i) * 10000)
        toes.set(x, Math.max(toes.get(x) ?? 0, Math.round(a.getZ(i) * 10000)))
      }
    }
    assert.deepEqual([...toes], [[-95, 130], [0, 195], [95, 130]])
  }
})

test('both eyes project above the cheek and disappear under the closed lids', () => {
  const { root, head, blink } = bird()
  for (const weight of [0, 1, 0]) {
    blink(weight)
    root.updateMatrixWorld(true)
    for (const side of [-1, 1]) {
      const start = head.localToWorld(new Vector3(0.05 * side, 0.002, 0.004))
      const ray = new Raycaster(start, new Vector3(-side, 0, 0))
      const hit = ray.intersectObjects(parts(head).filter((m) => m.visible))[0]
      if (weight) assert.equal(hit.object.name, 'Eyelids')
      else assert.ok(hit.object.geometry.attributes.sheen.getX(hit.face.a) < 0)
    }
  }
})

test('packed wing normals interpolate safely as a 40 cm span folds close to the flanks', () => {
  const { body, root, wings } = bird()
  const open = new Box3().setFromObject(root, true)
  assert.ok(Math.abs(open.max.x - open.min.x - 0.4) < 1e-6)
  // Sample both arms and hands from above. Check the light stripe remains
  // visible across the dark flight feathers after all the layers overlap.
  for (const { s } of wings) {
    for (const [x, z] of [[0.065, -0.006], [0.115, -0.017]]) {
      const ray = new Raycaster(new Vector3(s * x, 0.18, z), new Vector3(0, -1, 0))
      const hit = ray.intersectObject(body)[0]
      const c = hit.object.geometry.attributes.pigment
      const { a, b, c: j } = hit.face
      assert.ok(hit.barycoord.dot(new Vector3(c.getX(a), c.getX(b), c.getX(j))) > 0.65)
    }
  }
  for (const { s, shoulder, fold } of wings) {
    fold(0)
    shoulder.rotation.set(0, 1.36 * s, -1.32 * s, 'ZYX')
  }
  root.updateMatrixWorld(true)
  const point = new Vector3(), n = new Vector3(), folded = new Vector3(), span = new Box3()
  for (const mesh of parts(body).filter((m) => m.userData.spread === 0)) {
    const { attributes: a, boundingSphere } = mesh.geometry
    assert.equal(a.sheen.itemSize, 4)
    assert.equal(a.foldedPosition.count, a.position.count)
    for (let i = 0; i < a.position.count; i++) {
      n.fromBufferAttribute(a.normal, i)
      folded.set(a.sheen.getY(i), a.sheen.getZ(i), a.sheen.getW(i))
      assert.ok(Math.abs(1 - folded.length()) < 1e-6 && n.dot(folded) > 0)
      point.fromBufferAttribute(a.foldedPosition, i)
      assert.ok(boundingSphere.distanceToPoint(point) < 1e-7)
      span.expandByPoint(point.applyMatrix4(mesh.matrixWorld))
    }
  }
  assert.ok(span.max.x - span.min.x < 0.07)
  assert.ok(Math.abs(open.max.z - span.min.z - 0.182) < 1e-6)
})
