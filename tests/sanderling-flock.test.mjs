import assert from 'node:assert/strict'
import test from 'node:test'
import { sanderlingFlock } from '../src/sanderling-flock.js'

const observer = { x: -2, z: 6 }
const sand = { bed: (x, z) => z * 0.1 }

function beach() {
  return {
    left: -4.8, right: 0.2, wet: 0, fresh: 1, back: 0, active: true,
    update() { return this.active },
    reset() {},
    sample(x, z, out) {
      const edge = this.wet, incoming = x < this.front ? 1 : 0
      return Object.assign(out, {
        edge, speed: -this.back, incoming, retreat: this.back,
        hazard: edge + incoming * 0.8, depth: Math.max(0, edge - z) * 0.08,
        fresh: this.fresh,
      })
    },
  }
}

function snapshot({ birds }) {
  return birds.map(({ x, z, travel, yaw, state, events }) => [x, z, travel, yaw, state, { ...events }])
}

test('under the same water samples the six individuals replay at both display rates', () => {
  function run(hz) {
    const shore = beach()
    const flock = sanderlingFlock(shore, sand)
    for (let i = 0; i <= hz * 14; i++) {
      const t = i / hz
      shore.front = t > 3 && t <= 4 ? -2 : -10
      shore.back = t > 4 && t <= 5 ? 0.35 : 0
      shore.wet = t > 4 ? -0.45 : 0
      assert(flock.advance(t, observer))
      assert.equal(flock.advance(t, observer), false)
    }
    assert.equal(flock.birds.length, 6)
    assert(flock.birds.every(b => b.travel > 1 && b.events.pecks > 0))
    assert(flock.birds.some(b => b.events.probes > 0))
    assert(flock.birds.some(b => b.events.finds > 0))
    assert(flock.picked.some(Number.isFinite))
    const result = snapshot(flock)
    flock.advance(0, observer)
    assert(flock.birds.every(b => b.travel === 0 && !b.feed))
    assert(flock.picked.every(v => v === -Infinity))
    return result
  }
  assert.deepEqual(run(30), run(60))
})

test('a local bore interrupts a strike and turns one bird while its neighbor feeds', () => {
  const shore = beach(), flock = sanderlingFlock(shore, sand)
  flock.advance(0, observer)
  const first = flock.birds[0], last = flock.birds[5]
  for (const b of [first, last]) {
    b.z = 0.2
    b.y = sand.bed(b.x, b.z)
    b.feed = { start: 0, duration: 0.3 }
    b.state = 'peck'
  }
  flock.advance(0.1, observer)
  assert(first.probe > 0.9)
  shore.front = first.x + 0.26
  flock.advance(0.15, observer)
  assert.equal(first.events.aborts, 1)
  assert.equal(first.state, 'retreat')
  assert(!first.feed && !first.events.pecks)
  assert.equal(last.events.pecks, 1)
  assert(last.probe > 0.95)
  flock.advance(0.47, observer)
  assert(first.z > 0.41 && !first.probe)
  shore.front = -10
  shore.back = 0.6
  shore.wet = -0.54
  flock.advance(1.06, observer)
  assert(first.vz < -0.3)
})

test('a nearby walker flushes neighbors in stages, with room to land and recover', () => {
  const shore = beach(), flock = sanderlingFlock(shore, sand)
  flock.advance(0, observer)
  const first = flock.birds[0]
  const player = { x: first.x - 0.82, z: first.z }
  for (let i = 1; i <= 3 * 60; i++) {
    flock.advance(i / 60, i < 40 ? player : observer)
    for (const b of flock.birds) {
      if (b.arc) assert(b.y >= sand.bed(b.x, b.z) && !b.feed)
      for (const q of flock.birds)
        if (q !== b) assert(Math.hypot(b.x - q.x, b.y - q.y, b.z - q.z) > 0.16)
    }
  }
  assert.equal(first.events.flights, 1)
  assert(flock.birds.some(q => q.events.flights && q.callAt > first.callAt))
  assert(flock.birds.some(q => !q.events.flights))
  assert(flock.birds.every(b => !b.arc && b.flight === 0 && b.y === sand.bed(b.x, b.z)))
})

