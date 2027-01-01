import assert from 'node:assert/strict'
import test from 'node:test'
import { Scene } from 'three'
import { kingfisher } from '../src/kingfisher.js'
import { kiskadees } from '../src/kiskadees.js'
import { createRiverBirds } from '../src/river-birds.js'
import { riverLedges } from '../src/river-perches.js'

const far = { x: 21, y: 1.65, z: -6 }
const branch = (x, y, z) => ({ x, y, z, yaw: 0, type: 'branch' })
const level = () => 0.2

test('fishing requires a visible target; an alarm breaks focus without a false flush', () => {
  let hidden = true, fed = 0
  const king = kingfisher([branch(0, 1, 0)], {
    surface: () => 0, canopy: { occluded: () => hidden, clearance: () => 1 },
  })
  const b = king.bird
  b.senses = { alarm: 0, flush: () => assert.fail('relayed an alarm'), feed: () => fed++ }
  const fish = { x: 0, y: 0.16, z: 1, vx: 0, vz: 0, id: 0, active: true, length: 0.04 }
  const hunt = { fish: [fish], level, impact() {}, catchFish() { fish.active = false; return true } }
  let i = 0
  const step = () => king.step(i++ / 60, 1 / 60, far, true, hunt)
  while (i < 240) step()
  assert.equal(b.state, 'watch')
  hidden = false
  while (i < 270 && b.state !== 'focus') step()
  assert.equal(b.state, 'focus')
  b.senses.alarm = 0.9
  while (i < 400) step()
  assert.equal(b.events.dives, 0)
  assert.equal(fed, 0)
  b.senses.alarm = 0
  while (i < 700) step()
  assert.equal(fed, 1)
  assert.equal(b.events.swallowed, 1)
})

test('low estuary stone must actually support both feet; upper refuges remain distinct', () => {
  const stone = (x, z, top, slope) => ({ x, z, top, rx: 0.35, rz: 0.5,
    shape: { height: px => top + slope * (px - x) } })
  const options = riverLedges([
    stone(4, 0.3, 0.44, 0.04), stone(6, 6, 0.2, 0),
    stone(8, 10, 1.6, 1.1), stone(9, 16, 0.85, 0),
  ], { bed: () => 0, surface: () => 0 })
  assert.deepEqual(options.map(p => p.refuge), [false, true])
  assert.equal(options[0].yaw, Math.PI / 2)
})

test('dusk uses a free lowland tree outside the old corridor and sleep survives the creek boundary', () => {
  const hunting = [branch(5, 1, 9)]
  const lookouts = [branch(3.61, 2.11, 9.78)]
  const lowland = branch(-9, 8, 9.8)
  lowland.sample = t => ({ ...lowland, y: 8 + 0.04 * Math.sin(t) })
  const habitat = {
    bed: x => x < -10 ? 7 : 0, surface: () => 0,
    perches: [branch(5, 7, 9.8), lowland, branch(-11, 7, 9.8)],
  }
  const river = createRiverBirds(new Scene(), {}, { hunting, lookouts, rocks: [] }, { level }, habitat)
  const [king, a, mate] = river.birds
  let occupied = true
  a.senses = { crowding: x => x === -9 && occupied ? 1 : 0 }
  river.step(0, far, 17.8)
  assert.equal(a.route, null)
  occupied = false
  for (let i = 1; i <= 100; i++) river.step(i / 10, far, 17.8)
  assert.equal(a.perch, lowland)
  assert.notEqual(a.perch, mate.perch)
  const west = { x: -28, y: 1.6, z: 10 }
  for (let i = 101; i <= 110; i++) river.step(i / 10, west, 20)
  assert(river.active && a.blink === 1 && king.state === 'sleep')
  assert(Math.abs(a.y - lowland.sample(11).y) < 1e-6)
  a.senses.alarm = 0.8
  king.senses = { alarm: 0.8 }
  river.step(11.1, west, 20)
  assert.equal(king.state, 'vigil')
  assert(a.blink < 0.9 && mate.blink === 1)
  assert.equal(a.events.alarms + king.events.alarms, 0)
  a.senses.alarm = king.senses.alarm = 0
  for (let i = 112; i <= 131; i++) river.step(i / 10, west, 20)
  assert(a.blink === 1 && king.state === 'sleep')
  river.step(13.2, west, 7)
  assert.equal(king.state, 'watch')
  river.step(13.3, { ...west, x: -80 }, 7)
  assert(!river.active)
})

