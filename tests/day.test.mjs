import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as T from 'three'
import { islandClock, formatTime, isNight, cycleMs, hourMs, referenceHour } from '../src/day.js'
import { atmosphere } from '../src/atmosphere.js'
import { sunShadows } from '../src/shadows.js'
import { dryingRate } from '../src/swash.js'

test('three wall hours of daylight and three of night, independent of frame cadence', () => {
  const now = 1777000000000
  const c = islandClock(now, null)
  assert.equal(formatTime(c.read(now)), '12:00')
  c.set(6, now)
  assert.equal(cycleMs, 21600000)
  assert.equal(c.read(now + 15 * 60000), 7)
  for (let i = 0; i < 24 * 60; i++) {
    const h = c.read(now + i * 15000)
    assert.equal(isNight(h), i >= 720)
    assert.equal(c.read(now + cycleMs * 44 + i * 15000), h)
  }
  assert.equal(formatTime(c.read(now + 3 * 3600000 - 1)), '17:59')
  assert.equal(formatTime(c.read(now + 3 * 3600000)), '18:00')
  assert.equal(formatTime(c.read(now + 4.5 * 3600000 - 1)), '23:59')
  assert.equal(formatTime(c.read(now + 4.5 * 3600000)), '00:00')
  assert.equal(formatTime(c.read(now + 6 * 3600000)), '06:00')
})
test('game launches return to noon after a late night unless the link specifies a valid hour', () => {
  const now = 1777000000000
  const game = islandClock(now, null)
  game.set(23.75, now)
  const later = now + hourMs
  assert.equal(game.read(later), 0.75)
  for (const requested of [null, '', ' ', 'bad', '-1', '25']) {
    assert.equal(islandClock(later, null, requested).read(later), 12)
  }
  assert.equal(islandClock(later, null, '9.7').read(later), 9.7)
  assert.equal(islandClock(later, null, '0').read(later), 0)
})
test('study pages keep their morning start and a saved clock across midnight', () => {
  const now = 1777000000000,
    memory = new Map()
  const storage = { getItem: (k) => memory.get(k), setItem: (k, v) => memory.set(k, v) }
  const c = islandClock(now, storage, null, referenceHour)
  assert.equal(formatTime(c.read(now)), '09:42')
  c.set(23.75, now)
  assert.equal(islandClock(now + hourMs, storage).read(now + hourMs), 0.75)
  assert.equal(islandClock(now, storage, '0').read(now), 0)
  assert.equal(islandClock(now, storage, 'bad').read(now), 23.75)
  assert.equal(islandClock(now, storage, '24').read(now), 0)
  const denied = {
    getItem() {
      throw Error()
    },
    setItem() {
      throw Error()
    },
  }
  assert.equal(islandClock(now, denied, null, referenceHour).read(now + hourMs), 10.7)
})
test('one continuous solar arc, a moon opposite the sun, calm twilight handover and no midnight flicker', () => {
  const { u, clock } = atmosphere(null)
  let prev
  for (let i = 0; i <= 24 * 120; i++) {
    const h = i / 120
    clock(h)
    const values = [
      u.air.value,
      u.humidity.value,
      u.warm.value,
      u.darkness.value,
      ...u.ambient.value.toArray(),
      ...u.horizon.value.toArray(),
      ...u.direct.value.toArray(),
    ]
    assert(values.every((k) => Number.isFinite(k) && k >= 0))
    assert(Math.abs(u.sun.value.length() - 1) < 1e-9)
    assert(u.sun.value.y >= 0)
    assert(Math.abs(u.solar.value.dot(u.sun.value) - (isNight(h) ? -1 : 1)) < 1e-8)
    if (prev) assert(u.solar.value.distanceTo(prev) < 0.005)
    prev = u.solar.value.clone()
  }
  for (const h of [0, 6, 18, 24]) {
    const sample = (t) => {
      clock(t)
      return [
        u.humidity.value,
        u.air.value,
        ...u.solar.value.toArray(),
        ...u.direct.value.toArray(),
        ...u.ambient.value.toArray(),
        ...u.horizon.value.toArray(),
      ]
    }
    const a = sample(h - 1e-6),
      b = sample(h + 1e-6)
    assert(a.every((v, i) => Math.abs(v - b[i]) < 0.0001))
  }
  clock(0)
  assert(u.direct.value.b > u.direct.value.r)
  assert(u.direct.value.b < 0.16 && u.direct.value.b > 0.06)
  assert(dryingRate(12) > dryingRate(0))
  clock(6)
  assert.equal(u.direct.value.r, 0)
  assert.equal(u.twilightMap.value.image.data.length, 24 * 16 * 33 * 4)
  u.twilightMap.value.dispose()
})
test('the sun and moving shadow matrix advance on every frame with a stable fixed-depth cache', () => {
  const { clock, u } = atmosphere(null)
  const maps = sunShadows(new T.Scene(), u, false)
  const renderer = { render() {}, setRenderTarget() {} }
  const vis = { prepare() {} }
  let prev, stamp
  for (let i = 0; i < 240; i++) {
    const h = 9.7 + i / (60 * 900)
    clock(h)
    const before = maps.passes.static
    maps.render(renderer, h, vis)
    if (prev) assert(!u.lightVP.value.equals(prev))
    if (before === maps.passes.static) assert(u.fixedVP.value.equals(stamp))
    else assert(u.fixedVP.value.equals(u.lightVP.value))
    prev = u.lightVP.value.clone()
    stamp = u.fixedVP.value.clone()
  }
  assert.equal(maps.passes.moving, 240)
  assert(maps.passes.static >= 2 && maps.passes.static < 8)
  const before = maps.passes.static
  clock(0)
  maps.render(renderer, 0, vis)
  assert.equal(maps.passes.static, before + 1)
  assert(u.fixedVP.value.equals(u.lightVP.value))
  maps.dispose()
  u.twilightMap.value.dispose()
})

test('paused time stays excluded on resume without saving temporary starts', () => {
  const now = 1700000000000
  let saved
  const storage = { getItem: () => saved, setItem: (_, value) => (saved = value) }
  const clock = islandClock(now, storage)
  const stopped = clock.read(now + 30000)
  clock.resume(stopped, now + 900000)
  assert.equal(islandClock(now, storage).read(now + 900000), stopped)
  const temp = islandClock(now, storage, '16')
  temp.resume(16, now + 360000)
  assert.equal(temp.read(now + 360000), 16)
  assert.equal(islandClock(now, storage).read(now + 900000), stopped)
})
