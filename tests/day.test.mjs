import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as T from 'three'
import { islandClock, formatTime, isNight, cycleMs, hourMs } from '../src/day.js'
import { atmosphere } from '../src/atmosphere.js'
import { sunShadows } from '../src/shadows.js'
import { dryingRate } from '../src/swash.js'

test('three wall hours of daylight and three of night, independent of frame cadence', () => {
  const now = 1777000000000
  const c = islandClock(now)
  assert.equal(formatTime(c.read(now)), '08:30')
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
test('game launches return to 08:30 after a late night unless the link specifies a valid hour', () => {
  const now = 1777000000000
  const game = islandClock(now)
  game.set(23.75, now)
  const later = now + hourMs
  assert.equal(game.read(later), 0.75)
  for (const requested of [null, '', ' ', 'bad', '-1', '25']) {
    assert.equal(islandClock(later, requested).read(later), 8.5)
  }
  assert.equal(islandClock(later, '12').read(later), 12)
  assert.equal(islandClock(later, '9.7').read(later), 9.7)
  assert.equal(islandClock(later, '0').read(later), 0)
})
test('a new island clock ignores the previous visit, including study links and slider changes', () => {
  const now = 1777000000000
  const visit = islandClock(now, '9.7')
  visit.set(17.75, now)
  assert.equal(formatTime(visit.read(now)), '17:45')
  assert.equal(formatTime(islandClock(now).read(now)), '08:30')
  assert.equal(islandClock(now, '24').read(now), 0)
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
  const fixed = new T.Matrix4(), moving = new T.Matrix4()
  const renderer = {
    setRenderTarget() {},
    render(scene, camera) {
      const matrix = camera.layers.isEnabled(1) ? fixed : moving
      matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    },
  }
  const vis = { prepare() {} }
  let prev, stamp
  for (let i = 0; i < 240; i++) {
    const h = 9.7 + i / (60 * 900)
    clock(h)
    const before = maps.passes.static
    maps.render(renderer, h, vis)
    if (prev) assert(!u.lightVP.value.equals(prev))
    if (before === maps.passes.static) assert(u.fixedVP.value.equals(stamp))
    else if (stamp) assert(!u.fixedVP.value.equals(stamp))
    assert(u.fixedVP.value.equals(fixed))
    assert(u.lightVP.value.equals(moving))
    prev = u.lightVP.value.clone()
    stamp = u.fixedVP.value.clone()
  }
  assert.equal(maps.passes.moving, 240)
  assert(maps.passes.static >= 2 && maps.passes.static < 8)
  const before = maps.passes.static
  clock(0)
  maps.render(renderer, 0, vis)
  assert.equal(maps.passes.static, before + 1)
  assert(u.fixedVP.value.equals(fixed))
  assert(u.lightVP.value.equals(moving))
  maps.dispose()
  u.twilightMap.value.dispose()
})

test('loading and paused time stay excluded for default and explicit starts', () => {
  const now = 1700000000000
  for (const requested of [null, '16']) {
    const clock = islandClock(now, requested)
    const first = clock.read(now)
    const ready = now + 45000
    clock.resume(first, ready)
    assert.equal(clock.read(ready), first)
    const stopped = clock.read(ready + 30000)
    clock.resume(stopped, now + hourMs)
    assert.equal(clock.read(now + hourMs), stopped)
    assert.equal(clock.read(now + 2 * hourMs), stopped + 1)
  }
})

test('walking across the old shadow boundaries keeps the texel grid and fixed guard intact', () => {
  const { u, clock } = atmosphere(null)
  clock(9.7)
  const maps = sunShadows(new T.Scene(), u, false)
  const renderer = { render() {}, setRenderTarget() {} }
  const vis = { prepare() {} }
  let previous
  for (let i = 0; i <= 400; i++) {
    const player = { x: i * 0.033, z: 7 + i * 0.052 }
    maps.render(renderer, 9.7, vis, player)
    const p = new T.Vector3(player.x, 2, player.z)
    const fixed = p.clone().applyMatrix4(u.fixedVP.value)
    const current = p.applyMatrix4(u.lightVP.value)
    for (const axis of ['x', 'y']) {
      assert(Math.abs(fixed[axis]) < 0.08)
      assert(Math.abs(current[axis]) <= u.texel.value + 1e-8)
    }
    const origin = new T.Vector3().applyMatrix4(u.lightVP.value)
    if (previous) {
      for (const axis of ['x', 'y']) {
        const shift = (origin[axis] - previous[axis]) / (2 * u.texel.value)
        assert(Math.abs(shift - Math.round(shift)) < 1e-7)
        assert(Math.abs(shift) < 6)
      }
    }
    previous = origin
  }
  assert(maps.passes.static < 20)
  maps.dispose()
  u.twilightMap.value.dispose()
})
