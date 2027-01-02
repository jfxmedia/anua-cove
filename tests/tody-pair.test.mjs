import test from 'node:test'
import assert from 'node:assert/strict'
import { Scene } from 'three'
import { motionTag } from '../gpu/motion-inputs.js'
import { todyPair } from '../src/tody-pair.js'
import { createTodies } from '../src/todies.js'
import { gap, trajectory } from '../src/tody-flight.js'
import { crossesPlayer } from '../src/bird-clearance.js'
import { birdSenses } from '../src/bird-senses.js'
import { BrushField } from '../src/brush.js'
import { rosettes } from '../src/understory.js'
import { land } from '../src/coast.js'

const dt = 1 / 60
const far = { x: -8, y: 1.62, z: 1 }
const ground = { surface: () => 0 }
function shrubs() {
  return Array.from({ length: 42 }, (_, i) => {
    const plant = Math.floor(i / 3)
    const high = plant >= 9
    const p = { x: (plant % 3) * 1.4 + 5 + (i % 3) * 0.16, y: high ? 2.4 : 1.2,
      z: 14.55 + Math.floor(plant / 3) * 1.25, yaw: 0, slope: 0, radius: 0.004,
      kind: high ? 'vine' : 'leaf', plant, cover: high ? 0.95 : 0.18 }
    p.sample = t => ({ ...p, x: p.x + 0.012 * Math.sin(t * 4), y: p.y + 0.02 * Math.sin(t * 7) })
    return p
  })
}

test('a pair searches multiple plants, hops with folded wings and never shares a landing', () => {
  for (const seed of [1, 28417]) {
    const pair = todyPair(shrubs(), ground, undefined, seed)
    const states = new Set(), seen = new Set()
    let flick = false
    for (let i = 0; i < 60 * 45; i++) {
      const t = i * dt
      pair.step(t, dt, far, 8.5)
      const [a, c] = pair.birds
      assert.notEqual(a.flight?.to ?? a.site, c.flight?.to ?? c.site)
      for (const b of pair.birds) {
        assert(Number.isFinite(b.yaw + b.pitch + b.look + b.nod + b.wag + b.open))
        states.add(b.state)
        seen.add(b.site.plant)
        if (b.state === 'hop') {
          assert.equal(b.flight.to.plant, b.site.plant)
          assert(b.open <= 0.32 && b.flight.length < 0.39)
        } else if (b.state !== 'fly') {
          assert(gap(b, b.site.sample(t)) < 1e-8)
          if (Math.abs(b.wag) > 0.7) flick = true
        }
      }
    }
    assert(flick && seen.size >= 4)
    assert.deepEqual(states, new Set(['watch', 'hop', 'fly', 'feed']))
  }
})

test('a visible approach flushes into cover, an occluded walker does not, and the mate hears', () => {
  for (const hidden of [true, false]) {
    const h = { ...ground, crossesLeaf: (a, b) => hidden && b.z < 14 }
    const pair = todyPair(shrubs(), h)
    const u = { forestWeather: { value: { y: 0, z: 0.15, w: 0 } }, solar: { value: { y: 1 } } }
    const senses = birdSenses({ pair }, u, () => false)
    const [a, b] = pair.birds
    const player = { x: a.x, y: a.y, z: a.z - 3.9, vz: 1.8 }
    senses.step(0)
    pair.step(0, dt, player, 8)
    if (hidden) {
      assert(!a.flight && !b.flight)
      continue
    }
    assert.equal(a.state, 'fly')
    assert.equal(a.flight.to.kind, 'vine')
    assert(gap(a.flight.to, player) > gap(a, player))
    senses.step(0.1)
    assert(b.senses.warning && b.senses.alarm > 0.7)
    for (let i = 1; i < 60 * 6; i++) {
      senses.step(i * dt)
      pair.step(i * dt, dt, far, 10)
    }
    assert(!b.senses.warning && !b.senses.alarm)
    assert(!a.escape && !b.escape)
  }
})

test('a walker entering the air corridor forces a diversion before the next step', () => {
  const pair = todyPair(shrubs(), ground)
  const [b, mate] = pair.birds
  const to = { ...b.site, x: b.x, y: b.y, z: b.z + 4, sample: undefined }
  const f = b.flight = trajectory(b, to, 0, false, false)
  b.state = 'fly'
  mate.next = 5
  const player = { x: b.x, y: b.y + 0.45, z: b.z + 1.95 }
  let landed = false
  for (let i = 1; i < 150; i++) {
    const last = { x: b.x, y: b.y, z: b.z }
    pair.step(i * dt, dt, player, 8)
    if (i === 1) assert.notEqual(b.flight, f)
    assert(!crossesPlayer(last, b, player))
    assert(gap(last, b) < 0.16)
    if (b.state === 'watch') landed = true
  }
  assert(landed)
})

test('real stream plants animate at matching 30 and 60 Hz, sleep at night and wake on return', () => {
  const world = new Scene()
  const env = { brush: new BrushField(), swash: { brush() {} }, material() {},
    add: geometry => ({ geometry, userData: {} }) }
  rosettes(env, [])
  const pair = createTodies(world, {}, env, { surface: land }, { level: () => 0.25 })
  assert.equal(pair.birds.length, 2)
  const snapshot = () => pair.birds.map(b => [b.state, b.x, b.y, b.z, b.phase, b.look])
  function replay(hz) {
    pair.reset()
    for (let i = 0; i <= hz * 12; i++) pair.step(i / hz, far, 8.5)
    return snapshot()
  }
  const first = replay(30)
  assert.deepEqual(replay(60), first)
  pair.step(12, far, 8.5)
  assert.deepEqual(snapshot(), first)
  assert(world.children.some(m => m.visible))
  for (const m of world.children) {
    assert.equal(motionTag(m), 0)
    assert(m.instanceMatrix.array.every(Number.isFinite))
    assert(m.instanceColor.array.every(Number.isFinite))
  }
  pair.step(13, { ...far, x: 120 }, 9)
  assert(!pair.active && world.children.every(m => !m.visible))
  pair.step(20, far, 23)
  assert(pair.birds.every(b => b.state === 'sleep' && b.blink === 1 && !b.voice))
  pair.step(20.1, far, 7)
  assert(pair.birds.every(b => b.state === 'watch'))
  assert.equal(todyPair([], ground).birds.length, 0)
})

test('a closing gap keeps the feet tucked and the bird finds a new route when the leaves part', () => {
  let closed = false
  const h = { ...ground, crossesLeaf: () => closed }
  const pair = todyPair(shrubs(), h)
  const [b] = pair.birds
  const to = { ...b.site, z: b.z + 4, sample: undefined }
  b.flight = trajectory(b, to, 0, false, false)
  b.state = 'fly'
  b.air = b.open = 1
  const uphill = { ...far, y: 40 }
  closed = true
  for (let i = 1; i <= 35; i++) pair.step(i * dt, dt, uphill, 8)
  assert(b.escape && b.attempts >= 2)
  assert(b.y < 3)
  closed = false
  for (let i = 36; i <= 47; i++) pair.step(i * dt, dt, uphill, 8)
  assert(b.flight && b.air > 0.95 && b.open > 0.95)
  for (let i = 48; i <= 160; i++) pair.step(i * dt, dt, uphill, 8)
  assert(!b.escape && b.landed > 0)
})
