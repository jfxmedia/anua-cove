import assert from 'node:assert/strict'
import test from 'node:test'
import { Scene } from 'three'
import { grackleRig } from '../src/grackle.js'
import { activity, nearestPass } from '../src/grackle-day.js'
import { destinations, givingUp, probe } from '../src/grackle-choice.js'
import { ShoreBird } from '../src/shore-bird.js'
import { inRange, rangeRadius } from '../src/grackle-range.js'

const far = { x: 43, z: 39 }
const palms = [
  [-6, 7],
  [-2, 12],
  [5, 9],
  [-17, -8],
].map(([x, z], i) => ({
  x,
  z,
  y: 8 + i * 0.5,
  slope: 0,
  yaw: 0,
  type: 'palm',
  shade: i === 1 ? 0.9 : 0.1,
  crown: { x, z: z + 2 },
}))
const patches = [
  [-10, 3],
  [2, 5],
  [-5, 11],
  [4, 11],
  [-14, -1],
  [9, 2],
].map(([x, z], i) => ({ x, z, y: 0.6, radius: 0.85, shade: i === 2 ? 0.75 : 0.1 }))
const fixture = {
  range: rangeRadius,
  perches: palms,
  patches,
  clearGround: () => true,
  bed: () => 0.6,
  surface: () => 0.6,
  blocked: () => false,
}
const bird = (override = {}, level = () => -1) => new ShoreBird({ ...fixture, ...override }, level)
function advance(b, end, hour, player = far, hz = 30) {
  for (let i = Math.round((b.time ?? -1 / hz) * hz) + 1; i <= end * hz; i++)
    b.advance(i / hz, player, false, hour)
}

test('a closing walker on the beach or coming from inland gives the bird time to take off', () => {
  for (const path of [
    { dx: -1, dz: 0 },
    { dx: 0, dz: 1 },
  ]) {
    const b = bird()
    const { x, z } = b.position
    const { dx, dz } = path
    const observer = { x: x + 5.1 * dx, z: z + 5.1 * dz, vx: -2.4 * dx, vz: -2.4 * dz, y: 2 }
    assert(nearestPass(b.position, observer, 2.5) < 1e-6)
    advance(b, 0.2, 8.5, observer)
    assert.equal(b.events.flee, 1)
    assert.equal(b.intent, 'escape')
    assert.equal(b.flight.to.type, 'palm')
    assert.equal(b.lastScare > 0, true)
    for (const alter of [
      { vx: 0, vz: 0 },
      { vx: dz * 2.4, vz: dx * 2.4 },
      { vx: dx * 2.4, vz: dz * 2.4 },
    ]) {
      const calm = bird()
      advance(calm, 0.3, 8.5, { ...observer, ...alter })
      assert.equal(calm.events.flee, 0)
    }
  }
})

test('a rock hiding the approach buys a little time until the walker comes into view', () => {
  let open = false
  const b = bird({ surface: (_, z) => (!open && z > 2 && z < 3 ? 2.4 : 0.6) })
  const p = { x: b.position.x, z: b.position.z + 4.8, vz: -2.5, y: 2 }
  advance(b, 0.3, 8.5, p)
  assert(!b.seesPlayer && !b.events.flee)
  open = true
  advance(b, 0.6, 8.5, p)
  assert(b.seesPlayer && b.events.flee)
})

test('an occupied landing prompts a continuous go-around without planting the feet', () => {
  const palm = { ...palms[0], x: 13, z: 4, crown: { x: 14, z: 6 } }
  const b = bird({ perches: [palm] })
  const { root, pose } = grackleRig(new Scene(), {})
  b.advance(0, far)
  const landing = { x: 9, y: 0.6, z: 1, type: 'sand' }
  assert(b.launch(landing, far))
  for (let i = 1; i < 360 && b.flight; i++) {
    const prev = { ...b.position },
      phase = b.phase
    b.advance(i / 60, i < 37 ? far : landing)
    assert(b.phase >= phase && Number.isFinite(b.yaw))
    assert(Math.hypot(b.position.x - prev.x, b.position.z - prev.z, b.position.y - prev.y) < 0.25)
    pose(b)
    root.updateMatrixWorld()
    root.traverse((o) => assert(o.matrixWorld.elements.every(Number.isFinite)))
  }
  assert.equal(b.events.diversions, 1)
  assert.equal(b.events.launches, 1)
  assert.equal(b.events.ground, 0)
  assert.equal(b.site, palm)
})

