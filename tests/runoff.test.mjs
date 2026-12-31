import test from 'node:test'
import assert from 'node:assert/strict'
import { drainage } from '../tools/rock-drainage.mjs'
import { rockSpray } from '../src/spray.js'
import { ContactHistory } from '../src/rock-contact.js'
import { surveyLayerIndex } from '../src/shore-pages.js'
import { wetAssets } from '../src/wet-assets.js'
import { outlets } from '../src/rock-outlets.js'
import { Swash } from '../src/swash.js'
import { tide } from '../src/surf.js'
import { swellTest } from './swell-fixture.mjs'

test('a rock hollow drains over its lower sill, merging two streams without a cycle', () => {
  function node(x, y, z) {
    return { x, y, z, ny: 1, potential: y, links: [] }
  }
  function link(a, b) {
    const d = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
    a.links.push({ q: b, d })
    b.links.push({ q: a, d })
  }
  const exit = node(0, 0, 0),
    high = node(-0.1, 0.22, 0),
    low = node(0.1, 0.16, 0)
  const pit = node(0, 0.12, 0.1),
    a = node(0.1, 0.31, 0.2),
    b = node(-0.1, 0.27, 0.2)
  link(exit, high)
  link(exit, low)
  link(low, pit)
  link(high, pit)
  link(pit, a)
  link(pit, b)
  const list = drainage([high, exit, pit, a, low, b])
  assert.equal(pit.fill, low.y)
  assert.equal(pit.basin, 1)
  assert.equal(pit.out, low)
  assert.equal(pit.flux, 3)
  assert.equal(low.flux, 4)
  assert.equal(exit.flux, 6)
  for (const p of list)
    if (p.out) {
      assert(p.rank > p.out.rank)
      assert(p.distance > p.out.distance)
      assert(p.fill >= p.out.fill)
    }
})

test('each baked scan supplies distinct outlets with finite paths', () => {
  for (const id of Object.keys(wetAssets)) {
    const paths = outlets[id]
    assert(paths.length > 1)
    for (const [x, y, z, angle, flow, distance] of paths) {
      assert([x, y, z, angle, flow, distance].every(Number.isFinite))
      assert(Math.abs(x) <= 0.5 && Math.abs(z) <= 0.5 && y >= 0)
      assert(flow > 0 && flow <= 1 && distance > 0)
    }
  }
})

test('spray can feed an exposed outlet while a damp stain alone cannot', () => {
  const mouth = { x: 0, y: 0.25, z: 0, dx: 1, dz: 0, flow: 1, shade: 1, phase: 0 }
  const contact = new ContactHistory(48, 36)
  const spray = rockSpray(
    {
      cells: [],
      contact,
      flow: { map: { image: { data: [] } } },
      level: () => 0,
      rocks: { outlets: [mouth], at: () => null },
    },
    false,
  )
  const step = (t) => spray.step(t, mouth, () => {})
  contact.dose[contact.filmIndex(0, 0.25, 0) - 1] = 1
  step(0)
  step(0.1)
  assert.equal(spray.ledges[0].load, 0)
  for (let j = 0; j < 7; j++) contact.splash(0, 0.25, 0, 0.005)
  step(0.2)
  assert(spray.ledges[0].load > 0.05)
  contact.reset()
  for (let j = 3; j < 30; j++) step(j / 10)
  assert(spray.ledges[0].load < 0.01)
  contact.dispose()
})

swellTest('outlets follow the local creek, the blended mouth and the dry bank rather than a cached sea height', () => {
  const s = new Swash(true, true)
  s.flow.bake()
  s.installPool(true)
  const player = { x: 8, z: 18 }
  s.update(1.2, 12, player)
  // A placed rock by the waterfall is outside the coastal grids but
  // submerged by the creek. The same chart has exposed rock above it.
  const lip = { x: 13.4528, y: .44565, z: 20.0547, dx: 1, dz: 0, flow: 1, shade: 1, phase: 0 }
  assert(s.local(lip.x, lip.z).index(lip.x, lip.z) < 0)
  assert(tide(lip.x, lip.z, 1.2) < lip.y && s.level(lip.x, lip.z, 1.2) > lip.y + .021)
  const mouth = { ...lip, x: 5, z: 16.9, y: s.level(5, 16.9, 1.2) }
  assert(s.local(mouth.x, mouth.z).level(mouth.x, mouth.z, 1.2) > mouth.y + .001)
  s.rocks.outlets.push(lip, { ...lip, y: .535 }, mouth)
  const spray = rockSpray(s, true)
  const drops = []
  for (const t of [1.1, 1.2]) spray.step(t, player, d => drops.push(d))
  const [wet, dry, blended] = spray.ledges
  assert(wet.load > .89)
  assert.equal(dry.load, 0)
  assert.equal(blended.load, 0)
  assert.equal(drops.length, 0)
})

