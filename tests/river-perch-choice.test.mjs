import assert from 'node:assert/strict'
import test from 'node:test'
import { kingfisher } from '../src/kingfisher.js'
import { kiskadees } from '../src/kiskadees.js'

const branch = (x, z, y = 1) => ({ x, y, z, yaw: 0, type: 'branch', tx: x, tz: z + 1 })
const left = branch(-2.5, 5), right = branch(2.5, 5)
const player = { x: -20, y: 1.62, z: 6 }
const dt = 1 / 60

// Both forks are reachable. Only one would let the bird fish at the
// observed patch. Move the screening leaf without touching the flight path.
function choose(species, { screen, deep, empty, risk, mist, yaw = 0 } = {}) {
  const fish = { id: 0, x: left.x, z: left.z + 1, y: deep ? 0.06 : 0.17, active: !empty }
  const hunt = { fish: [fish], level: () => 0.2 }
  const habitat = { surface: () => 0, canopy: {
    clearance: () => 1,
    occluded: (eye, p) => screen === 'grip' ? p.x === left.x && p.z === left.z
      : p === fish && eye.x === screen,
  } }
  const senses = { risk: x => x === risk ? 1 : 0, mist }
  if (species === 'kingfisher') {
    const sim = kingfisher([branch(0, 0), left, right], habitat)
    Object.assign(sim.bird, { senses, yaw })
    sim.step(12, dt, player, true, hunt)
    fish.active = false
    for (let i = 1; i <= 120; i++) sim.step(12 + i * dt, dt, player, true, hunt)
    assert.equal(sim.bird.events.moves, 1)
    assert.equal(sim.bird.events.dives, 0)
    return sim.bird.site
  }
  const high = { ...branch(0, 0, 4.5), tx: undefined }
  const partner = { ...branch(-5, 0, 4.5), tx: undefined }
  const sim = kiskadees([high, partner, left, right], habitat)
  sim.step(0, dt, player, null, true, hunt)
  const [b, mate] = sim.birds
  Object.assign(b, { senses, perch: high, yaw, look: 0, hunger: 1, moveAt: 0 })
  mate.perch = partner
  sim.step(dt, dt, player, null, true, hunt)
  assert.equal(b.route.target, null)
  return b.route.to
}

for (const species of ['kingfisher', 'kiskadee']) {
  test(species + ' chooses a fishing grip only with a view from both ends', () => {
    assert.equal(choose(species, { empty: true }), right)
    assert.equal(choose(species), left)
    assert.equal(choose(species, { screen: 0 }), right)
    assert.equal(choose(species, { screen: left.x }), right)
    assert.equal(choose(species, { screen: 'grip' }), right)
    assert.equal(choose(species, { deep: true }), right)
    assert.equal(choose(species, { mist: 1 }), right)
    assert.equal(choose(species, { yaw: Math.PI }), right)
  })

  test(species + ' weighs a recent disturbance against the same fishing opportunity', () => {
    assert.equal(choose(species, { risk: left.x }), right)
    assert.equal(choose(species, { risk: right.x, empty: true }), left)
  })
}
