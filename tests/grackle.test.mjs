import assert from 'node:assert/strict'
import test from 'node:test'
import { Box3, Scene, Vector3 } from 'three'
import { grackleRig } from '../src/grackle.js'
import { ShoreBird } from '../src/shore-bird.js'

function fixture() {
  const { root, pose } = grackleRig(new Scene(), {})
  const habitat = { bed: () => 0, surface: () => 0, clearGround: () => true, perches: [] }
  const b = new ShoreBird(habitat, () => -1)
  b.position = { x: 0, y: 0, z: 0 }
  b.yaw = 0
  function update() {
    pose(b)
    root.updateMatrixWorld(true)
  }
  update()
  return { root, b, update }
}

const bounds = (o) => new Box3().setFromObject(o, true)
const point = (o) => o.getWorldPosition(new Vector3())

test('the folded primaries stay on their own flanks and the wedge extends beyond them', () => {
  const { root } = fixture()
  const bird = bounds(root)
  assert.ok(bird.max.z - bird.min.z > 0.24 && bird.max.z - bird.min.z < 0.27)
  assert.ok(bird.max.x - bird.min.x < 0.08)
  const wings = root.getObjectsByProperty('name', 'Primary feathers')
  assert.equal(wings.length, 2)
  assert.ok(bounds(wings[0]).max.x < 0 && bounds(wings[1]).min.x > 0)
  for (const wing of wings) assert.ok(bounds(wing).min.z > bird.min.z + 0.024)
  root.traverse((o) => {
    if (!o.isMesh) return
    assert.ok(o.geometry.index && o.userData.moving && o.material.sunPass)
    assert.ok(o.layers.isEnabled(1) && o.layers.isEnabled(2))
  })
})

test('peck closes the bill at the sand without pulling either foot off its support', () => {
  const { root, b, update } = fixture()
  b.state = 'peck'
  b.headYaw = 0.75
  b.yaw = 0.9
  b.habitat.bed = (x, z) => 0.08 * x + 0.04 * z
  const head = root.getObjectByName('Head and bill'),
    jaw = root.getObjectByName('Lower bill')
  b.headPitch = -0.55
  update()
  assert.ok(jaw.parent.rotation.x > 0.08)
  b.headPitch = -0.78
  update()
  assert.ok(Math.abs(jaw.parent.rotation.x) < 0.001)
  const tip = head.localToWorld(new Vector3(0, -0.006, 0.05))
  assert.ok(Math.abs(tip.y - b.habitat.bed(tip.x, tip.z)) < 0.0015)
  for (const o of root.getObjectsByProperty('name', 'Fore toes')) {
    const p = point(o)
    assert.ok(Math.abs(p.y - 0.0025 - b.habitat.bed(p.x, p.z)) < 0.0001)
  }
})

test('stance holds a foot still through forward motion and adapts to ledges and branch slope', () => {
  const { root, b, update } = fixture()
  b.state = 'walk'
  b.speed = 0.45
  const [left, right] = root.getObjectsByProperty('name', 'Fore toes')
  update()
  const contact = point(left)
  b.travel = b.position.z = 0.032
  update()
  assert.ok(point(left).distanceTo(contact) < 0.0001)
  assert.ok(point(right).y > 0.015)
  b.state = 'perch'
  b.habitat.surface = (x) => 0.35 * x
  b.site = { type: 'rock' }
  update()
  assert.ok(Math.abs(point(right).y - point(left).y - 0.0098) < 0.0001)
  b.site = { type: 'branch', yaw: 0, radius: 0.016, slope: 0.35 }
  for (const yaw of [0, Math.PI]) {
    b.yaw = yaw
    update()
    for (const o of [left, right]) {
      const p = point(o)
      assert.ok(Math.abs(p.y - 0.0025 + 0.35 * p.x) < 0.0001)
      assert.ok(bounds(o).min.y < p.y - 0.008)
      assert.ok(bounds(o.parent.getObjectByName('Hallux')).min.y < p.y - 0.006)
    }
  }
})

test('flight folds feet clear, spreads the wings and cups the tail before landing', () => {
  const { root, b, update } = fixture()
  b.state = 'flight'
  b.flight = { duration: 1 }
  b.age = 0.5
  b.speed = 5
  const foot = root.getObjectByName('Fore toes')
  const tail = root.getObjectByName('Tail')
  let span = 0
  for (let i = 0; i < 32; i++) {
    b.phase = (i * Math.PI) / 16
    update()
    assert.ok(bounds(foot).min.y > 0.05 && bounds(foot).max.z < 0)
    assert.ok(Math.abs(tail.parent.rotation.z) > 0.45)
    const bird = bounds(root)
    span = Math.max(span, bird.max.x - bird.min.x)
  }
  assert.ok(span > 0.33 && span < 0.37)
  b.age = 0.92
  update()
  assert.ok(point(foot).z > 0.01 && point(foot).y < 0.005)
  b.age = 1
  update()
  assert.ok(Math.abs(bounds(foot).min.y) < 0.001)
})
