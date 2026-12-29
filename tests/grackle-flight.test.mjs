import test from 'node:test'
import assert from 'node:assert/strict'
import { ShoreBird } from '../src/shore-bird.js'
import { angle, inCove } from '../src/grackle-flight.js'
import { inRange, rangeRadius } from '../src/grackle-range.js'

const far = { x: 45, z: 45 }
const from = { x: -19, y: 7, z: 2 }
const to = { x: 15, y: 7, z: 2, type: 'palm' }
function launchPoint(habitat = {}, start = from) {
  const b = new ShoreBird(
    { bed: () => 0, surface: () => 0, perches: [], range: rangeRadius, ...habitat },
    () => -1,
  )
  b.advance(0, far)
  b.position = { ...start }
  b.site = { ...start, type: 'palm' }
  return b
}

test('a lateral crossing gains height under power, crests folded and recovers repeatedly', () => {
  const b = launchPoint()
  assert(b.launch(to))
  let crests = 0,
    recoveries = 0,
    fast = 0
  let low = Infinity,
    high = -Infinity
  for (let i = 1; b.flight && i <= 360; i++) {
    const { y } = b.position
    const { yaw, phase, bound } = b
    b.advance(i / 60, far)
    const vy = (b.position.y - y) * 60
    assert(Math.abs(vy) < 2.5 && b.speed < 11)
    if (b.speed > 6) {
      fast++
      assert(Math.abs(angle(yaw, b.yaw)) < 0.025)
    }
    if (b.bound === 1) assert(b.phase - phase < 0.08)
    if (bound < 0.6 && b.bound >= 0.6) {
      if (high - low > 0.07 && y - low > 0.05 && vy > 0) recoveries++
      high = y
    }
    if (b.bound >= 0.6) high = Math.max(high, b.position.y)
    if (bound >= 0.6 && b.bound < 0.6) {
      if (vy < 0) crests++
      low = y
    }
    if (b.bound < 0.6) low = Math.min(low, b.position.y)
  }
  assert(crests >= 4 && recoveries >= 3 && fast > 150)
  assert.equal(b.site, to)
  assert.equal(b.bound, 0)
  assert.deepEqual(b.position, { x: to.x, y: to.y, z: to.z })
})

test('expanded paths stay inside the range and clear the terrain across ticks and pauses', () => {
  const start = { ...from, x: -14, z: -13.6 }
  const end = { ...to, x: 9, z: -13.6 }
  const surface = (x) => (Math.abs(x + 2) < 1 ? 8.1 : 0)
  const a = launchPoint({ surface }, start)
  const b = launchPoint({ surface }, start)
  assert(!inCove(end.x, end.z))
  assert(a.launch(end) && b.launch(end))
  for (let i = 1; a.flight && i <= 240; i++) {
    a.advance(i / 60, far)
    const { x, y, z } = a.position
    assert(inRange(x, z) && y >= surface(x))
    if (i % 2 === 0) {
      b.advance(i / 60, far)
      b.advance(i / 60, far)
      assert.deepEqual(a.position, b.position)
      assert.equal(a.phase, b.phase)
      assert.equal(a.bound, b.bound)
    }
  }
  assert.equal(a.site, end)
})

test('an intervening trunk prompts a different bend, an impassable wall cancels launch', () => {
  let intercepted = false
  function blocked(x, y, z) {
    if (Math.abs(x + 2) < 0.5 && Math.abs(z - 2) < 0.75 && y < 8) {
      intercepted = true
      return true
    }
    return false
  }
  const b = launchPoint({ blocked })
  assert(b.launch(to) && intercepted)
  for (let i = 1; b.flight && i <= 360; i++) {
    b.advance(i / 60, far)
    const { x, y, z } = b.position
    assert(!blocked(x, y + 0.08, z))
  }
  assert.equal(b.site, to)
  const trapped = launchPoint({ blocked: (x) => Math.abs(x) < 1 })
  assert(!trapped.launch(to))
  assert.equal(trapped.flight, null)
  assert.deepEqual(trapped.position, from)
})
