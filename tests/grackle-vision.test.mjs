import test from 'node:test'
import assert from 'node:assert/strict'
import { Scene } from 'three'
import { canopyIndex } from '../src/grackle-canopy.js'
import { canSee, observeWalker } from '../src/grackle-sight.js'
import { positionAt } from '../src/grackle-flight.js'
import { closeWings, threadCanopy } from '../src/grackle-gaps.js'
import { createShoreBird } from '../src/grackle.js'
import { ShoreBird } from '../src/shore-bird.js'

const base = {
  bed: () => 0,
  surface: () => 0,
  blocked: () => false,
  clearGround: () => true,
  perches: [],
  range: 24,
}
const dry = () => -1
const far = { x: 35, z: 40, y: 2 }
function rib(x, z, radius = 0.02) {
  return { a: { x, y: -3, z }, b: { x, y: 7, z }, radius, kind: 'wood' }
}
function bird(parts = []) {
  const b = new ShoreBird({ ...base, canopy: canopyIndex(parts) }, dry)
  b.position = { x: 0, y: 0, z: 0 }
  b.yaw = 0
  return b
}

test('gaze opens the rear blind area while a leaf, blink and sleep close the sightline', () => {
  const b = bird()
  const target = { x: 0, y: 0.1, z: -4 }
  assert(!canSee(b, target, 0))
  b.headYaw = 0.9
  assert(canSee(b, target, 0))
  b.blink = 1
  assert(!canSee(b, target, 0))
  b.blink = 0
  b.sleep = 0.8
  assert(!canSee(b, target, 0))
  b.sleep = 0
  b.habitat.canopy = canopyIndex([
    { a: { x: -2, y: -2, z: -2 }, b: { x: 2, y: -2, z: -2 }, c: { x: 0, y: 2, z: -2 }, kind: 'leaf' },
  ])
  assert(!canSee(b, target, 0))
})

test('an occluded walker leaves a short prediction that cannot track a hidden turn', () => {
  const b = bird()
  const p = { x: 0, y: 1.65, z: 6, vx: 0, vz: -2 }
  assert.equal(observeWalker(b, p, 0), p)
  b.habitat.canopy = canopyIndex([rib(0, 2, 1.1)])
  const hidden = { ...p, x: 1, z: 4, vx: 2, vz: 0 }
  const guess = observeWalker(b, hidden, 0.5)
  assert.equal(guess.x, 0)
  assert.equal(guess.z, 5)
  assert(!b.seesPlayer)
  assert(observeWalker(b, hidden, 2).x > 100)
  assert.equal(observeWalker(b, { ...p, z: 1 }, 2.1).z, 1)
})

test('flight finds a side opening around a central branch and refuses a solid curtain', () => {
  const b = bird([rib(0, 4, 0.16)])
  const to = { x: 0, y: 0, z: 8, type: 'sand' }
  const f = {
    from: { ...b.position },
    to,
    a: { x: 0, z: 2 },
    b: { x: 0, z: 6 },
    start: 0,
    push: 0.1,
    air: 1.4,
    duration: 1.5,
    rise: 0.62,
    cycles: [],
  }
  assert(threadCanopy(f, b.habitat, positionAt))
  assert(f.gaps?.length)
  for (let i = 0; i <= 250; i++) {
    const p = positionAt(f, 0.1 + (1.4 * i) / 250)
    assert(Math.hypot(p.x, p.z - 4) > 0.24)
  }
  const a = { x: -15, y: -5, z: 4 },
    c = { x: 15, y: 20, z: 4 }
  b.habitat.canopy = canopyIndex([
    { a, b: { x: 15, y: -5, z: 4 }, c },
    { a, b: { x: -15, y: 20, z: 4 }, c },
  ])
  assert(!b.launch(to, far))
  assert.equal(b.state, 'scan')
})

test('a gap narrower than the stroke makes both wings fold before entry and reopen on exit', () => {
  const b = bird([rib(-0.175, 4), rib(0.175, 4)])
  const f = {
    from: b.position,
    to: { x: 0, y: 0, z: 8 },
    a: { x: 0, z: 2 },
    b: { x: 0, z: 6 },
    start: 0,
    push: 0.1,
    air: 1.4,
    duration: 1.5,
    rise: 0.6,
    cycles: [],
  }
  assert(threadCanopy(f, b.habitat, positionAt))
  assert.equal(f.apertures.length, 1)
  const [[entry, exit]] = f.apertures
  assert(closeWings(f, entry - 0.07) > 0.2)
  assert.equal(closeWings(f, entry), 1)
  assert.equal(closeWings(f, exit), 1)
  assert.equal(closeWings(f, exit + 0.18), 0)
})

