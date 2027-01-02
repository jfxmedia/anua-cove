import test from 'node:test'
import assert from 'node:assert/strict'
import { sanderlingFlock } from '../src/sanderling-flock.js'
import { flush } from '../src/sanderling-flight.js'

const far = { x: 10, y: 1.62, z: 8 }
function beach() {
  const shore = {
    left: -4.8, right: 0.2, update: () => true, reset() {},
    sample(x, z, out) {
      return Object.assign(out, { hazard: 0, depth: 0, edge: 0, speed: 0, incoming: 0, retreat: 0, fresh: 1 })
    },
  }
  const flock = sanderlingFlock(shore, { bed: () => 0 })
  flock.advance(0, far)
  const b = flock.birds[0]
  return { flock, b, launch: player => flush(b, flock, shore, player, 0, true) }
}

function intercept(f) {
  return { x: (f.x + f.fromX) / 2, y: 1.62, z: (f.z + f.fromZ) / 2 - f.sweep }
}

function track({ flock, b }, visitor) {
  let nearest = Infinity
  const serial = b.events.flights
  for (let i = 1; i < 240 && b.arc; i++) {
    const t = i / 60
    const player = visitor(t)
    const { x, y, z, wingPhase } = b
    flock.advance(t, player)
    if (b.y < player.y + 0.4)
      nearest = Math.min(nearest, Math.hypot(b.x - player.x, b.z - player.z))
    assert(Math.hypot(b.x - x, b.z - z, b.y - y) < 0.24)
    assert(b.wingPhase > wingPhase)
    assert.equal(b.events.flights, serial)
    assert.equal(b.callAt, 0)
  }
  assert(!b.arc && !b.flight && b.y === 0)
  assert(nearest > 0.68, 'Closest low pass ' + nearest)
}

test('a walker entering the middle of a low flight forces a diversion, a high pass stays clear', () => {
  const s = beach()
  assert(s.launch(far))
  const walker = intercept(s.b.arc)
  track(s, t => t < 0.12 ? far : walker)
  const clear = beach()
  assert(clear.launch(far))
  const arc = clear.b.arc
  track(clear, () => ({ ...walker, y: -1 }))
  assert.equal(clear.b.x, arc.x)
})

test('a late walker on the landing patch keeps the bird in flight until there is dry room', () => {
  const s = beach()
  assert(s.launch(far))
  const { x, z } = s.b.arc
  track(s, t => t < 0.5 ? far : { x, y: 1.62, z })
  assert(Math.hypot(s.b.x - x, s.b.z - z) > 1.6)
})

test('an occupied crossing is checked at launch, including the offshore bend', () => {
  const s = beach()
  s.flock.goal = { left: 5, right: 6, front: 0.6, back: 1 }
  const player = { x: 0.6, y: 1.62, z: -1.22 }
  assert(s.launch(player))
  assert(s.b.arc.lift > 2.2)
  track(s, () => player)
  assert.equal(s.b.roost, s.flock.goal)
})

test('a walker crossing the path during flight is avoided before reaching the bird', () => {
  const s = beach()
  assert(s.launch(far))
  const walker = intercept(s.b.arc)
  track(s, t => ({ ...walker, z: walker.z + 2.4 * (t - 0.5), vz: 2.4 }))
})

test('when the beach is blocked the bird goes around until a patch clears', () => {
  const s = beach()
  assert(s.launch(far))
  const { x, z } = s.b.arc
  const clear = s.flock.clear
  track(s, t => {
    if (t < 0.5) return far
    s.flock.clear = t < 1.2 ? () => false : clear
    return { x, y: 1.62, z }
  })
  assert(Math.hypot(s.b.x - x, s.b.z - z) > 1.6)
})

test('a bird directly above a walker checks shoulder clearance on the way down', () => {
  const s = beach()
  assert(s.launch(far))
  const arc = s.b.arc
  arc.lift = 2.24
  let walker
  track(s, t => {
    if (t <= 0.5) return far
    if (!walker) {
      assert(s.b.y > 2.17)
      walker = { x: s.b.x, y: 1.62, z: s.b.z }
    } else assert.notEqual(s.b.arc, arc)
    return walker
  })
})
