import test from 'node:test'
import assert from 'node:assert/strict'
import { birdSenses } from '../src/bird-senses.js'
import { land, placements, rng } from '../src/coast.js'
import { birdHabitat, ShoreBird } from '../src/shore-bird.js'
import { palms } from '../src/vegetation.js'
import { destinations } from '../src/grackle-choice.js'
import { inspectGrips } from '../src/grackle-sight.js'

const far = { x: 26, y: 1.62, z: 40 }
function connect(b, source, visible = true) {
  const u = { solar: { value: { y: 0.8 } }, forestWeather: { value: { z: 0, y: 0, w: 0 } } }
  const flock = birdSenses({ grackle: { birds: [b, source] } }, u, () => visible)
  flock.step(0)
  return flock
}

test('a heard startle changes attention, then leaves a localized fading memory', () => {
  const source = { x: 4.35, y: 0.25, z: 0.12 }
  const b = { x: 0, y: 0, z: 0 }
  const { step } = connect(b, source, false)
  const { risk } = b.senses
  assert.equal(risk(4, 0, 0), 0)
  source.senses.flush()
  source.x = -3
  step(0.1)
  const peak = risk(4, 0, 0)
  assert(peak > 0.4 && peak < source.senses.risk(4, 0, 0))
  assert(b.senses.warning.x > 0)
  assert.notEqual(b.senses.warning.x, 4.35)
  assert.equal(risk(4, 7, 0), 0)
  assert.equal(risk(-3, 0, 0), 0)
  assert.equal(source.senses.warning, null)
  for (let i = 1; i <= 4; i++) step(i)
  assert.equal(b.senses.warning, null)
  assert.equal(b.senses.alarm, 0)
  assert(risk(4, 0, 0) > 0 && risk(4, 0, 0) < peak)
  for (let i = 5; i <= 18; i++) step(i)
  assert.equal(risk(4, 0, 0), 0)
  assert(source.senses.risk(4, 0, 0) > 0)
  step(0)
  assert.equal(source.senses.risk(4, 0, 0), 0)
})

test('seen feeding softens caution locally, an obscured meal cannot', () => {
  function afterMeal(visible) {
    const b = { x: 0, y: 0, z: 0 }, source = { x: 4, y: 0, z: 0 }
    const { step } = connect(b, source, visible)
    source.senses.flush()
    step(0.1)
    source.senses.feed()
    step(0.2)
    return b.senses.risk(4, 0, 0)
  }
  assert(afterMeal(true) < afterMeal(false) * 0.7)
})

test('only a new nearby flush redirects a safe approach, without relaying an alarm', () => {
  const sand = { x: 6, y: 0, z: 0, type: 'sand' }
  const palm = { x: 9, y: 7, z: 4, type: 'palm', yaw: 0, slope: 0 }
  for (const distance of [0, 12, null]) {
    const b = new ShoreBird({ bed: () => 0, surface: () => 0, clearGround: () => true,
      range: 24, perches: [palm], patches: [] }, () => -1)
    const source = { ...sand, z: distance ?? 0, species: 'tanager' }
    const { step } = connect(b, source)
    b.advance(0, far)
    assert(b.launch(sand, far))
    const scare = b.lastScare
    for (let i = 1; i < 300 && b.flight; i++) {
      if (i === 41 && distance !== null) source.senses.flush()
      step(i / 60)
      b.advance(i / 60, far)
    }
    assert(!b.flight)
    assert.equal(b.site, distance === 0 ? palm : null)
    assert.equal(b.events.diversions, distance === 0 ? 1 : 0)
    assert.equal(b.lastScare, scare)
    assert.equal(source.senses.alarm, 0)
  }
})

test('a grackle discovers a visible alternate on a real coconut and rides it after landing', () => {
  const env = { colliders: [], compact: false, material() {}, swash: { brush() {} }, add() { return {} } }
  palms(env, placements().palms.slice(0, 2), rng(778), [], [])
  const h = birdHabitat(env.colliders, env.birdPerches, land, {
    trunks: env.birdTrunks, canopy: env.birdCanopy,
  })
  const b = new ShoreBird(h, () => -1)
  b.advance(0, far)
  const preferred = h.perches[0]
  const shortlist = t => destinations(b, far, t, 'escape').filter(o => o.site.crown === preferred.crown)
  assert.equal(shortlist(0)[0].site, preferred)
  // A neighbor holds the familiar rib. Test with and without a clear view.
  b.peers = [{ site: preferred, position: preferred }]
  const canopy = h.canopy
  h.canopy = { ...canopy, occluded: () => true }
  for (let i = 0; i < 12; i++) inspectGrips(b, i * 0.38)
  assert.equal(b.grips.size, 0)
  assert.equal(shortlist(5).length, 0)
  h.canopy = canopy
  for (let i = 0; i < 12; i++) inspectGrips(b, 5 + i * 0.38)
  const options = shortlist(10)
  assert.equal(options.length, 1)
  const grip = options[0].site
  assert(b.grips.has(grip) && !h.perches.includes(grip))
  assert(env.birdPerches.some(site => site.sample === grip.sample))
  assert.equal(shortlist(110).length, 0)
  // Match the simulation time at which this grip was shortlisted.
  b.time = b.now = 10
  assert(b.launch(grip, far))
  b.peers = []
  for (let i = 1; i <= 360 && b.flight; i++) b.advance(10 + i / 60, far)
  assert.equal(b.site, grip)
  for (let i = 0; i < 30; i++) {
    b.advance(b.time + 1 / 60, far)
    const q = grip.sample(b.time)
    assert(Math.hypot(q.x - b.position.x, q.y - b.position.y, q.z - b.position.z) < 1e-6)
  }
  b.reset()
  assert.equal(b.grips.size, 0)
})

test('a disturbed palm can offer a quieter rib without sending the bird around it repeatedly', () => {
  const crown = { x: 0, y: 7, z: 1 }
  const near = { x: -2, y: 7, z: 0, type: 'palm', yaw: 0, slope: 0, crown }
  const other = { ...near, x: 3 }
  const b = new ShoreBird({ bed: () => 0, surface: () => 0, clearGround: () => true,
    range: 24, perches: [near, other], patches: [] }, () => -1)
  b.advance(0, far)
  b.position = { ...near }
  b.site = near
  const source = { ...near, species: 'tanager' }
  const { step } = connect(b, source)
  const options = t => destinations(b, far, t, 'move').filter(o => o.site.crown === crown)
  assert.equal(options(0).length, 0)
  source.senses.flush()
  step(0.1)
  source.x = 12
  step(0.2)
  assert.equal(options(0.2)[0].site, other)
  b.position = { ...other }
  b.site = other
  assert.equal(options(0.3).length, 0)
  b.position = { ...near }
  b.site = near
  for (let i = 1; i <= 6; i++) step(i)
  assert.equal(options(6).length, 0)
})