test('two residents share crop and ground stock, keep separate memory and replay in lockstep', () => {
  const palms = [-8, -1, 7].map((x, i) => ({
    x,
    y: 7 + i,
    z: 8,
    type: 'palm',
    crown: { x, y: 7 + i, z: 10 },
    slope: 0,
    yaw: 0,
  }))
  const create = (pair) =>
    createShoreBird(new Scene(), {}, [], palms, { level: dry }, [], [rib(-12, 8)], pair)
  const solo = create(false),
    a = create(true),
    b = create(true)
  assert.equal(solo.peer, null)
  assert.equal(a.brain.ripeAt, a.peer.ripeAt)
  assert.equal(a.brain.stock, a.peer.stock)
  assert.notEqual(a.brain.food, a.peer.food)
  const start = { ...a.peer.position }
  assert.notDeepEqual(start, a.brain.position)
  for (let i = 0; i <= 1800; i++) {
    a.step(i / 60, far, 8.5)
    if (i % 2 === 0) {
      b.step(i / 60, far, 8.5)
      assert.deepEqual(a.brain.position, b.brain.position)
      assert.deepEqual(a.peer.position, b.peer.position)
      const p = a.brain.position,
        q = a.peer.position
      assert(Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z) > 0.35)
    }
  }
  assert(a.brain.events.landings > 0 && a.peer.events.landings > 0)
  a.step(0, far, 8.5)
  assert.deepEqual(a.peer.position, start)
  assert.equal(a.brain.stock.size, 0)
  a.reset()
  a.step(0, far, 1)
  assert.equal(a.brain.sleep, 1)
  assert.equal(a.peer.sleep, 1)
  assert.notEqual(a.brain.site, a.peer.site)
})

test('a branch moving into the chosen line after launch changes the remaining turn', () => {
  const b = bird()
  b.advance(0, far)
  assert(b.launch({ x: 0, z: 10, y: 0, type: 'sand' }, far))
  const initial = b.flight
  const crossing = positionAt(initial, initial.duration * 0.57)
  let closest = Infinity,
    adjusted = false
  for (let i = 1; i <= 160 && b.flight; i++) {
    if (i === 20) b.habitat.canopy = canopyIndex([rib(crossing.x, crossing.z, 0.07)])
    const previous = { ...b.position }
    b.advance(i / 60, far)
    const p = b.position
    closest = Math.min(closest, Math.hypot(p.x - crossing.x, p.z - crossing.z))
    assert(Math.hypot(p.x - previous.x, p.y - previous.y, p.z - previous.z) < 0.23)
    if (b.flight?.gaps?.length) adjusted = true
  }
  assert(adjusted && closest > 0.15)
  assert.equal(b.events.ground, 1)
})

test('a narrowing that only threatens wing tips triggers a fold while airborne', () => {
  const b = bird()
  b.advance(0, far)
  assert(b.launch({ x: 0, z: 10, y: 0, type: 'sand' }, far))
  const f = b.flight
  const at = f.duration * 0.62
  const mid = positionAt(f, at),
    next = positionAt(f, at + 0.001)
  const dir = Math.atan2(next.x - mid.x, next.z - mid.z)
  const ribs = [-1, 1].map((s) =>
    rib(mid.x + s * 0.176 * Math.cos(dir), mid.z - s * 0.176 * Math.sin(dir)),
  )
  let folded = false
  for (let i = 1; i <= 160 && b.flight; i++) {
    if (i === 20) b.habitat.canopy = canopyIndex(ribs)
    b.advance(i / 60, far)
    if (Math.abs(b.age - at) < 0.012 && b.bound > 0.95) folded = true
  }
  assert(folded)
  assert.equal(b.events.diversions, 0)
  assert.equal(b.events.ground, 1)
})

test('a fruit sighting persists behind cover until the bird sees the empty cluster', () => {
  const b = bird()
  const site = { x: 0, y: 0, z: 3, yaw: 0, fruit: {}, type: 'branch' }
  b.habitat.perches = [site]
  b.advance(0, far)
  b.advance(0.1, far)
  assert(b.crop.get(site).ripe)
  b.habitat.canopy = canopyIndex([rib(0, 2, 0.5)])
  b.ripeAt.set(site, 67)
  b.advance(0.4, far)
  b.advance(0.6, far)
  assert(b.crop.get(site).ripe)
  b.habitat.canopy = canopyIndex([])
  b.advance(0.9, far)
  assert.equal(b.crop.get(site).ripe, false)
})

test('an opaque blade hides the inland approach until a gap opens', () => {
  const b = bird([rib(0, 2, 1)])
  b.habitat.perches = [{ x: 6, y: 6, z: 0, type: 'palm' }]
  const walker = { x: 0, y: 1.6, z: 4, vx: 0, vz: -2.5 }
  b.advance(0, walker)
  b.advance(0.3, walker)
  assert.equal(b.events.flee, 0)
  assert(!b.seesPlayer)
  b.habitat.canopy = canopyIndex([])
  b.advance(0.6, walker)
  assert(b.seesPlayer)
  assert.equal(b.events.flee, 1)
})

test('a high palm arrival clears the supporting rib from above and keeps wings tucked on contact', () => {
  const crown = { x: 0, y: 7, z: 9 },
    frond = 1
  const b = bird([{ crown, frond, a: { x: -1, y: 7, z: 8 }, b: { x: 1, y: 7, z: 8 }, radius: 0.012 }])
  const site = { x: 0, y: 7.012, z: 8, type: 'palm', crown, frond, slope: 0, yaw: 0 }
  b.advance(0, far)
  assert(b.launch(site, far))
  for (let i = 1; i <= 240 && b.flight; i++) {
    b.advance(i / 60, far)
    const { x, y, z } = b.position
    assert(b.habitat.canopy.clearance(x, y + 0.09, z, i / 60) > 0.064)
    if (Math.abs(z - site.z) < 0.06) assert(y > site.y - 0.02)
  }
  assert.equal(b.site, site)
  assert.equal(b.landingFold, 1)
})