test('sleep, returning players and obstructed ground never leave stale or buried birds', () => {
  const shore = beach()
  const flock = sanderlingFlock(shore, { ...sand, blocked: x => x < -4 })
  const player = { x: -1.66, z: 0.3 }
  flock.advance(0, observer)
  shore.active = false
  assert(!flock.advance(0.05, player) && !flock.active)
  shore.active = true
  assert(flock.advance(75, player))
  for (const b of flock.birds) {
    assert(Math.hypot(b.x - player.x, b.z - player.z) > 1.36)
    assert(b.x >= -4 && b.z <= 3.65 && b.travel === 0)
  }
  // The large player wave crosses the ordinary feeding beach. All six
  // must be able to run above the crest and come back to the wet sand.
  shore.wet = 4
  shore.front = 2
  for (let i = 1; i <= 170; i++) flock.advance(75 + i / 60, observer)
  assert(flock.birds.every(b => b.z > 4 && b.z <= 5))
  shore.front = -10
  shore.wet = 0.3
  shore.back = 0.5
  for (let i = 171; i <= 360; i++) flock.advance(75 + i / 60, observer)
  assert(flock.birds.every(b => b.z < 2))
  shore.wet = 5.5
  assert(!flock.advance(95, player) && !flock.active)
})

function strand() {
  const shore = beach()
  shore.roosts = [
    { left: -11.8, right: -8.65, front: 0.45, back: 1.6 },
    { left: 9.1, right: 11.9, front: 0.1, back: 1.15 },
  ]
  return shore
}

test('night roosts keep a lookout, wake on approach and wait for an opening in the surf', () => {
  const shore = strand(), flock = sanderlingFlock(shore, sand)
  const { birds } = flock
  flock.advance(0, observer, 22)
  const roost = flock.goal
  assert(roost && birds.every(b => b.roost === roost))
  let asleep
  for (let i = 1; i <= 120; i++) {
    flock.advance(i / 10, observer, 22)
    assert(birds.some(b => b.sleep === 0))
    asleep = birds.find(b => b.sleep === 1)
    if (!asleep) continue
    assert.equal(asleep.balance, 1)
    const walker = { x: asleep.x, z: asleep.z + 1.3 }
    flock.advance(i / 10 + 0.05, walker, 22)
    assert(asleep.sleep < 1 && asleep.sleep > 0)
    flock.advance(i / 10 + 0.25, walker, 22)
    assert.equal(asleep.sleep, 0)
    assert.equal(asleep.balance, 0)
    break
  }
  assert(asleep && flock.goal !== roost)
  flock.reset()
  shore.front = 10
  for (let i = 0; i <= 800; i++) flock.advance(i / 10, observer, 22)
  assert(birds.every(b => b.roost && b.events.flights === 0))
  shore.front = -10
  for (let i = 801; i <= 870; i++) flock.advance(i / 10, observer, 22)
  assert(birds.every(b => !b.roost && !b.arc))
  assert(birds.some(b => b.events.pecks > 0))
})

test('a purposeful approach clears the fan in stages, then a pursuit dislodges the resting flock', () => {
  const shore = strand(), flock = sanderlingFlock(shore, sand)
  flock.advance(0, observer)
  const walker = { x: -2.3, z: 4.1, vz: -1.7 }
  flock.advance(1 / 60, walker)
  assert.equal(flock.birds.filter(b => b.arc).length, 1)
  const first = flock.goal
  assert(first)
  for (let i = 1; i <= 300; i++) {
    // Even a dusk and dawn between samples cannot erase the scare.
    flock.advance(i / 10, observer, i <= 15 ? 19 : 7)
    if (i < 40) continue
    for (const b of flock.birds) {
      assert.equal(b.roost, first)
      assert.equal(b.state, 'rest')
      assert(b.x >= first.left && b.x <= first.right)
      assert.equal(b.y, sand.bed(b.x, b.z))
      assert.equal(b.events.flights, 1)
      assert.equal(b.events.pecks, 0)
    }
  }
  const intruder = { x: (first.left + first.right) / 2, z: first.back + 1.2 }
  for (let i = 1; i <= 60; i++) flock.advance(30 + i / 10, intruder)
  assert(flock.goal && flock.goal !== first)
  assert(flock.birds.every(b => b.roost === flock.goal && !b.arc))
})

test('an undisturbed flock also leaves to rest, clears the reef and returns to feeding', () => {
  const shore = strand()
  const surface = (x, z) => Math.abs(x + 6.3) < 0.58 || Math.abs(x - 2.5) < 0.58 ? 1.42 : sand.bed(x, z)
  const flock = sanderlingFlock(shore, { ...sand, surface })
  let away = 0, feed = 0
  const visited = new Set()
  for (let i = 0; i <= 1100; i++) {
    flock.advance(i / 10, observer)
    if (flock.birds.every(b => b.roost && !b.arc)) away++
    for (const b of flock.birds) {
      if (b.roost) visited.add(b.roost)
      if (away && b.feed) feed++
      assert(Number.isFinite(b.yaw) && b.y >= surface(b.x, b.z) - 1e-8)
    }
  }
  assert(away > 200 && feed > 0)
  assert.equal(visited.size, 2)
})
