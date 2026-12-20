import { sandStart } from '../src/wave-layout.js'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { atmosphere } from '../src/atmosphere.js'
import { flashField, sprayLight } from '../src/bioluminescence.js'
import { Swash } from '../src/swash.js'
import { swellTest } from './swell-fixture.mjs'

test('marine light stays off throughout the day and tracks solar twilight, including midnight', () => {
  const { u, clock } = atmosphere(null)
  const at = (h) => {
    clock(h)
    return u.plankton.value
  }
  for (let i = 360; i <= 1080; i++) assert.equal(at(i / 60), 0)
  for (let i = 0; i <= 120; i++) {
    const h = 18 + i / 60
    assert(Math.abs(at(h) - at(24 - h)) < 1e-10)
    assert(at(h) >= at(h - 1 / 60))
  }
  for (const h of [-0.01, 0, 3, 4, 20, 23.99, 24]) assert.equal(at(h), 1)
  assert(at(18.8) > 0 && at(18.8) < 1)
})

function setup(compact = false) {
  const s = new Swash(compact)
  s.installPool(compact, false)
  const field = flashField(s)
  const { width, data } = s.atlas.image
  const rate = s.w / 96
  const x = 13.5 * rate,
    z = 6 * rate
  function index(dx = 0) {
    return 4 * (sandStart + x + dx + (4 * s.sand.h + 4 + z) * width)
  }
  const sample = (dx) => data[index(dx)]
  function excite(power, velocity = 0) {
    for (let i = 0; i < s.current.length; i += 4) s.current[i] = 128 + velocity * 80
    const c = s.w / 2 + (9 * rate + 2 * z) * s.w
    for (const i of [c, c + 1, c + s.w, c + s.w + 1]) s.current[i * 4 + 2] = power
  }
  function step(t, night = 1) {
    s.last = t
    return field.advance(t, night)
  }
  return { s, field, sample, excite, step }
}

test('a breaking impulse lights up, advects, decays, then clears on a time jump or night reset', () => {
  for (const compact of [false, true]) {
    const { s, field, step, excite, sample } = setup(compact)
    excite(255)
    step(0, 0)
    assert.equal(sample(), 0)
    step(0.05)
    assert.equal(sample(), 255)
    excite(0, 1)
    assert.equal(step(0.1), 0)
    assert(Math.abs(field.advance(0.125, 1) - 0.5) < 0.001)
    assert(sample(1) > 0 && sample(-1) === 0 && sample() < 224)
    for (let i = 3; i <= 15; i++) step(0.05 * i)
    assert(sample() <= 1)
    excite(255)
    step(0.8)
    assert(sample() > 180)
    excite(0)
    step(0.81, 0)
    step(0.87)
    assert.equal(sample(), 0)
    excite(255)
    step(1)
    excite(0)
    step(0.7)
    assert.equal(sample(), 0)
    assert(s.atlas.image.width >= s.sand.w * 3 + s.pool.w * 3)
  }
})

test('a constantly agitated patch dims locally and recovers during a lull', () => {
  const { step, sample, excite } = setup()
  excite(255)
  step(0)
  const start = sample()
  for (let i = 1; i <= 36; i++) step(i * 0.05)
  assert(sample() < 0.6 * start)
  excite(0)
  for (let i = 37; i <= 130; i++) step(i * 0.05)
  assert.equal(sample(), 0)
  excite(255)
  step(6.55)
  assert(sample() > 0.95 * start)
})

swellTest('night response leaves the pool, sand, river, current and filter borders intact', () => {
  const { s, field } = setup()
  const { data, width } = s.atlas.image
  const current = Buffer.from(s.current)
  s.update(18.05, 22)
  const prior = data.slice()
  current.set(s.current)
  field.advance(18.05, 1)
  let changed = 0
  for (let i = 0; i < data.length; i++) {
    if (prior[i] === data[i]) continue
    const x = (i >> 2) % width,
      y = Math.floor((i >> 2) / width)
    assert(x >= sandStart && x < width - s.spring.w)
    assert(y >= 4 * s.sand.h + 4)
    assert(i % 4 < 2)
    changed++
  }
  assert(changed > 0)
  assert(current.equals(s.current))
})

test('spray inherits the flash only during launch from disturbed marine water', () => {
  const spray = { x: -1, z: -2, vy: 0.95, r: 0.00345 }
  const spring = { model: { c: [] }, sample: () => 1 }
  assert(sprayLight(spray, 0.028, 1, spring) > 0.5)
  for (const age of [-0.1, 0, 0.15, 0.5]) assert.equal(sprayLight(spray, age, 1, spring), 0)
  assert.equal(sprayLight(spray, 0.028, 0, spring), 0)
  assert.equal(sprayLight({ ...spray, x: 6, z: 0.1 }, 0.028, 1, spring), 0)
  assert.equal(sprayLight({ ...spray, vy: -0.1 }, 0.028, 1, spring), 0)
})