test('ground probes alter stock and expectation at contact, with a shorter search after misses', () => {
  const hit = bird(),
    miss = bird()
  hit.search = () => 0
  miss.search = () => 0.999
  hit.effort = miss.effort = 10
  assert(probe(hit, 2))
  assert(!probe(miss, 2))
  assert(hit.hunger < miss.hunger && !givingUp(hit, 2) && givingUp(miss, 2))
  const success = hit.food.get(hit.patch)
  assert(success.stock < 1 && success.quality > miss.food.get(miss.patch).quality)
  hit.search = miss.search
  probe(hit, 200)
  assert(hit.food.get(hit.patch).stock > success.stock)
  const b = bird()
  b.advance(0, far)
  b.setState('peck', 0.3)
  advance(b, 0.1, 8.5)
  assert.equal(b.food.size, 0)
  advance(b, 0.2, 8.5)
  assert.equal(b.food.size, 1)
})

test('depleted sites, high water, and multiple ribs on one tree change only the relevant choices', () => {
  const dry = bird(),
    wet = bird({}, (x) => (x > 0 ? 2 : -1))
  for (const b of [dry, wet]) b.offGround = 14
  const available = destinations(dry, far, 10, 'move')
  const flooded = destinations(wet, far, 10, 'move')
  assert(available.some((o) => o.site.patch && o.site.x > 0))
  assert(!flooded.some((o) => o.site.patch && o.site.x > 0))
  const patch = patches[0]
  const value = (options) => options.find((o) => o.site.patch === patch).value
  dry.patches.set(patch, 10)
  assert(value(destinations(dry, far, 11, 'move')) < value(available) - 3)
  const more = bird({ perches: palms.concat({ ...palms[0] }) })
  assert.deepEqual(destinations(more, far, 0, 'move'), destinations(bird(), far, 0, 'move'))
})

test('evening ascent, sleeping, brief watches and dawn departure follow a wrapped island day', () => {
  const b = bird()
  advance(b, 1, 16)
  advance(b, 8, 17.9)
  assert.equal(b.site?.type, 'palm')
  const roost = b.site
  assert.equal(b.sleep, 0)
  advance(b, 12, 23.9)
  assert.equal(b.sleep, 1)
  const passing = { x: roost.x, z: roost.z, y: 1.9, vz: 3 }
  let awake = 0
  for (let i = 361; i <= 3600; i++) {
    b.advance(i / 30, passing, false, 24.5)
    assert.equal(b.site, roost)
    if (b.sleep < 0.1) awake++
  }
  assert(awake > 20 && awake < 300)
  advance(b, 123, 5.95)
  assert.equal(b.sleep, 0)
  assert.equal(b.site, roost)
  advance(b, 132, 6.2)
  assert(b.events.ground > 0)
  assert.deepEqual(activity(25), activity(1))
  b.advance(0, far, false, 1)
  assert.equal(b.sleep, 1)
  assert.equal(b.events.launches, 0)
  assert.equal(b.site.type, 'palm')
  assert.equal(b.food.size, 0)
})

test('repeated daylight bouts explore distinct dry patches, rest more at noon and replay at 30 and 60 Hz', () => {
  const morning = bird(),
    repeat = bird(),
    noon = bird()
  for (let i = 0; i <= 180 * 60; i++) {
    morning.advance(i / 60, far, false, 8.5)
    if (i % 2 === 0) {
      repeat.advance(i / 60, far, false, 8.5)
      noon.advance(i / 60, far, false, 12)
      assert.deepEqual(repeat.position, morning.position)
      assert(inRange(morning.position.x, morning.position.z))
    }
  }
  assert.deepEqual(repeat.events, morning.events)
  assert(morning.patches.size >= 4 && morning.events.finds > 0)
  assert(noon.events.preens > 0 && noon.events.launches < morning.events.launches)
})
