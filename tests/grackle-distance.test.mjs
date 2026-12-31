import test from 'node:test'
import assert from 'node:assert/strict'
import { ShoreBird } from '../src/shore-bird.js'
import { landingRoom, beachDistance } from '../src/grackle-day.js'
import { lowPass, distance } from '../src/grackle-flight.js'
import { observeWalker } from '../src/grackle-sight.js'
import { destinations } from '../src/grackle-choice.js'
import { canopyIndex } from '../src/grackle-canopy.js'

const far = { x: 40, y: 1.62, z: 40 }
const palm = { x: 9, y: 9, z: 0, yaw: 0, slope: 0, type: 'palm', crown: { x: 10, z: 1 } }
const sand = { x: 0, y: 0, z: 0, type: 'sand' }
const player = { x: 0, z: 0, y: 1.62 }
function resident(perches = [palm]) {
  const h = { bed: () => 0, surface: () => 0, clearGround: () => true, range: 24, perches, patches: [] }
  const b = new ShoreBird(h, () => -1)
  b.position = { ...sand }
  b.yaw = 0
  b.decision = 30
  return b
}

test('open beach approach speed changes when the grackle leaves, around nine metres at walking pace', () => {
  function firstFlight(speed) {
    const b = resident()
    const w = { ...player, z: 11.6, vz: -speed }
    for (let i = 0; i < 420; i++) {
      w.z = 11.6 - (i / 60) * speed
      b.advance(i / 60, w)
      if (b.events.flee) {
        assert.equal(b.flight.to, palm)
        return w.z
      }
    }
    assert.fail('continued feeding on a direct approach')
  }
  const slow = firstFlight(0.55),
    walk = firstFlight(1.4),
    run = firstFlight(3.2)
  assert(slow > 8 && slow < walk && walk < run && run < 11)
  assert(Math.abs(walk - 9.1) < 0.35)
})

test('a brief stop allows inspection while a lingering visitor displaces the bird', () => {
  const b = resident()
  const w = { ...player, z: 6.4 }
  for (let i = 0; i <= 170; i++) {
    b.advance(i / 60, w)
    if (i === 24) assert(!b.flight)
  }
  assert.equal(b.events.flee, 1)
})

test('the occupied beach remains risky after the head turns and a high perch remains usable', () => {
  const rock = { x: 0, z: 5, y: 1, type: 'rock' }
  const lookout = { ...palm, x: 0, z: 4 }
  const clear = { x: 0, y: 0.4, z: 13, type: 'rock' }
  const b = resident([rock, lookout, clear])
  b.position = { x: -9, y: 0, z: 0 }
  b.yaw = Math.PI / 2
  assert.equal(observeWalker(b, player, 0), player)
  b.yaw = -Math.PI / 2
  const unseen = observeWalker(b, player, 4)
  assert(!b.seesPlayer)
  const choices = destinations(b, unseen, 4, 'move').map((c) => c.site)
  assert(!choices.includes(rock) && choices.includes(clear) && choices.includes(lookout))
  assert(landingRoom(b, rock, unseen, 1) < 0)
  observeWalker(b, far, 38)
  assert(landingRoom(b, rock, far, 1) > 0)
})

test('the approaching animal drives escape while both it and the walker restrict the landing', () => {
  const w = { ...player, x: -8.5, z: 2 }
  const animal = { x: 0, y: 0.8, z: 7, vz: -1.7 }
  const b = resident()
  b.habitat.largeAnimals = new Set([animal])
  const primary = observeWalker(b, w, 0)
  assert.equal(primary, animal)
  assert(landingRoom(b, { ...sand, x: -10 }, primary, 1) < 0)
  assert(landingRoom(b, { ...sand, z: 11 }, primary, 1) < 0)
  assert(landingRoom(b, palm, primary, 1) > 0)
  // Introduce an animal after the opening placement.
  b.habitat.largeAnimals.clear()
  b.advance(0, w)
  b.habitat.largeAnimals.add(animal)
  for (let i = 1; i <= 18; i++) b.advance(i / 60, w)
  assert.equal(b.events.flee, 1)
  assert.equal(b.flight.to, palm)
  b.reset()
  assert.equal(b.sightings.size, 0)
})

test('a low shortcut between safe landings is rejected while an overhead crossing is clear', () => {
  const b = resident()
  b.visitors.push(player)
  const line = (y) => ({
    from: { x: -10, y, z: 0 },
    to: { x: 10, y, z: 0 },
    a: { x: -3, z: 0 },
    b: { x: 3, z: 0 },
    rise: 0.45,
    cycles: [],
    duration: 3.1,
    air: 3,
    push: 0.1,
    start: 0,
  })
  b.position = line(0).from
  assert(lowPass(b, line(0)))
  b.position = line(8).from
  assert(!lowPass(b, line(8)))
})

