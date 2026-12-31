import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Box3, Group, MeshBasicMaterial, Vector3 } from 'three'
import { frigatebirdModel } from '../src/frigatebird-model.js'
import { poseFrigatebird } from '../src/frigatebird-pose.js'
import { frigatebird } from '../src/seabird-action.js'

const point = (part, x = 0, y = 0, z = 0) => part.localToWorld(new Vector3(x, y, z))
function setup() {
  const rig = frigatebirdModel(new Group(), new MeshBasicMaterial())
  function pose(overrides = {}, t = 0) {
    poseFrigatebird(rig, { x: 0, y: 0, z: 0, yaw: 0, ...overrides }, t)
    rig.root.updateMatrixWorld(true)
    return point(rig.wings[1].hand, 0.608, -0.016, -0.239)
  }
  return { rig, pose }
}

test('female frigatebird has a white bib, hooked bill, pointed wings and a deep fork', () => {
  const { rig, pose } = setup()
  pose()
  const size = new Box3().setFromObject(rig.root, true).getSize(new Vector3())
  assert(size.x > 2.2 && size.x < 2.4 && size.z > 1 && size.z < 1.13)
  const bill = point(rig.bill), eye = point(rig.blink)
  assert(bill.y < eye.y - 0.035 && bill.z > eye.z + 0.13)
  const torso = rig.root.getObjectByName('Back and breast').geometry.attributes
  let white = 0
  for (let i = 0; i < torso.position.count; i++) {
    if (torso.pigment.getX(i) < 0.62) continue
    white++
    assert(torso.position.getZ(i) > -0.05 && torso.position.getY(i) < 0.022)
  }
  assert(white > 24)
  for (const { s, vane } of rig.fork) {
    const p = vane.geometry.attributes.position
    let outside = 0
    for (let i = 0; i < p.count; i++) {
      const v = point(vane, p.getX(i), p.getY(i), p.getZ(i))
      if (v.z > -0.54) continue
      assert(v.x * s > 0.027)
      outside++
    }
    assert(outside > 8)
  }
})

test('glide holds the wing, a full stroke sweeps the wrists, and turns spread the tail', () => {
  const { rig, pose } = setup()
  const glide = pose()
  assert(glide.distanceTo(pose({ phase: Math.PI })) < 1e-6)
  const tips = () => rig.fork.map(({ s, vane }) => point(vane, s * 0.072, 0.002, -0.508))
  const [a, b] = tips()
  pose({ steer: 0.5 })
  const [left, right] = tips()
  assert(left.distanceTo(right) > a.distanceTo(b) + 0.04)
  assert(rig.root.rotation.z === 0 && Math.abs(rig.tail.rotation.y) > 0.05)
  pose({ bank: 0.69, open: 0.92 })
  const [c, d] = tips()
  assert(c.distanceTo(d) > a.distanceTo(b) + 0.095)
  assert.notEqual(rig.wings[0].hand.rotation.y, -rig.wings[1].hand.rotation.y)
  const stroke = frigatebird.map((_, i) => pose({ phase: 2 * Math.PI * i / frigatebird.length, flap: 1 }))
  assert(stroke[0].y - stroke[12].y > 0.75)
  assert(stroke[18].z < stroke[6].z - 0.26)
  assert(stroke[0].distanceTo(pose({ phase: -2 * Math.PI, flap: 1 })) < 1e-6)
  pose({ blink: 1, look: 0.25, nod: 0.31 })
  assert(rig.blink.visible && rig.head.rotation.y === 0.25)
})

test('both wing tensions stay inside the mesh bounds and budget through banking', () => {
  const { rig, pose } = setup()
  pose({ bank: -0.47, pitch: 0.14, flap: 0.62, phase: 0.46 })
  let triangles = 0
  rig.root.traverse(m => {
    if (!m.isMesh) return
    assert(m.userData.moving && m.matrixWorld.elements.every(Number.isFinite))
    triangles += m.geometry.index.count / 3
    const { position, foldedPosition, normal, sheen } = m.geometry.attributes
    assert(position.array.every(Number.isFinite))
    if (!foldedPosition) return
    for (let i = 0; i < position.count; i++) {
      const n = new Vector3().fromBufferAttribute(normal, i)
      const unloaded = new Vector3(sheen.getY(i), sheen.getZ(i), sheen.getW(i))
      assert(n.dot(unloaded) > 0.8)
      assert(m.geometry.boundingSphere.distanceToPoint(new Vector3().fromBufferAttribute(foldedPosition, i)) < 1e-6)
    }
  })
  assert(triangles < 7000)
})
