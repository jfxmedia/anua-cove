import test from 'node:test'
import assert from 'node:assert/strict'
import { Mesh, Scene } from 'three'
import { jetty } from '../src/jetty.js'
import { sanderlingFlock } from '../src/sanderling-flock.js'
import { sandRoosts } from '../src/sanderling-roosts.js'
import { createSanderlings } from '../src/sanderlings.js'
import { seabirdFlight } from '../src/seabird-flight.js'
import { createSeabirds } from '../src/seabirds.js'
import { TidePool } from '../src/tide-pool.js'
import { sandBounds } from '../src/wave-layout.js'

const posts = jetty({
  colliders: [], swash: { flow: { pages: 0 } }, material() {}, add: g => new Mesh(g),
})
const caps = posts.filter(p => !p.broken)
const water = { level: () => 0 }
const beach = { x: -2.3, y: 1.63, z: 5.95 }

test('dry openings are discovered on both flanks and rejected on occupied or uphill ground', () => {
  const find = habitat => sandRoosts(-4.8, 0.2, habitat)
  const sites = find({})
  assert(sites.length > 2 && sites.some(p => p.right < -4.8) && sites.some(p => p.left > 0.2))
  const clear = find({ blocked: x => x < 0 })
  assert(clear.length && clear.every(p => p.left > 0.2))
  assert.equal(find({ bed: () => 2 }).length, 0)
  assert.equal(find({ surface: () => 3 }).length, 0)
})

test('a neighboring alarm wakes roosting sanderlings; dormant basin preserves bindings, not activity', () => {
  const sand = new TidePool({ at: () => null }, false, sandBounds)
  const swash = { ...water, sand, sectors: { cove: true } }
  const scene = new Scene()
  const flock = createSanderlings(scene, {}, swash, { birds: [], habitat: {} })
  const senses = { alarm: 0, crowding: () => 0, flush: () => assert.fail('echoed alarm') }
  const birds = flock.birds.slice()
  for (const b of birds) Object.defineProperty(b, 'senses', { value: senses })
  sand.model.depth.fill(0.015, 0, sand.w * sand.h / 2)
  sand.resolve()
  for (let i = 0; i <= 60; i++) flock.step(sand.time = i / 10, beach, 22)
  assert(flock.active && birds.some(b => b.sleep > 0.6) && birds.some(b => b.sleep === 0))
  senses.alarm = 0.8
  flock.step(sand.time = 6.2, beach, 22)
  assert(birds.every(b => !b.sleep && !b.arc && b.alert >= 0.8))
  swash.sectors.cove = false
  flock.step(sand.time = 6.3, beach, 22)
  assert(!flock.active && scene.children.every(m => !m.visible))
  swash.sectors.cove = true
  flock.step(sand.time = 6.4, beach, 22)
  assert(flock.active && flock.birds.every((b, i) => b === birds[i] && b.senses === senses))
})

const shore = {
  left: -4.8, right: 0.2, reset() {}, update: () => true,
  sample: () => ({ depth: 0, edge: 0, hazard: 0, fresh: 1, retreat: 0, incoming: 0, speed: 0 }),
}

test('sanderlings mark actual bill contacts only on successful strikes; alarm pauses feeding', () => {
  const flock = sanderlingFlock(shore, { bed: () => 0 })
  let reports = 0
  for (const b of flock.birds) {
    b.senses = {
      alarm: 1,
      feed(p) {
        reports++
        assert.equal(p.x, b.findX)
        assert.equal(p.z, b.findZ)
        assert.equal(p.y, 0)
      },
    }
  }
  for (let i = 0; i <= 30; i++) flock.advance(i / 10, beach)
  for (const b of flock.birds) {
    assert(!b.feed && !b.events.pecks && !b.events.probes)
    b.senses.alarm = 0
  }
  for (let i = 31; i <= 120; i++) flock.advance(i / 10, beach)
  assert(reports > 0)
  assert.equal(reports, flock.birds.reduce((n, b) => n + b.events.finds, 0))
  assert(reports < flock.birds.reduce((n, b) => n + b.events.probes + b.events.pecks, 0))
})

test('a sheltered sanderling ignores a screened walker until line of sight clears', () => {
  let wall = true, alarms = 0
  const flock = sanderlingFlock(shore, { bed: () => 0, surface: (x, z) => wall && z > 1 && z < 1.6 ? 2 : 0 })
  flock.advance(0, beach)
  const [b] = flock.birds
  b.senses = { crowding: () => 0, flush: () => alarms++ }
  const walker = { x: b.x, y: 1.6, z: b.z + 2.4 }
  flock.advance(0.02, walker)
  assert(b.screened && !b.arc && !alarms)
  wall = false
  flock.advance(0.24, walker)
  assert(!b.screened && b.arc && alarms === 1)
})

test('an occupied cap changes the pelican landing; social and direct threats are distinct', () => {
  const flock = createSeabirds(new Scene(), {}, posts, water, false)
  const [b] = flock.birds
  let alarms = 0
  b.senses = { crowding: x => x === caps[0].x ? 1 : 0, flush: () => alarms++ }
  let sleep = 0, watch = 0
  for (let i = 0; i <= 300; i++) {
    flock.step(i / 4, beach, 22)
    if (b.sleep) sleep++
    if (b.state === 'watch') watch++
  }
  assert(sleep && watch && b.site === caps[1])
  b.senses.alarm = 0.8
  flock.step(75.1, beach, 22)
  assert(!b.sleep && b.state === 'watch' && !alarms)
  flock.step(75.2, caps[1], 22)
  assert(b.state === 'launch' && alarms === 1)
})

test('a late obstruction diverts a pelican before braking, even when no other cap is safe', () => {
  const lost = posts.map(p => ({ ...p }))
  const flock = seabirdFlight(lost, water)
  const [b] = flock.birds
  for (let i = 0; i < 140; i++) {
    if (i === 90) for (const post of lost) post.broken = true
    flock.step(i / 10, beach, 12)
  }
  assert(!b.site && !b.events.landings && b.events.passes === 1)
})

test('frigatebird remembers daytime pelican searches and sleeps only during quiet night climbs', () => {
  for (const hour of [15, 22]) {
    const flock = seabirdFlight(posts, water, false)
    const [b, f] = flock.birds
    let sleep = 0, follow = 0, search = 0
    for (let i = 0; i <= 900; i++) {
      flock.step(i / 3, beach, hour)
      if (b.search > 0.32) search++
      if (f.followUntil > i / 3) follow++
      if (!f.sleep) continue
      assert(f.state === 'climb' && f.pitch < 0 && !f.flap)
      sleep++
    }
    if (hour === 15) assert(search && follow && !sleep)
    else assert(!search && !follow && sleep)
  }
})
