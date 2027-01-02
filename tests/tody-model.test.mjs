import assert from 'node:assert/strict'
import test from 'node:test'
import { Box3, DoubleSide, Group, MeshBasicMaterial, Raycaster, Vector3 } from 'three'
import { poseTody, todyModel } from '../src/tody-model.js'

const v = (...a) => new Vector3(...a)
const at = part => part.getWorldPosition(v())
const parts = node => node.getObjectsByProperty('isMesh', true)

function bird() {
  const material = new MeshBasicMaterial({ side: DoubleSide })
  const rig = todyModel(new Group(), material, { species: 'tody' })
  function pose(changes, t = 0) {
    poseTody(rig, { x: 0, y: 0, z: 0, yaw: 0, ...changes }, t)
    rig.root.updateMatrixWorld(true)
  }
  return { rig, pose }
}

test('an adult flycatcher measures 95 mm and pairs share the folded and extended feathers', () => {
  const { rig, pose } = bird()
  const mate = parts(bird().rig.root)
  let triangles = 0
  for (const [i, part] of parts(rig.root).entries()) {
    const g = part.geometry
    assert.equal(mate[i].geometry, g)
    triangles += g.index.count / 3
    const a = g.attributes
    if (!a.foldedPosition) continue
    for (let j = 0; j < a.position.count; j++) {
      const closed = v(a.sheen.getY(j), a.sheen.getZ(j), a.sheen.getW(j))
      assert(Math.abs(closed.length() - 1) < 1e-5 && closed.dot(v().fromBufferAttribute(a.normal, j)) > 0)
      assert(g.boundingSphere.distanceToPoint(v().fromBufferAttribute(a.foldedPosition, j)) < 1e-7)
    }
  }
  assert(triangles < 4000)
  const primary = rig.root.getObjectByName('Primaries').geometry.attributes.position
  let longest = 0
  for (let i = 0; i < primary.count; i++) longest = Math.max(longest, v().fromBufferAttribute(primary, i).length())
  assert(Math.abs(longest - 0.0425) < 0.001)
  pose({ air: 1 })
  const tail = new Box3().setFromObject(rig.tail, true)
  assert(Math.abs(at(rig.bill).z - tail.min.z - 0.095) < 0.001)
})

test('cocking and wagging over moving supports leave both pads planted throughout a strike', () => {
  const { rig, pose } = bird()
  const site = { yaw: 0.6, slope: -0.1, radius: 0.004, kind: 'vine' }
  const support = { yaw: 0.88, slope: 0.49 }
  const tips = []
  for (const [tail, wag] of [[0, 0], [1, 0], [0, -1], [0, 1]]) {
    pose({ tail, wag, site })
    tips.push(rig.tail.localToWorld(v(0, 0, -0.03)))
  }
  assert(tips[1].y > tips[0].y + 0.013 && tips[2].x < 0 && tips[3].x > 0)
  for (const feed of [0, 0.5, 1]) {
    pose({ yaw: 0.36, site, support, feed, crouch: 1 - feed, bank: -0.14, wag: 0.77 }, feed)
    for (const { s, foot } of rig.legs) {
      const along = v(Math.cos(support.yaw), -support.slope, -Math.sin(support.yaw))
      assert(at(foot).distanceTo(along.multiplyScalar(s * rig.stance)) < 1e-7)
    }
  }
  const pad = rig.legs[0].foot
  const curl = pad.scale.y, reach = pad.scale.z
  pose({ site, support: { ...support, kind: 'leaf' } })
  assert(pad.scale.y < curl * 0.4)
  pose({ site: { ...site, radius: 0.012 } })
  assert(pad.scale.y === curl && pad.scale.z > reach)
})

test('the bill dips into the leaves, separate mandible and lids move without shifting its tip', () => {
  const { rig, pose } = bird()
  pose({})
  const rest = at(rig.bill)
  pose({ feed: 1 })
  const strike = at(rig.bill)
  assert(strike.y < rest.y - 0.02 && strike.z > rest.z && rig.jaw.rotation.x > 0)
  for (const blink of [0, 1]) {
    pose({ feed: 1, blink, gape: blink, nod: -0.5, look: 0.8 })
    assert(at(rig.bill).distanceTo(strike) < 1e-7)
    assert.equal(rig.jaw.rotation.x > 0.5, !!blink)
    for (const s of [-1, 1]) {
      const eye = rig.blink.position
      const origin = rig.head.localToWorld(v(0.04 * s, eye.y, eye.z))
      const direction = v(-s, 0, 0).transformDirection(rig.head.matrixWorld)
      const hit = new Raycaster(origin, direction).intersectObjects(parts(rig.head).filter(m => m.visible))[0]
      if (blink) assert.equal(hit.object, rig.blink)
      else assert(hit.object.geometry.attributes.sheen.getX(hit.face.a) < 0)
    }
  }
})

test('short hops stay upright, sustained strokes tuck the feet and keep the eyes steady', () => {
  const { rig, pose } = bird()
  pose({ state: 'hop', air: 1, open: 0.32 })
  assert(rig.body.rotation.x < -0.3)
  assert(rig.legs.every(({ foot }) => at(foot).z > -0.008))
  const heights = [], eyes = [], bodies = []
  for (let i = 0; i <= 24; i++) {
    pose({ air: 1, open: 1, phase: i * Math.PI / 12 })
    heights.push(at(rig.wings[0].hand).y)
    eyes.push(at(rig.head).y)
    bodies.push(at(rig.body).y)
    assert(rig.legs.every(({ foot }) => at(foot).z < -0.014))
  }
  const excursion = a => Math.max(...a) - Math.min(...a)
  assert(excursion(heights) > 0.032 && Math.abs(heights[0] - heights.at(-1)) < 1e-7)
  assert(excursion(bodies) > 0.001 && excursion(eyes) < 0.0003)
})

test('roosting tucks the bill on opposite shoulders and waking releases it', () => {
  const { rig, pose } = bird()
  for (const id of [0, 1]) {
    pose({ id, state: 'sleep', crouch: 0.68, blink: 1 })
    const bill = at(rig.bill)
    assert(bill.z < 0 && (id ? bill.x < 0 : bill.x > 0))
    assert(rig.blink.visible)
    pose({ id, state: 'watch' })
    assert(at(rig.bill).z > 0.03 && !rig.blink.visible)
  }
})