test('world entry moves both birds off an occupied patch and leaves a distant resident alone', () => {
  const close = { x: 5.5, z: 0, y: 1, type: 'rock' }
  const rock = { ...close, x: 6.8 }
  const b = resident([close, rock, palm])
  b.habitat.largeAnimals = new Set()
  b.habitat.patches = [{ x: 9, y: 0, z: 8 }]
  const w = { ...player, x: -3 }
  b.advance(0, w)
  assert.equal(b.site, rock)
  assert(distance(b.position, w) > beachDistance)
  const other = resident()
  other.habitat = b.habitat
  other.peer = b
  other.advance(0, w)
  assert(distance(other.position, w) > beachDistance)
  assert(distance(other.position, b.position) > 1)
  b.reset()
  const start = { ...b.position }
  b.advance(0, far)
  assert.deepEqual(b.position, start)
})

test('a walker several metres beside the landing diverts an incoming bird to a high refuge', () => {
  const high = { ...palm, x: 7, z: 9 }
  const b = resident([high])
  b.advance(0, far)
  assert(b.launch({ ...sand, x: 12 }, far))
  const w = { x: 12, z: -6, y: 1.62 }
  for (let i = 1; i <= 300 && b.flight; i++) b.advance(i / 60, i < 24 ? far : w)
  assert.equal(b.events.diversions, 1)
  assert.equal(b.events.ground, 0)
  assert.equal(b.site, high)
})

test('a walker passing below a high rib leaves the perched bird undisturbed', () => {
  const b = resident()
  b.site = palm
  b.position = { x: palm.x, z: palm.z, y: palm.y }
  b.setState('perch', 10)
  for (let i = 0; i < 210; i++) b.advance(i / 60, { x: palm.x, z: 3 - i / 30, y: 1.62, vz: -2 })
  assert.equal(b.site, palm)
  assert.equal(b.alarm, 0)
  assert.equal(b.events.flee, 0)
})

test('an escaped grackle watches a lingering visitor from above until screened', () => {
  const b = resident()
  b.site = palm
  b.position = { ...palm }
  b.intent = 'escape'
  b.setState('perch', 11)
  b.scare = { ...sand }
  b.lastScare = 1
  b.age = 10.9
  b.now = 14
  b.seesPlayer = true
  b.gaze = () => 0.2
  b.look(1 / 60, player, 11)
  assert(b.decision > 12 && b.watching && b.lookPitch > 0.5)
  const hold = b.decision
  b.age += 1
  b.now += 1
  b.seesPlayer = false
  b.look(1 / 60, player, 11)
  assert.equal(b.decision, hold)
  b.seesPlayer = true
  b.look(1 / 60, far, 33)
  assert.equal(b.decision, hold)
})

test('a screened patch beats a nearer exposed ledge when the beach is occupied', () => {
  const ledge = { x: 6.8, z: 0, y: 1, type: 'rock' }
  const cover = { x: 8, z: 0, y: 0, radius: 0.5 }
  const b = resident([ledge])
  b.habitat.largeAnimals = new Set()
  b.habitat.patches = [cover]
  b.habitat.canopy = canopyIndex([{
    a: { x: 4, y: 0.3, z: -0.5 },
    b: { x: 4, y: 0.3, z: 0.5 },
    c: { x: 4, y: 1, z: 0 },
  }])
  b.advance(0, { ...player, x: -3 })
  assert.equal(b.patch, cover)
  assert.equal(b.site, null)
})

test('a startled grackle favors screened foliage and takes time to leave its refuge', () => {
  const hidden = { ...palm, x: -9, crown: { x: -10, z: 1 } }
  const b = resident([palm, hidden])
  const screen = x => canopyIndex([{
    a: { x, y: 4.8, z: 3.5 },
    b: { x, y: 6, z: 3.5 },
    radius: 0.1,
  }])
  b.habitat.canopy = screen(-4.5)
  const walker = { ...player, z: 7, vz: -1.4 }
  b.routes = () => 0.5
  assert.equal(destinations(b, walker, 0, 'escape')[0].site, hidden)
  b.habitat.canopy = screen(4.5)
  assert.equal(destinations(b, walker, 0, 'escape')[0].site, palm)
  b.advance(0, walker)
  for (let i = 1; i <= 660; i++) b.advance(i / 60, i <= 30 ? walker : far)
  assert.equal(b.events.flee, 1)
  assert.equal(b.site, palm)
  assert.equal(b.events.launches, 1)
  for (let i = 661; i <= 1320; i++) b.advance(i / 60, far)
  assert(b.events.launches > 1)
})
