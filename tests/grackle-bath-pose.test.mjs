import assert from 'node:assert/strict'
import test from 'node:test'
import { Scene, Vector3 } from 'three'
import { motionTag } from '../gpu/motion-inputs.js'
import { grackleRig } from '../src/grackle.js'
import { ShoreBird } from '../src/shore-bird.js'
import { canSee } from '../src/grackle-sight.js'

const male = { id: 0, sex: 'male' }
const female = { id: 1, sex: 'female' }

function bird(profile) {
  const b = new ShoreBird({ bed: () => 0, surface: () => 0, perches: [] }, () => 0)
  b.position = { x: 0, y: 0, z: 0 }
  b.yaw = 0
  const { root, pose } = grackleRig(new Scene(), {}, [], false, profile)
  const find = (name) => root.getObjectByName(name)
  const head = find('Head and bill')
  const tip = () => head.localToWorld(new Vector3(0, -0.006, 0.05))
  function update(patch) {
    Object.assign(b, patch)
    pose(b)
    root.updateMatrixWorld(true)
    return tip()
  }
  update({})
  return { root, b, find, update }
}

test('the female is shorter, browner and less iridescent, with the same cornea and bill', () => {
  const m = bird(male), f = bird(female), other = bird({ ...male, id: 2 })
  assert.ok(f.root.scale.y < m.root.scale.y)
  assert.ok(other.root.scale.y !== m.root.scale.y)
  assert.ok(f.find('Tail').scale.z < m.find('Tail').scale.z * 0.9)
  const a = m.find('Head and bill').geometry.attributes
  const b = f.find('Head and bill').geometry.attributes
  for (let i = 0; i < a.pigment.count; i++) {
    if (a.sheen.getX(i) > 0) {
      assert.ok(b.sheen.getX(i) < a.sheen.getX(i) / 4)
      assert.ok(b.pigment.getX(i) > 2 * b.pigment.getZ(i))
    } else {
      assert.equal(a.sheen.getX(i), b.sheen.getX(i))
      assert.equal(a.pigment.getX(i), b.pigment.getX(i))
    }
  }
  f.update({ wet: 0.8 })
  assert.equal(f.find('Torso').material.uniforms.birdWet.value, 0.8)
  assert.equal(m.find('Torso').material.uniforms.birdWet.value, 0)
  f.update({ wet: 0 })
  assert.equal(f.find('Torso').material.uniforms.birdWet.value, 0)
})

test('both birds reach moving water from a planted stance and tip up to swallow', () => {
  for (const profile of [male, female]) {
    const { find, update } = bird(profile)
    const toe = find('Fore toes')
    const foot = toe.getWorldPosition(new Vector3())
    for (const waterDepth of [0.005, 0.013, 0.032, 0.055]) {
      const p = update({ drink: 1, waterDepth, yaw: Math.PI / 2, aim: 0.2, headYaw: 0.9 })
      assert.ok(Math.abs(p.x - 0.08) < 1e-6)
      assert.ok(Math.abs(p.y - (waterDepth - 0.003)) < 1e-6)
      assert.ok(Math.abs(toe.getWorldPosition(new Vector3()).y - foot.y) < 1e-6)
    }
    const raised = update({ drink: 0, swallow: 1, aim: 0 })
    assert.ok(raised.y > find('Head and bill').getWorldPosition(new Vector3()).y + 0.015)
  }
})

test('calling opens the bill and puffs the throat during an escape, then releases', () => {
  const { b, update, find } = bird(female)
  assert.ok(b.launch({ type: 'palm', x: 2, y: 3, z: -3, yaw: 0, slope: 0 }))
  update({ age: 0.25 })
  const jaw = find('Lower bill').parent
  const throat = find('Throat').parent
  const rest = throat.scale.z
  update({ call: 1 })
  assert.ok(jaw.rotation.x > 0.2 && throat.scale.z > rest + 0.1)
  update({ call: 0 })
  assert.equal(jaw.rotation.x, 0)
  assert.equal(throat.scale.z, rest)
})

test('lowered eyes inspect the stream and blink through immersion before looking up again', () => {
  const { b, update, find } = bird(male)
  const walker = { x: 0, y: 1.6, z: 4 }
  const water = { x: 0, y: 0.032, z: 0.14 }
  assert.ok(canSee(b, walker, 0))
  update({ drink: 1, waterDepth: water.y })
  assert.ok(!canSee(b, walker, 0))
  assert.ok(canSee(b, water, 0, 0))
  update({ drink: 0, bathe: 1, flutter: 1, bathPhase: 0.5 })
  assert.ok(find('Nictitating membrane').visible)
  assert.ok(!canSee(b, water, 0, 0))
  update({ bathPhase: 0.85 })
  assert.ok(!find('Nictitating membrane').visible)
  assert.ok(canSee(b, walker, 0))
})

