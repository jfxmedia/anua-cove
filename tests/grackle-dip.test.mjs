import test from 'node:test'
import assert from 'node:assert/strict'
import { ShoreBird } from '../src/shore-bird.js'
import { fly, planFlight, positionAt } from '../src/grackle-flight.js'

const target = { x: 4, y: 7, z: 0, type: 'branch' }
function perched(habitat = {}) {
  const b = new ShoreBird(
    { bed: () => 0, surface: () => 0, perches: [], range: 24, ...habitat },
    () => -1,
  )
  b.position = { x: -4, y: 7, z: 0 }
  b.site = { ...b.position, type: 'palm' }
  return b
}

test('moving palms launch above the rib, dip below the chord, flare and land on the moving tip', () => {
  const b = perched({
    canopy: { clearance: (x, y) => (Math.abs(x) < 0.3 && y < 7 ? 0.16 : 1) },
  })
  b.site.sample = (t) => ({ x: -4, y: 7 + 0.03 * Math.sin(4 * t), z: 0 })
  const to = {
    ...target,
    type: 'palm',
    sample: (t) => ({ x: 4, y: 7 + 0.04 * Math.sin(3 * t), z: 0.04 * Math.cos(3 * t) }),
  }
  assert(b.launch(to))
  const f = b.flight
  assert(f.sag > 0.25 && f.apertures.length === 1)
  const heights = []
  for (let i = 0; i <= 180; i++) {
    b.age = f.duration * (i / 180)
    const p = positionAt(f, b.age)
    fly(b, f.duration / 180, b.age)
    assert.equal(b.position.x, p.x)
    assert.equal(b.position.z, p.z)
    assert(Math.abs(b.position.y - p.y) <= 0.00401)
    if (Math.abs(p.x) < 0.2) assert.equal(b.bound, 1)
    heights.push(b.position.y)
  }
  assert(Math.max(...heights.slice(0, 55)) > 7.12)
  assert(Math.min(...heights) < 6.78 && Math.min(...heights) > 6.5)
  assert(Math.max(...heights.slice(135)) > 7.12)
  assert.deepEqual(b.position, to.sample(f.duration))
})

test('terrain limits the dip, and a blocked lower path leaves the higher route available', () => {
  const floor = (x) => (Math.abs(x) < 1 ? 6.48 : 0)
  const f = planFlight(perched({ surface: floor }), target)
  assert(f.sag > 0.12 && f.sag < 0.21)
  for (let i = 0; i <= 180; i++) {
    const p = positionAt(f, (f.duration * i) / 180)
    assert(p.y > floor(p.x) + 0.25)
  }
  const wall = (x, y) => Math.abs(x) < 1 && y < 7
  const high = planFlight(perched({ blocked: wall }), target)
  assert(high && !high.sag)
  const canopy = { clearance: (x, y) => (Math.abs(x) < 2 && y < 7.15 ? 0.16 : 1) }
  const above = planFlight(perched({ canopy }), target)
  assert(above && !above.sag && !above.apertures.length)
})

test('the low point must clear both another bird and a visitor under the crossing', () => {
  const f = planFlight(perched(), target)
  const p = positionAt(f, f.push + 0.5 * f.air)
  const b = perched()
  b.peer = { position: p }
  const overPeer = planFlight(b, target)
  assert(overPeer && !overPeer.sag)
  const c = perched()
  c.visitors.push({ ...p, y: 4 })
  const overVisitor = planFlight(c, target)
  assert(overVisitor && !overVisitor.sag)
})

test('a short clear crossing only dips a few centimetres before climbing back', () => {
  const f = planFlight(perched(), { ...target, x: -0.8 })
  const mid = positionAt(f, f.push + 0.5 * f.air)
  assert(mid.y < 6.99 && mid.y > 6.94)
})

test('hops, steep climbs, diversions and landings on sand keep their powered arcs', () => {
  for (const to of [{ x: -2 }, { y: 10 }, { type: 'sand' }]) {
    const f = planFlight(perched(), { ...target, ...to })
    assert(f && !f.sag)
  }
  const redirect = planFlight(perched(), target, null, true)
  assert(redirect && !redirect.sag)
})
