import test from 'node:test'
import assert from 'node:assert/strict'
import { Scene } from 'three'
import { createShoreBird } from '../src/grackle.js'
import { birdHabitat, ShoreBird } from '../src/shore-bird.js'
import { destinations, probe } from '../src/grackle-choice.js'
import { canSee } from '../src/grackle-sight.js'
import { socialScore } from '../src/grackle-social.js'
import { leePalms } from '../src/island.js'
import { palms } from '../src/vegetation.js'
import { rng } from '../src/coast.js'

const far = { x: 0, y: 1.6, z: -40 }
const dry = () => -1
function palm(x, z, shade = 0) {
  return { x, z, y: 7, type: 'palm', slope: 0, yaw: 0, shade, crown: { x, y: 7, z: z + 2 } }
}
function resident() {
  const h = {
    bed: () => 0.6, clearGround: () => true, surface: () => 0.6,
    perches: [palm(-6, 5), palm(6, 5, 1)], patches: [], range: 74,
  }
  const b = new ShoreBird(h, dry)
  b.position = { x: 0, z: 0, y: 0.6 }
  b.yaw = 0
  b.senses = { alarm: 0, crowding: () => 0, feed() {}, flush() {} }
  return b
}

test('real lee palm grips, flat feeding sites and night sleep through the renderer group entry point', () => {
  const env = {
    colliders: [], floorPatches: [], swash: { brush() {} }, compact: true, material() {},
    add() { return { userData: {} } },
  }
  palms(env, leePalms, rng(7083), [], [])
  const flock = createShoreBird(new Scene(), {}, env.colliders, env.birdPerches, { level: dry },
    env.birdTrunks, env.birdCanopy)
  const { habitat, birds } = flock
  const lee = birds[3]
  assert(lee.patch.z > 35)
  assert(habitat.patches.some(p => p.x < -30) && habitat.patches.some(p => p.x > 30))
  assert(habitat.patches.every(p => p.y <= 4))
  const player = { x: 0, z: 60, y: 1.6 }
  flock.step(0, player, 22)
  assert(lee.site?.type === 'palm' && lee.site.z > 35 && lee.sleep === 1)
  assert(env.birdPerches.some(p => p.sample === lee.site.sample))
  const start = { ...lee.position }
  lee.senses = { alarm: 0.6, crowding: () => 0, flush() { assert.fail('echo') } }
  for (let i = 1; i <= 24; i++) flock.step(i / 30, player, 22)
  assert.equal(lee.sleep, 0)
  assert.equal(lee.events.flee, 0)
  assert.notDeepEqual(lee.position, start)
  const grip = lee.site.sample(0.8)
  assert.equal(lee.position.x, grip.x)
  lee.senses.alarm = 0
  for (let i = 25; i <= 72; i++) flock.step(i / 30, player, 22)
  assert.equal(lee.sleep, 1)
  flock.step(3, { x: 600, z: 0 }, 12)
  assert.equal(flock.active, false)
  flock.step(4, player, 12)
  assert.equal(flock.active, true)
})

test('the lowland survey rejects an elevated plateau and steep openings', () => {
  const h = birdHabitat([], [palm(-31, 30), palm(31, 30)], (x, z) =>
    x > 20 ? 9 : z > 40 ? 1 + 0.5 * (z - 40) : 1, {})
  assert.deepEqual(h.perches.map(p => p.x), [-31])
  assert(h.patches.some(p => p.x < -24))
  assert(h.patches.every(p => p.x <= 20 && p.z <= 40))
  assert(!h.clearGround(35, 30))
})

test('cloud, gust, mist and occupied nearby grips change actual choices and perception', () => {
  const b = resident()
  const first = () => destinations(b, far, 0, 'move')[0].site
  b.routes = () => 0.5
  b.updateDay(0, far, 8)
  assert.equal(first().shade, 0)
  b.senses.wind = 1
  assert.equal(first().shade, 1)
  b.senses.crowding = x => x > 0 ? 1 : 0
  assert.equal(first().shade, 0)
  b.senses.overcast = 1
  b.updateDay(1, far, 12)
  assert.equal(b.day.shade, 0.4)
  const target = { x: 0, z: 20, y: 1 }
  assert(canSee(b, target, 0))
  b.senses.mist = 1
  assert(!canSee(b, target, 0))
})

test('only successful feeding and direct escapes publish, and observed food never bypasses occupancy', () => {
  const b = resident()
  let finds = 0, alarms = 0
  b.senses.feed = () => finds++
  b.senses.flush = () => alarms++
  b.search = () => 1
  probe(b, 0)
  assert.equal(finds, 0)
  b.search = () => 0
  probe(b, 1)
  assert.equal(finds, 1)
  b.habitat.perches = [palm(0, -9)]
  const visitor = { x: 0, y: 1.6, z: 7, vz: -1.6 }
  for (let i = 0; i <= 12; i++) b.advance(i / 60, visitor)
  assert.equal(alarms, 1)
  assert.equal(b.intent, 'escape')
  const observer = resident()
  observer.peer = b
  observer.social = { tracks: new Map() }
  const meal = { x: 8, y: 0.6, z: 1, strength: 0.7 }
  observer.senses.food = meal
  assert(socialScore(observer, meal, 2) > 0)
  b.position = meal
  assert.equal(socialScore(observer, meal, 2), -Infinity)
})

test('a blocked branch defers each new route and rechecks occupancy before using the last exit', () => {
  const b = resident()
  b.habitat.canopy = { clearance: () => 0.22 }
  b.site = { x: 0, y: 2, z: 0, type: 'branch' }
  b.position.y = 2
  const exit = palm(0, -6)
  b.exit = { site: exit, a: { x: 0, z: -1 }, b: { x: 0, z: -4 }, rise: 0.5 }
  const attempts = []
  b.launch = site => {
    attempts.push(site)
    return site === exit
  }
  assert.equal(b.depart(far, 1, 'move'), false)
  assert.equal(attempts.length, 1)
  assert(b.nextRoute)
  b.senses.crowding = () => 1
  assert.equal(b.depart(far, 1.1, 'move'), false)
  assert.equal(attempts.length, 1)
  assert.equal(b.depart(far, 2, 'move'), false)
  assert.equal(attempts.length, 1)
  b.senses.crowding = () => 0
  assert.equal(b.depart(far, 3, 'move'), true)
  assert.equal(attempts[1], exit)
})

test('after repeated blocked roost climbs, a grounded bird walks out instead of pecking all night', () => {
  const b = resident()
  b.habitat.canopy = { clearance: () => 0 }
  b.advance(0, far, false, 16)
  b.setState('peck', 0.2)
  for (let i = 1; i <= 150; ++i) b.advance(i / 60, far, true, 21)
  assert(b.missedRoutes >= 2)
  assert(b.travel > 0)
  assert.notEqual(b.state, 'peck')
})
