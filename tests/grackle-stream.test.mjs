import assert from 'node:assert/strict'
import test from 'node:test'
import { Spring } from '../src/spring.js'
import { birdHabitat, ShoreBird } from '../src/shore-bird.js'
import { activity } from '../src/grackle-day.js'
import { residentProfiles } from '../src/grackle-social.js'
import { inspectBank, streamBanks } from '../src/grackle-stream.js'
import { grackleNote, vocalize } from '../src/grackle-voice.js'

const far = { x: -28, y: 1.7, z: -8 }

function visitor(bath = false) {
  const spring = new Spring()
  const habitat = birdHabitat([], [], undefined, { spring })
  const profile = residentProfiles()[0]
  const b = new ShoreBird(habitat, spring.level.bind(spring), profile.seed, profile)
  b.advance(0, far)
  b.thirst = bath ? 0.2 : 1
  b.bathNeed = bath ? 1 : 0.25
  b.nextWater = 0
  const sites = streamBanks(b, far, 0)
  assert(sites.length > 1)
  const site = sites[0]
  const { x, y, z } = site
  b.position = { x, y, z }
  inspectBank(b, site)
  return { b, spring, sites, site }
}

test('the same lower creek offers both banks, rejects salt, current, dry beds, obstacles and night', () => {
  const { b, spring, sites } = visitor()
  assert.equal(new Set(sites.map((s) => s.edge.side)).size, 2)
  for (const p of sites) {
    assert(b.water(p.x, p.z, 0) < -0.01)
    assert(Math.abs(b.water(p.edge.toe, p.z, 0) - 0.013) < 0.005)
    assert(p.z > 7 && p.z <= 16)
    assert(!p.edge.bath)
    assert(!streamBanks(b, p, 0).some((s) => s.x === p.x && s.z === p.z))
  }
  for (const [field, value] of [['c', 0.6], ['v', -0.64], ['depth', 0]]) {
    spring.model[field].fill(value)
    assert.equal(streamBanks(b, far, 0).length, 0)
    spring.reset()
  }
  b.day = activity(17.9)
  assert.equal(streamBanks(b, far, 0).length, 0)
  b.day = activity(8.5)
  b.habitat.blocked = () => true
  assert.equal(streamBanks(b, far, 0).length, 0)
})

test('walk into fresh water, sip twice or three times, then lift the bill before leaving', () => {
  const { b } = visitor()
  let dipped = false, lifted = false
  for (let i = 1; i <= 420 && b.bankVisit; i++) {
    b.advance(i / 60, far)
    if (b.drink > 0.95) dipped = true
    if (b.swallow > 0.95 && dipped) lifted = true
  }
  assert(dipped && lifted)
  assert([2, 3].includes(b.events.sips))
  assert(!b.bankVisit && b.thirst < 0.1)
  assert.equal(b.wet, 0)
  assert.equal(b.events.baths, 0)
  b.reset()
  assert.equal(b.events.sips, 0)
  assert.equal(b.voice, null)
})

test('two bathing bouts drive actual spring impulses, shake dry and replay at both frame rates', () => {
  function run(hz) {
    const { b, spring } = visitor(true)
    const impacts = []
    b.habitat.impact = (x, z, t, amplitude) => {
      assert(b.bathPhase >= 0.49 && b.bathPhase < 0.61)
      assert(amplitude > 0 && amplitude <= 0.095)
      assert(b.water(x, z, t) > 0)
      spring.splash(x, z, amplitude)
      impacts.push(Math.round(t * 60))
    }
    let shake = 0
    for (let i = 1; i <= 7 * hz && b.bankVisit; i++) {
      b.advance(i / hz, far)
      shake = Math.max(shake, b.shake)
    }
    assert(impacts.length >= 5 && impacts.some((frame, i) => frame - impacts[i - 1] > 35))
    assert(spring.foam.some((f) => f > 0))
    assert(b.wet > 0.6 && shake > 0.95)
    assert.equal(b.events.baths, 1)
    assert.equal(b.events.sips, 0)
    assert(!b.bankVisit)
    b.reset()
    assert.equal(b.wet, 0)
    return impacts
  }
  assert.deepEqual(run(30), run(60))
})

test('a changing stream or alarm can interrupt a visit before the first sip', () => {
  for (const reason of ['fast', 'rising', 'alarm']) {
    const { b, spring } = visitor()
    for (let i = 1; b.drink < 0.4 && i < 190; i++) b.advance(i / 60, far)
    assert(b.drink >= 0.4)
    if (reason === 'fast') spring.model.u.fill(1.1)
    if (reason === 'rising') spring.waterline.fill(0.8)
    if (reason === 'alarm') b.alarm = 0.8
    b.advance(b.time + 1 / 60, far)
    assert(!b.bankVisit && b.drink === 0 && b.events.sips === 0)
  }
})

test('contact and alarm calls have bounded mono samples and follow the fixed clock', () => {
  const ctx = {
    createBuffer(_, n) {
      const data = new Float32Array(n)
      return { getChannelData: () => data, data }
    },
  }
  const notes = [false, true].map((alarm) => grackleNote(ctx, alarm, 24000).data)
  assert.notEqual(notes[0].length, notes[1].length)
  for (const note of notes) {
    assert(note.some((s) => s > 0.08) && note.every((s) => Math.abs(s) < 0.5))
    assert.equal(Math.abs(note.at(-1)), 0)
  }
  const { b } = visitor()
  b.bankVisit = null
  b.setState('scan', 2)
  b.nextCall = 1
  vocalize(b, 1)
  vocalize(b, 1.02)
  assert(b.call > 0.9 && b.voice.kind === 'contact')
  const source = b.voice.source.x
  b.position.x++
  assert.equal(b.voice.source.x, source)
  vocalize(b, 4, true)
  assert.equal(b.voice.kind, 'alarm')
  b.day = activity(0)
  vocalize(b, 6, true)
  assert(b.voice.at === 4 && !b.call)
})

test('the bank is a shared local feeding patch when a landing is interrupted', () => {
  const { b, site } = visitor()
  const origin = b.patch
  const next = streamBanks(b, far, 0)[0]
  assert.equal(site.patch, next.patch)
  assert.notEqual(site.patch, origin)
  b.flight = { to: site }
  b.land(0, far)
  assert.equal(b.patch, site.patch)
  assert(Math.hypot(b.patch.x - site.x, b.patch.z - site.z) < 0.6)
})

test('a late start and the end of a quiet night keep different call and water deadlines', () => {
  const { b } = visitor()
  b.reset()
  const call = b.nextCall, water = b.nextWater
  b.advance(21.04, far)
  assert.equal(b.nextCall, 21.04 + call)
  assert.equal(b.nextWater, 21.04 + water)
  b.advance(21.05, far, true, 22)
  b.updateDay(200, far, 8)
  assert(b.nextCall > 200 && b.nextWater > 200)
})

test('a perched male displays on a call only after a recent sighting', () => {
  for (const seen of [true, false]) {
    const { b } = visitor()
    b.bankVisit = null
    b.site = { type: 'palm' }
    b.setState('perch', 1.2)
    b.social = { femaleSeen: seen ? 9.85 : 7 }
    b.nextCall = 10
    vocalize(b, 10)
    assert.equal(Number.isFinite(b.displayAt), seen)
  }
})
