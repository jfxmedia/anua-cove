import assert from 'node:assert/strict'
import test from 'node:test'
import { MeshBasicMaterial, Scene, Vector3 } from 'three'
import { sanderlingModel } from '../src/sanderling-model.js'
import { strideLength } from '../src/sanderling-gait.js'
import { poseSanderling } from '../src/sanderling-pose.js'

const flat = () => 0
const slope = (x, z) => 0.19 * z - 0.11 * x + 0.35
const at = (joint) => joint.getWorldPosition(new Vector3())

function bird() {
  const rig = sanderlingModel(new Scene(), new MeshBasicMaterial(), 1)
  const b = {
    id: 1, yaw: 0, x: 0, z: 0, speed: 0, stridePhase: 0, probe: 0, deep: false,
    look: 0, alert: 0, swallow: 0, flight: 0, bank: 0, wingPhase: 0, blink: 0,
  }
  function pose(changes, bed = flat, altitude = 0) {
    Object.assign(b, changes)
    b.y = bed(b.x, b.z) + altitude
    poseSanderling(rig, b, 3, bed)
    rig.root.updateMatrixWorld()
  }
  return { rig, pose }
}

// Include the claws and the actual fold of the primaries, not just pivots.
function clearance(mesh, bed) {
  const p = new Vector3(), q = new Vector3()
  const { position, foldedPosition } = mesh.geometry.attributes
  let min = Infinity
  for (let i = 0; i < position.count; i++) {
    p.fromBufferAttribute(position, i)
    if (foldedPosition) p.lerp(q.fromBufferAttribute(foldedPosition, i), 1 - mesh.userData.spread)
    p.applyMatrix4(mesh.matrixWorld)
    min = Math.min(min, p.y - bed(p.x, p.z))
  }
  return min
}

test('the standing foot stays planted as the body passes it at feeding and escape speeds', () => {
  const { rig, pose } = bird()
  const yaw = 0.73
  for (const speed of [0.245, 0.55, 1.65, 2.35]) {
    for (const { s, foot } of rig.legs) {
      let anchor
      for (let i = 0; i <= 20; i++) {
        const stridePhase = i / 100 + (s > 0 ? 0.5 : 0)
        const d = stridePhase * strideLength(speed)
        pose({ speed, stridePhase, yaw, x: d * Math.sin(yaw), z: d * Math.cos(yaw) }, slope)
        anchor ??= at(foot)
        assert.ok(at(foot).distanceTo(anchor) < 1e-6)
        assert.ok(Math.abs(clearance(foot.children[0], slope)) < 0.0002)
      }
    }
  }
})

test('a roosting bird transfers weight on a slope, folds one foot and tucks its bill into the mantle', () => {
  const { rig, pose } = bird()
  for (const raised of [-1, 1]) {
    const support = rig.legs.find(l => l.s !== raised).foot
    const lifted = rig.legs.find(l => l.s === raised).foot
    let anchor
    for (let i = 0; i <= 120; i++) {
      pose({ raised, yaw: 1.21, balance: Math.min(1, i / 60), sleep: Math.max(0, i / 60 - 1) }, slope)
      anchor ??= at(support)
      assert(at(support).distanceTo(anchor) < 1e-6)
      assert(clearance(lifted.children[0], slope) > -0.0002)
      assert(Math.abs(clearance(support.children[0], slope)) < 0.0002)
    }
    assert(Math.abs(rig.body.position.x + 0.011 * raised) < 0.001)
    assert(clearance(lifted.children[0], slope) > 0.033)
    const tip = rig.body.worldToLocal(rig.head.localToWorld(new Vector3(0, -0.006, 0.042)))
    assert(tip.z < 0 && tip.y > 0 && tip.y < 0.022 && Math.abs(tip.x) < 0.021)
    assert(rig.head.getObjectByName('Eyelids').visible)
  }
})

test('toes clear uphill sand through recovery and the head stays steady during a sprint', () => {
  const { rig, pose } = bird()
  for (const speed of [0.105, 0.245, 2.35]) {
    const head = [], body = [], feet = [[], []]
    for (let i = 0; i < 96; i++) {
      pose({ speed, stridePhase: i / 96 }, slope)
      head.push(rig.head.position.y)
      body.push(rig.body.position.y)
      rig.legs.forEach(({ foot }, j) => {
        const height = clearance(foot.children[0], slope)
        assert.ok(height > -0.0002)
        feet[j].push(height)
      })
    }
    const range = a => Math.max(...a) - Math.min(...a)
    assert.ok(range(head) < range(body) / 3)
    assert.ok(range(feet[0]) > 0.004)
    assert.ok(feet[0].every((v, i) => Math.abs(v - feet[1][(i + 48) % 96]) < 1e-6))
  }
})

test('the bill hits the selected patch on either slope and tips up after capture', () => {
  const { rig, pose } = bird()
  const bill = rig.head.getObjectByName('Head and bill').geometry.attributes.position
  const tip = new Vector3()
  for (let i = 0; i < bill.count; i++) if (bill.getZ(i) > tip.z) tip.fromBufferAttribute(bill, i)
  for (const yaw of [-2.3, 0.2, 1.1, 3]) {
    const x = 2, z = 1
    pose({ yaw, x, z, probe: 0, look: 0.8 }, slope)
    const foot = at(rig.legs[0].foot)
    assert.ok(rig.head.rotation.y > 0.7)
    for (const deep of [false, true]) {
      pose({ probe: 1, deep }, slope)
      const p = rig.head.localToWorld(tip.clone())
      assert.ok(Math.abs(p.x - x - 0.08 * Math.sin(yaw)) < 1e-6)
      assert.ok(Math.abs(p.z - z - 0.08 * Math.cos(yaw)) < 1e-6)
      assert.ok(Math.abs(p.y - slope(p.x, p.z) + (deep ? 0.009 : 0)) < 1e-6)
      assert.ok(at(rig.legs[0].foot).distanceTo(foot) < 1e-6)
      assert.ok(rig.neck.localToWorld(new Vector3(0, 0.04, 0)).distanceTo(at(rig.head)) < 1e-6)
    }
  }
  pose({ probe: 0, look: 0, swallow: 1 }, slope)
  assert.ok(rig.head.localToWorld(tip.clone()).y > at(rig.head).y)
})

test('a low flush spreads both wings clear of the beach, trails the feet and lands folded', () => {
  const { rig, pose } = bird()
  const wrist = rig.wings[1].hand
  const heights = []
  for (const flight of [0, 0.35, 0.7, 1]) {
    for (let i = 0; i < 24; i++) {
      pose({ flight, bank: 0.4 * flight, wingPhase: Math.PI * i / 12 }, slope, 0.145 * flight)
      for (const { hand } of rig.wings) {
        const feathers = hand.getObjectByName('Primary feathers')
        assert.equal(feathers.userData.spread, flight)
        assert.ok(clearance(feathers, slope) > 0)
      }
      if (flight === 1) heights.push(at(wrist).y)
    }
  }
  assert.ok(Math.max(...heights) - Math.min(...heights) > 0.08)
  assert.ok(rig.legs.every(({ foot }) => at(foot).z < -0.045))
  pose({ flight: 0, bank: 0, blink: 1 }, slope)
  assert.equal(wrist.getObjectByName('Primary feathers').userData.spread, 0)
  assert.ok(rig.legs.every(({ foot }) => Math.abs(clearance(foot.children[0], slope)) < 0.0002))
  assert.ok(rig.head.getObjectByName('Eyelids').visible)
})
