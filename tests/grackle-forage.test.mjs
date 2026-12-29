import assert from 'node:assert/strict'
import test from 'node:test'
import { Scene, Vector3 } from 'three'
import { ShoreBird } from '../src/shore-bird.js'
import { grackleRig } from '../src/grackle.js'
import { angle } from '../src/grackle-flight.js'

// Leave the feeding shoot undisturbed until the interruption test approaches.
const quiet = { x: 2.4, z: 2.27, y: 1.9 }
const first = { x: -4.5, y: 9, z: 5, type: 'palm', crown: { x: -4.6, z: 7 }, yaw: 0.5, slope: 0.1 }
const second = { ...first, x: -7, z: 6, crown: { x: -8, z: 8 } }
const branch = {
  x: -9.2,
  z: 5.9,
  y: 1.64,
  yaw: 1.15,
  slope: -0.15,
  type: 'branch',
  crown: { x: -9.2, z: 6.6 },
  fruit: { x: -9.09, y: 1.83, z: 5.95 },
}
const habitat = (perches) => ({ bed: () => 0, surface: () => 0, clearGround: () => true, perches })
const bird = (perches) => new ShoreBird(habitat(perches), () => -1)

test('the eyes hold while the breast advances, move ahead briskly, then hold again', () => {
  const b = bird([])
  b.state = 'walk'
  b.speed = 0.4
  b.yaw = 0
  const { root, pose } = grackleRig(new Scene(), {})
  const face = root.getObjectByName('Head and bill')
  function eye(step) {
    b.position.z = b.travel = step * 0.061
    pose(b)
    return face.localToWorld(new Vector3(0.013, 0.004, 0.006))
  }
  const a = eye(0),
    b1 = eye(0.25),
    c = eye(0.75),
    d = eye(1)
  assert(Math.abs(a.z - b1.z) < 0.0005 && Math.abs(c.z - d.z) < 0.0005)
  assert(Math.abs(c.y - b1.y) < 0.004)
  assert(c.z - b1.z > 0.058)
  assert(Math.abs(d.z - a.z - 0.061) < 1e-6)
})

test('a turn under a fixed gaze counter-rotates the neck in island space', () => {
  const b = bird([])
  const { root, pose } = grackleRig(new Scene(), {})
  b.lookYaw = b.headYaw = 0.7
  b.headTimer = 0.5
  const face = root.getObjectByName('Head and bill')
  function bearing() {
    pose(b)
    const v = face.getWorldDirection(new Vector3())
    return Math.atan2(v.x, v.z)
  }
  const start = bearing()
  b.turnBy(0.45)
  b.look(1 / 60, quiet, 8)
  assert(Math.abs(angle(start, bearing())) < 1e-6)
  assert(Math.abs(b.headYaw - 0.25) < 1e-6)
})

test('a canopy transfer seeks another crown and a safe crop before returning to the beach', () => {
  const sibling = { ...first, x: -2 }
  const b = bird([first, sibling, second, branch])
  b.advance(0, quiet)
  assert(b.launch(first))
  const visits = []
  let count = 0
  for (let i = 1; i < 2100; i++) {
    b.advance(i / 60, quiet)
    if (b.events.landings === count) continue
    count++
    visits.push(b.site)
    if (!b.site) break
  }
  assert.deepEqual(visits, [first, second, branch, null])
  assert.equal(b.events.fruit, 1)
  assert.equal(b.events.transfers, 2)
  assert(!b.ripe(branch, b.time))
  assert(b.ripe(branch, b.time + 90))
  b.reset()
  assert(b.ripe(branch, 0))
  assert.equal(b.crowns.size, 0)
})

test('the beak meets the fruit before a mouthful is taken and swallowed', () => {
  const b = bird([branch])
  const scene = new Scene()
  const { root, pose } = grackleRig(scene, {}, [branch])
  const head = root.getObjectByName('Head and bill')
  const berry = scene.getObjectByName('Ripe sea grape')
  const pulp = root.getObjectByName('Fruit pulp')
  b.advance(0, quiet)
  assert(b.launch(branch))
  let reached = false,
    swallowed = false
  for (let i = 1; i < 300; i++) {
    b.advance(i / 60, quiet)
    pose(b)
    if (!b.events.fruit) assert(berry.visible && !pulp.visible)
    if (!reached && b.events.fruit) {
      const tip = head.localToWorld(new Vector3(0, -0.006, 0.05))
      const target = berry.getWorldPosition(new Vector3())
      assert(tip.distanceTo(target) < 0.009)
      assert(!berry.visible && pulp.visible)
      reached = true
    }
    if (b.swallow > 0.94 && !pulp.visible) swallowed = true
  }
  assert(reached && swallowed)
  assert.equal(b.events.fruit, 1)
})

test('a player reaching the feeding branch interrupts a probe before it can claim the berry', () => {
  const b = bird([branch, first])
  b.advance(0, quiet)
  assert(b.launch(branch))
  for (let i = 1; i <= 200; i++) {
    const near = b.site === branch && b.age > b.feedAt - 0.12
    b.advance(i / 60, near ? branch : quiet)
    if (b.events.flee) break
  }
  assert.equal(b.events.flee, 1)
  assert(b.ripe(branch, b.time))
  assert.equal(b.events.fruit, 0)
  assert.equal(b.flight.to, first)
})
