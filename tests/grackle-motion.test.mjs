import assert from 'node:assert/strict'
import test from 'node:test'
import { Scene, Vector3 } from 'three'
import { grackleRig } from '../src/grackle.js'
import { ShoreBird } from '../src/shore-bird.js'

const rest = { x: -5.1, y: 9.3, z: 6, yaw: 0.6, slope: 0.17, type: 'palm', radius: 0.014 }
const palm = {
  ...rest,
  sample(t) {
    return {
      ...rest,
      x: rest.x + 0.08 * Math.sin(3 * t),
      y: rest.y + 0.06 * Math.sin(2 * t),
      yaw: rest.yaw + 0.045 * Math.sin(t),
      slope: rest.slope + 0.09 * Math.cos(t),
    }
  },
}
const far = { x: 14, z: 14 }
const habitat = { bed: () => 0, surface: () => 0, clearGround: () => true, perches: [palm] }
const bird = (seed) => new ShoreBird(habitat, () => -0.1, seed)

test('a high approach follows the moving support through touchdown, grip and release', () => {
  const b = bird()
  const { root, pose } = grackleRig(new Scene(), {})
  const toes = root.getObjectsByProperty('name', 'Fore toes')
  const observer = { ...rest, y: 1.62 }
  b.advance(0, observer)
  assert(b.launch(palm))
  let maxStep = 0,
    bank = 0,
    perched = 0,
    opening = 0,
    closed = 0
  const last = new Vector3().copy(b.position)
  for (let i = 1; i <= 380; i++) {
    const t = i / 73
    b.advance(t, observer)
    pose(b)
    maxStep = Math.max(maxStep, last.distanceTo(b.position))
    last.copy(b.position)
    bank = Math.max(bank, Math.abs(b.bank))
    if (b.site !== palm) continue
    perched++
    const contact = palm.sample(t)
    assert(root.position.distanceTo(contact) < 1e-8)
    for (const foot of toes) {
      const q = foot.getWorldPosition(new Vector3())
      const side = (q.x - contact.x) * Math.cos(contact.yaw) - (q.z - contact.z) * Math.sin(contact.yaw)
      assert(Math.abs(q.y - contact.y + side * contact.slope - 0.0025) < 0.0001)
      assert(foot.rotation.x > 0.25)
    }
    const wing = root.getObjectByName('Wing shoulder').parent
    if (b.sinceLanding === 0) opening = Math.abs(wing.rotation.z)
    if (b.sinceLanding > 0.2) closed = Math.max(closed, Math.abs(wing.rotation.z))
  }
  assert(maxStep < 0.2 && bank > 0.12)
  assert(perched > 80 && b.events.flee === 0 && b.events.palm === 1)
  assert(opening < 1.2 && closed > 1.5)
  assert(b.launch({ x: -3.3, z: 0.65, y: 0, type: 'sand' }))
  let bound = 0
  for (let i = 381; i < 580; i++) {
    b.advance(i / 73, observer)
    bound = Math.max(bound, b.bound)
    if (b.events.ground) break
  }
  assert.equal(b.events.ground, 1)
  assert(bound > 0.8)
})

test('roosts at night above passing walkers, then returns to the sand by daylight', () => {
  const b = bird()
  for (let i = 0; i < 900; i++) b.advance(i / 30, far, true)
  assert.equal(b.site, palm)
  assert.equal(b.blink, 1)
  assert.equal(b.display, 0)
  assert.equal(b.events.launches, 1)
  for (let i = 900; i < 1040; i++) b.advance(i / 30, far, false)
  assert.equal(b.events.ground, 1)
  assert.equal(b.site, null)
})

test('brief simultaneous hops clear the ground and land at the feeding patch', () => {
  const b = bird()
  b.advance(0, far)
  const goal = { x: b.position.x + 0.28, z: b.position.z + 0.13, y: 0 }
  b.target = goal
  assert(b.startHop())
  let apex = 0
  for (let i = 1; i < 24; i++) {
    b.advance(i / 60, far)
    apex = Math.max(apex, b.position.y)
  }
  assert(apex > 0.03 && apex < 0.09)
  assert.deepEqual(b.position, goal)
  assert.equal(b.state, 'scan')
  assert.equal(b.events.launches, 0)
})

test('a palm escape curves clear of a close walker before gaining height', () => {
  const player = { x: -3.92, z: 1.1, y: 1.8 }
  for (let seed = 0; seed < 20; seed++) {
    const b = bird(seed)
    for (let i = 0; i < 90; i++) {
      b.advance(i / 60, player)
      const p = b.position
      if (p.y < 2) assert(Math.hypot(p.x - player.x, p.z - player.z) > 0.65)
    }
    assert.equal(b.events.flee, 1)
  }
})

test('a startle in mid-peck lifts the head through the crouch without snapping upright', () => {
  const b = bird()
  const { root, pose } = grackleRig(new Scene(), {})
  const head = root.getObjectByName('Head and bill')
  function tip() {
    pose(b)
    return head.localToWorld(new Vector3(0, -0.006, 0.05))
  }
  b.advance(0, far)
  b.setState('peck', 0.36)
  b.advance(1 / 6, far)
  const strike = tip()
  assert(Math.abs(strike.y) < 0.002)
  assert(b.launch(palm))
  assert(tip().distanceTo(strike) < 1e-7)
  b.advance(1 / 6 + 1 / 60, far)
  assert(tip().distanceTo(strike) < 0.04)
  b.advance(1 / 6 + 0.1, far)
  assert(tip().y > 0.1)
})

test('a player on the landing spot forces a go-around before touchdown', () => {
  const b = bird()
  b.advance(0, far)
  const sand = { x: -1, z: 0.1, y: 0, type: 'sand' }
  assert(b.launch(sand))
  const player = { ...sand, y: 1.62 }
  for (let i = 1; i <= 300 && b.flight; i++) {
    b.advance(i / 60, player)
    const p = b.position
    if (p.y <= 2.17) assert(Math.hypot(p.x - player.x, p.z - player.z) >= 0.85)
  }
  assert.equal(b.events.launches, 1)
  assert.equal(b.events.diversions, 1)
  assert.equal(b.events.ground, 0)
  assert.equal(b.site, palm)
})

test('a clear landing beside the player becomes a touch-and-go with both wings still open', () => {
  const b = bird()
  const { root, pose } = grackleRig(new Scene(), {})
  b.advance(0, far)
  const sand = { x: -1, z: 0.1, y: 0, type: 'sand' }
  assert(b.launch(sand))
  const player = { x: sand.x + 1, z: sand.z, y: 1.62 }
  for (let i = 1; i <= 120 && b.events.launches === 1; i++) b.advance(i / 60, player)
  assert.equal(b.events.launches, 2)
  assert.equal(b.flight.to, palm)
  assert.equal(b.sinceLanding, 0)
  pose(b)
  for (const wing of root.getObjectsByProperty('name', 'Wing shoulder'))
    assert(Math.abs(wing.parent.rotation.z) < 1.2)
})

test('a reversal pivots toward the escape route before the legs push off', () => {
  for (const yaw of [-3, -2, -1, 0, 1, 2, 3]) {
    const b = bird()
    b.advance(0, far)
    b.yaw = yaw
    const { x, z } = b.position
    assert(b.launch(palm))
    let i = 0
    while (b.age <= b.flight.push) b.advance(++i / 60, far)
    const dx = b.position.x - x,
      dz = b.position.z - z
    assert(dx * Math.sin(b.yaw) + dz * Math.cos(b.yaw) > 0.95 * Math.hypot(dx, dz))
  }
})
