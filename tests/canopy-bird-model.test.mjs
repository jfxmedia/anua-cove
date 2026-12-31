import assert from 'node:assert/strict'
import test from 'node:test'
import { Box3, DoubleSide, Group, MeshBasicMaterial, Raycaster, Vector3 } from 'three'
import { canopyBirdModel } from '../src/canopy-bird-model.js'
import { canopyReach, poseCanopyBird } from '../src/canopy-bird-pose.js'
import { tanager, trogon } from '../src/canopy-bird-action.js'

const names = ['tanager', 'trogon']
const v = (...a) => new Vector3(...a)
const at = node => node.getWorldPosition(v())
const meshes = node => node.getObjectsByProperty('isMesh', true)
function bird(species, female = false) {
  const material = new MeshBasicMaterial({ side: DoubleSide })
  const rig = canopyBirdModel(new Group(), material, { species, female })
  function pose(changes, t = 0) {
    poseCanopyBird(rig, { x: 0, y: 0, z: 0, yaw: 0, ...changes }, t)
    rig.root.updateMatrixWorld(true)
  }
  return { rig, pose }
}

test('adult sizes, orbital rings, shared feathers and two wing profiles fit the canopy budget', () => {
  const geometry = new Set()
  let bytes = 0
  for (const species of names) {
    const { rig, pose } = bird(species)
    const other = bird(species, true).rig
    const large = species === 'trogon'
    const mate = meshes(other.root)
    const body = new Box3().setFromObject(rig.root, true)
    assert(Math.abs(body.max.x - body.min.x - (large ? 0.352 : 0.246)) < 1e-6)
    const different = []
    let triangles = 0
    for (const [i, m] of meshes(rig.root).entries()) {
      const g = m.geometry
      if (mate[i].geometry !== g) different.push(m.name)
      triangles += g.index.count / 3
      for (const part of [g, mate[i].geometry]) {
        if (geometry.has(part)) continue
        geometry.add(part)
        bytes += part.index.array.byteLength
        for (const attr of Object.values(part.attributes)) bytes += attr.array.byteLength
      }
      const a = g.attributes
      if (!a.foldedPosition) continue
      assert.equal(a.sheen.itemSize, 4)
      for (let j = 0; j < a.position.count; j++) {
        const normal = v().fromBufferAttribute(a.normal, j)
        const folded = v(a.sheen.getY(j), a.sheen.getZ(j), a.sheen.getW(j))
        assert(Math.abs(folded.length() - 1) < 1e-5 && normal.dot(folded) > 0)
        assert(g.boundingSphere.distanceToPoint(v().fromBufferAttribute(a.foldedPosition, j)) < 1e-7)
      }
    }
    assert.deepEqual(different.sort(), large ? ['Head and bill', 'Mantle', 'Throat'] : [])
    assert(triangles < 6000)
    pose({ air: 1 })
    const tail = new Box3().setFromObject(rig.tail, true)
    const length = at(rig.bill).z - tail.min.z
    assert(Math.abs(length - (large ? 0.24 : 0.157)) < 0.007)
    if (large) {
      const gold = head => {
        const a = head.getObjectByName('Head and bill').geometry.attributes.pigment
        let count = 0
        for (let i = 0; i < a.count; i++)
          if (a.getX(i) > 0.85 && a.getY(i) > 0.5 && a.getZ(i) < 0.1) count++
        return count
      }
      assert(gold(rig.head) > 50)
      assert.equal(gold(other.head), 0)
    }
  }
  assert(geometry.size <= 27 && bytes < 512 * 1024)
})

test('the upper bill contacts fruit and moving prey through gape, blink and wingbeats', () => {
  for (const species of names) {
    const { rig, pose } = bird(species)
    const eye = rig.blink.position
    const crown = rig.head.getObjectByName('Head and bill').geometry.attributes.position
    const bill = v()
    for (let i = 0; i < crown.count; i++) if (crown.getZ(i) > bill.z) bill.fromBufferAttribute(crown, i)
    for (const air of [0, 1]) {
      for (const blink of [0, 1]) {
        pose({ feed: 1, air, blink, look: 0.2, nod: -0.1, open: air,
          phase: 0.73, pitch: air * 0.2, bank: -0.36 * air, gape: blink, gulp: blink / 2 })
        const expected = rig.root.localToWorld(canopyReach(species, air, v()))
        assert(rig.head.localToWorld(bill.clone()).distanceTo(expected) < 1e-7)
        assert(at(rig.bill).distanceTo(expected) < 1e-7)
        assert.equal(rig.jaw.rotation.x > 0.5, !!blink)
        assert.equal(rig.neck.scale.x > 1, !!blink)
        for (const s of [-1, 1]) {
          const origin = rig.head.localToWorld(v(0.05 * s, eye.y, eye.z))
          const direction = v(-s, 0, 0).transformDirection(rig.head.matrixWorld)
          const hit = new Raycaster(origin, direction).intersectObjects(meshes(rig.head).filter(m => m.visible))[0]
          if (blink) assert.equal(hit.object, rig.blink)
          else assert(hit.object.geometry.attributes.sheen.getX(hit.face.a) < 0)
        }
      }
    }
  }
})

test('both pads grip a sloping branch during feeding and legs retract on the wing', () => {
  for (const species of names) {
    const { rig, pose } = bird(species)
    const site = { yaw: 1.72, slope: 0.42 }
    for (const feed of [0, 0.5, 1]) {
      pose({ yaw: site.yaw, site, feed, crouch: 1 - feed }, feed)
      for (const { s, foot } of rig.legs) {
        const expected = v(Math.cos(site.yaw), -site.slope, -Math.sin(site.yaw)).multiplyScalar(s * rig.stance)
        assert(at(foot).distanceTo(expected) < 1e-7)
      }
    }
    const heights = []
    for (let i = 0; i <= 24; i++) {
      pose({ air: 1, open: 1, phase: Math.PI * i / 12 })
      heights.push(at(rig.wings[0].hand).y)
      assert(rig.legs.every(({ foot }) => at(foot).y > 0.025 && at(foot).z < -0.02))
    }
    assert(Math.max(...heights) - Math.min(...heights) > (species === 'trogon' ? 0.08 : 0.055))
    assert(Math.abs(heights[0] - heights.at(-1)) < 1e-7)
  }
  assert(tanager.length === 24 && trogon.length === 24)
  assert.notDeepEqual(tanager, trogon)
})

test('the folded wings, rump and long tail clear an uphill twig during the deepest crouch', () => {
  const { rig, pose } = bird('trogon')
  const p = v(), radius = 0.025
  for (const slope of [-0.72, -0.55, 0, 0.55, 0.72]) {
    const site = { yaw: 0, slope }
    for (const feed of [0, 0.5, 1]) {
      pose({ site, feed, crouch: 1 })
      for (const m of meshes(rig.body)) {
        const a = m.geometry.attributes
        const points = a.foldedPosition ?? a.position
        for (let i = 0; i < points.count; i++) {
          p.fromBufferAttribute(points, i).applyMatrix4(m.matrixWorld)
          const normal = (p.y - slope * p.x) / Math.sqrt(1 + slope * slope)
          assert(Math.hypot(normal + radius, p.z) >= radius, m.name)
        }
      }
    }
  }
})