test('wading alternates the feet before a planted shake runs from head to tail', () => {
  const { b, root, update, find } = bird(male)
  const toes = root.getObjectsByProperty('name', 'Fore toes')
  const foot = new Vector3()
  const height = (o) => o.getWorldPosition(foot).y
  const ground = height(toes[0])
  b.bankVisit = { toe: 0.21 }
  const lifts = [0, 0]
  for (let i = 0; i <= 42; i++) {
    const travel = 0.005 * i
    b.position.x = travel
    update({ state: 'wade', travel, age: travel / 0.32, speed: 0.32, yaw: Math.PI / 2 })
    toes.forEach((toe, k) => { lifts[k] = Math.max(lifts[k], height(toe) - ground) })
  }
  assert.ok(lifts.every((lift) => lift > 0.01))
  assert.ok(toes.every((toe) => Math.abs(height(toe) - ground) < 1e-6))
  const tail = find('Tail').parent
  const a = update({ state: 'bathe', shake: 1, time: Math.PI / 122 })
  const yaw = tail.rotation.y
  const bTip = update({ time: 3 * Math.PI / 122 })
  assert.ok(a.distanceTo(bTip) > 0.02)
  assert.ok(Math.abs(tail.rotation.y - yaw) > 0.3)
  assert.ok(toes.every((toe) => Math.abs(height(toe) - ground) < 1e-6))
})

test('a steep stream bank lifts the rump and tail while the bill keeps reaching the water', () => {
  const { root, b, update } = bird(male)
  b.bankVisit = { toe: 0 }
  b.habitat.bed = (x, z) => -0.51 * z
  const p = new Vector3()
  function clearance() {
    let lowest = Infinity
    for (const name of ['Tail', 'Primary feathers', 'Secondary feathers']) {
      for (const mesh of root.getObjectsByProperty('name', name)) {
        const { position } = mesh.geometry.attributes
        for (let i = 0; i < position.count; i++) {
          p.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld)
          assert.ok(p.y >= b.habitat.bed(p.x, p.z))
          lowest = Math.min(lowest, p.y)
        }
      }
    }
    return lowest
  }
  for (const drink of [0, 0.5, 1]) {
    const bill = update({ drink, waterDepth: 0.013 })
    clearance()
    if (drink === 1) assert.ok(Math.abs(bill.y - 0.01) < 1e-6)
  }
  for (let i = 0; i < 24; i++) {
    update({ drink: 0, bathe: 1, flutter: 1, bathPhase: i / 24, waterDepth: 0.033 })
    const low = clearance()
    if (i === 12) assert.ok(low < b.waterDepth)
  }
})

test('wet articulated feathers write opaque depth and reject static history', () => {
  const { root, update } = bird(female)
  update({ wet: 1, bathe: 1, flutter: 1, bathPhase: 0.5, waterDepth: 0.033 })
  let count = 0
  root.traverseVisible((part) => {
    if (!part.isMesh) return
    assert.equal(part.material.transparent, false)
    assert(part.material.depthTest && part.material.depthWrite)
    assert.equal(motionTag(part), 0)
    count++
  })
  assert(count > 10)
})

test('the flutter cups both hands through the surface and throws the bill back over planted toes', () => {
  for (const profile of [male, female]) {
    const { root, find, update } = bird(profile)
    const hands = root.getObjectsByProperty('name', 'Primary feathers')
    const toe = find('Fore toes')
    const foot = toe.getWorldPosition(new Vector3())
    const depth = 0.033
    const point = new Vector3()
    const poses = []
    for (let i = 0; i <= 24; i++) {
      const tip = update({ bathe: 1, flutter: 1, bathPhase: i / 24, waterDepth: depth })
      assert.ok(toe.getWorldPosition(point).distanceTo(foot) < 1e-6)
      const handsY = hands.map((mesh) => {
        let low = Infinity
        const { position } = mesh.geometry.attributes
        const side = Math.sign(mesh.parent.position.x)
        for (let j = 0; j < position.count; j++) {
          point.fromBufferAttribute(position, j).applyMatrix4(mesh.matrixWorld)
          assert.ok(side * point.x > 0)
          low = Math.min(low, point.y)
        }
        assert.ok(low > 0, 'primaries must clear the bed')
        return low
      })
      poses.push({ tip, handsY })
    }
    const top = poses[0], low = poses[12], lift = poses[20]
    assert.ok(top.handsY.every((v) => v > depth + 0.02))
    assert.ok(low.handsY.some((v) => v < depth))
    assert.ok(low.tip.y < depth && lift.tip.y > depth + 0.065)
    assert.ok(top.tip.distanceTo(poses[24].tip) < 1e-6)
    assert.ok(top.handsY.every((y, i) => Math.abs(y - poses[24].handsY[i]) < 1e-6))
  }
})

test('a startle halfway through a bath carries the lowered head into the push-off', () => {
  const { b, update, find } = bird(male)
  b.bankVisit = { bath: true }
  const tip = update({ state: 'bathe', bathe: 1, flutter: 1, bathPhase: 0.5, waterDepth: 0.033 })
  const shoulder = find('Wing shoulder').parent
  const pose = shoulder.quaternion.clone()
  assert.ok(b.launch({ type: 'palm', x: 2, y: 3, z: -3, yaw: 0, slope: 0 }))
  assert.ok(update({}).distanceTo(tip) < 1e-6)
  assert.ok(shoulder.quaternion.angleTo(pose) < 1e-6)
  assert.ok(update({ age: 0.14 }).y > 0.10)
})