test('only exposed mouths drip after a retreat, then exhaust the water or reset', () => {
  const mouth = {
    x: 0.375,
    y: 0.135,
    z: -0.81,
    dx: 0.85,
    dz: Math.sqrt(1 - 0.85 ** 2),
    flow: 1,
    shade: 0.98,
    phase: 0.16,
  }
  let level = 0
  const swash = {
    cells: [],
    flow: { map: { image: { data: [] } } },
    level: () => level,
    rocks: { outlets: [mouth, { ...mouth, x: -1 }], at: (x) => (x < 0 ? [0, 0.24] : null) },
  }
  const spray = rockSpray(swash, false)
  assert.equal(spray.ledges.length, 1)
  const drops = []
  const run = (begin, end) => {
    for (let i = begin; i < end; i++) spray.step(i / 30, { x: 0, z: 0 }, (d) => drops.push(d))
  }
  run(0, 60)
  level = 0.18
  run(60, 90)
  assert.equal(drops.length, 0)
  level = 0.001
  run(90, 160)
  assert(drops.length > 0)
  for (const d of drops) {
    assert(d.vy < 0 && d.vx > 0 && d.vz > 0 && d.y > level)
    assert(Math.hypot(d.x - mouth.x, d.z - mouth.z) < 0.03)
  }
  const count = drops.length
  run(160, 300)
  assert.equal(drops.length, count)
  spray.reset()
  assert.equal(spray.drips, 0)
  assert.equal(spray.ledges[0].load, 0)
  // Replay the same retreat with the receiving water still raised.
  // The offset exit must not borrow the lip's (now low) waterline.
  let checked = 0
  swash.level = x => {
    if (x === mouth.x) return level
    checked++
    return .18
  }
  run(0, 60)
  level = .18
  run(60, 90)
  level = .001
  run(90, 160)
  assert(checked > 0)
  assert.equal(drops.length, count)
})

test('one rock splash coats both wet-film views only inside the shared metre', () => {
  const contact = new ContactHistory(48, 72, 2)
  const y = .25
  const hits = new Set()
  contact.changedDoses = hits
  for (const d of [-.5, -.49, 0, .49, .5]) {
    for (const [x, z] of [[20 + d, 1], [-20 - d, 1], [0, 21 + d], [0, -9.5 - d]]) {
      hits.clear()
      contact.dose.fill(0)
      contact.splash(x, y, z, .01)
      const home = surveyLayerIndex(x, z, 48, 0), wide = surveyLayerIndex(x, z, 48, 1)
      const at = i => 2 * (2 * 48 * 72 + i)
      // The outlet still reads a single owner, never a doubled load.
      assert.equal(contact.filmIndex(x, y, z), at(d <= 0 ? home : wide) + 1)
      assert.equal(hits.size, Math.abs(d) < .5 ? 2 : 1)
      assert.equal(contact.dose[at(home) + 1], d < .5 ? Math.fround(.26) : 0)
      assert.equal(contact.dose[at(wide) + 1], d > -.5 ? Math.fround(.26) : 0)
    }
  }
  // A one-page survey has no outer copy, even past the island seam.
  const old = new ContactHistory(48, 36)
  old.pendingSplashes = []
  old.splash(-20.2, y, 1, .01)
  old.splash(-20.2, 1, 1, .01)
  old.splash(-30, y, 1, .01)
  assert.deepEqual(old.pendingSplashes, [old.filmIndex(-20.2, y, 1) - 1, .26])
})