test('kiskadees wait out strong wind, notice exposed walkers and ignore screened movement', () => {
  function pair(wind) {
    const sites = [branch(3.6, 2.1, 9.8), branch(6.9, 8.7, 10), branch(-5, 6.7, 9)]
    const h = { surface: () => 0 }
    const family = kiskadees(sites, h)
    const [b] = family.birds
    b.senses = { wind }
    const hunt = { level, fish: [] }
    const tick = (i, player = far) => family.step(i / 60, 1 / 60, player, null, true, hunt)
    tick(0)
    b.next = 0
    tick(1)
    return { b, tick, h }
  }
  const calm = pair(0.1), windy = pair(1)
  assert(windy.b.next - calm.b.next > 3)
  const { b, h, tick } = calm
  for (let i = 2; i <= 145; i++) tick(i)
  assert(!b.route)
  const walker = { x: b.x, y: 1.65, z: b.z - 4.4, vz: 3 }
  let alarms = 0
  b.senses.flush = () => alarms++
  h.blocked = (x, y, z) => z < b.z - 2
  tick(146, walker)
  assert.equal(alarms, 0)
  h.blocked = () => false
  for (let i = 147; i <= 160; i++) tick(i, walker)
  assert.equal(alarms, 1)
})

test('crossing the simulation boundary cannot refill a recently fished reach', () => {
  const perches = { hunting: [branch(5.3, 1, 7.9)], lookouts: [branch(4, 2, 8), branch(4, 6, 11)], rocks: [] }
  const habitat = { bed: () => 0, surface: () => 0, perches: [] }
  const river = createRiverBirds(new Scene(), {}, perches, { level }, habitat)
  const [king] = river.birds
  let i = 0
  while (i < 120 && king.catchId == null) river.step(i++ / 10, far, 9)
  const id = king.catchId
  assert.notEqual(id, null)
  const due = river.fish[id].returnAt
  river.step(i++ / 10, { ...far, x: 180 }, 9)
  river.step(i++ / 10, far, 9)
  assert.equal(river.fish[id].active, false)
  assert.equal(river.fish[id].returnAt, due)
  river.reset()
  river.step(0, far, 9)
  assert.equal(river.fish[id].active, true)
})

test('an obscured near fish leaves a visible second choice for the kiskadee', () => {
  const sites = [branch(3.61, 2.11, 9.78), branch(9.14, 2.38, 12.53),
    branch(11.68, 2.24, 25.17), branch(11.11, 2.07, 6.9)]
  const seen = []
  const pair = kiskadees(sites, { surface: () => 0, canopy: {
    clearance: () => 1,
    occluded(eye, p) {
      if (p.id == null) return false
      seen.push(p.id)
      return p.id % 2 === 0
    },
  } })
  const fish = [[5.32, 8.86], [5.44, 8.84], [7.54, 12.86], [7.42, 12.97]]
    .map(([x, z], id) => ({ x, y: 0.18, z, active: true, id }))
  let caught
  const hunt = { fish, level, impact() {}, catchFish(id) { caught = id; return true } }
  const player = { x: 5.6, z: 6.05, y: 1.62 }
  for (let i = 0; i < 2400 && caught == null; i++) pair.step(i / 60, 1 / 60, player, null, true, hunt)
  assert.equal(caught % 2, 1)
  assert(seen.includes(caught - 1))
})
