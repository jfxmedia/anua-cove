import test from 'node:test'
import assert from 'node:assert/strict'
import { atmosphere } from '../src/atmosphere.js'
import { birdSenses } from '../src/bird-senses.js'

const at = (species, x, y = 0, z = 0) => ({ x, y, z, yaw: 0, species })

function setup() {
  const grackle = { position: at(undefined, 2), yaw: 0 }
  const companion = { position: at(undefined, 5), yaw: 0 }
  const king = at('kingfisher', -1)
  const remote = at('kiskadee', 22)
  const forest = at('tanager', 1, 19)
  const river = { birds: [king, remote] }
  const u = { solar: { value: { y: 0.8 } }, forestWeather: { value: { z: 0, y: 0, w: 0 } } }
  const groups = { grackle: { birds: [grackle, companion] }, river, canopy: { birds: [forest] } }
  let rays = 0, clear = true
  const senses = birdSenses(groups, u, () => { rays++; return clear })
  senses.step(0)
  return { grackle, companion, king, remote, forest, river, u, ...senses,
    rays: () => rays, block: () => { clear = false } }
}

test('a direct startle is local, recognisable across species and never relayed by listeners', () => {
  const { grackle, companion, king, remote, forest, step, block, rays } = setup()
  block()
  grackle.senses.flush()
  // The bird has flown away by the time the flock hears it.
  grackle.position.x = 23
  step(0.05)
  assert.equal(companion.senses.alarm, 0)
  step(0.1)
  assert(companion.senses.alarm > king.senses.alarm && king.senses.alarm > 0)
  assert.equal(grackle.senses.alarm, 0)
  assert.equal(remote.senses.alarm, 0)
  assert.equal(forest.senses.alarm, 0)
  const peak = king.senses.alarm
  grackle.senses.flush()
  step(0.2)
  assert(king.senses.alarm < peak)
  assert.equal(remote.senses.alarm, 0)
  for (let i = 1; i <= 4; i++) step(i)
  assert.equal(companion.senses.alarm, 0)
  assert.equal(king.senses.alarm, 0)
  assert.equal(rays(), 0)
})

test('an observed meal leaves a fading point, not a live target or universal food source', () => {
  const { grackle, companion, king, rays, step } = setup()
  grackle.senses.feed()
  grackle.position.x = 21
  step(0.1)
  assert.equal(king.senses.food, null)
  assert.equal(companion.senses.food.x, 2)
  assert.equal(grackle.senses.food.strength, 1)
  const strength = companion.senses.food.strength
  step(1)
  assert(companion.senses.food.strength < strength)
  for (let i = 2; i <= 17; i++) step(i)
  assert.equal(companion.senses.food, null)
  assert.equal(grackle.senses.food, null)
  assert.equal(rays(), 1)
})

test('sleep, blind spots, obstacles, mist and darkness limit social foraging', () => {
  for (const condition of ['sleep', 'behind', 'occluded', 'mist', 'night']) {
    const { grackle, companion, step, block, rays, u } = setup()
    companion.position.x = 11
    if (condition === 'sleep') companion.sleep = 1
    if (condition === 'behind') companion.yaw = Math.PI / 2
    if (condition === 'occluded') block()
    if (condition === 'mist') u.forestWeather.value.y = 1
    if (condition === 'night') u.solar.value.y = -0.9
    grackle.senses.feed()
    step(0.1)
    assert.equal(companion.senses.food, null, condition)
    assert.equal(rays(), Number(condition === 'occluded'), condition)
  }
})

test('occupancy excludes self, high fliers and inactive groups and remains stable through decisions', () => {
  const { grackle, king, river, step } = setup()
  const pressure = grackle.senses.crowding
  assert.equal(pressure(2, 0, 0), 0)
  assert.equal(pressure(1, 0, 0), 0)
  assert.equal(pressure(-1, 0, 0), 1)
  assert.equal(pressure(-1, 0.5, 0), 0.75)
  king.x = 7
  step(0.05)
  assert.equal(pressure(-1, 0, 0), 1)
  step(0.1)
  assert.equal(pressure(-1, 0, 0), 0)
  assert.equal(pressure(7, 0, 0), 1)
  king.senses.flush()
  river.active = false
  step(0.2)
  assert.equal(pressure(7, 0, 0), 0)
  assert.equal(grackle.senses.alarm, 0)
})

test('a seek, reset or long absence cannot replay a queued sighting or a stale alarm', () => {
  for (const action of ['rewind', 'gap', 'reset']) {
    const { step, reset, grackle, companion } = setup()
    grackle.senses.flush()
    step(0.1)
    assert(companion.senses.alarm > 0)
    companion.senses.feed()
    if (action === 'reset') reset()
    step(action === 'rewind' ? 0 : action === 'gap' ? 4 : 0.2)
    assert.equal(companion.senses.alarm, 0)
    assert.equal(grackle.senses.food, null)
    assert.equal(companion.senses.food, null)
    assert(!Object.keys(companion).includes('senses'))
  }
})

test('10 Hz snapshots follow the island atmosphere at both 30 and 60 fps', () => {
  function simulate(hz) {
    const { u, clock } = atmosphere(null)
    const a = at('kiskadee', 0), b = at('kiskadee', 2)
    const shared = birdSenses({ river: { birds: [a, b] } }, u, () => true)
    const frames = []
    for (let i = 0; i <= 4 * hz; i++) {
      const t = i / hz
      u.t.value = t
      clock(4 + t * 2)
      shared.step(t)
      if (t === 0.5) b.senses.flush()
      if (t === 2) b.senses.feed()
      if (i % (hz / 10)) continue
      const { wind, mist, overcast, daylight, food, alarm } = a.senses
      assert.equal(wind, u.forestWeather.value.z)
      assert.equal(mist, u.forestWeather.value.y)
      assert.equal(overcast, u.forestWeather.value.w)
      frames.push([wind, mist, overcast, daylight, food?.strength, alarm])
    }
    assert.equal(frames[0][3], 0)
    assert.equal(frames.at(-1)[3], 1)
    assert(frames.at(-1)[4] > 0)
    return frames
  }
  assert.deepEqual(simulate(30), simulate(60))
})

test('a gust masks a distant startle, and an occupied grip beyond sight is unknown', () => {
  for (const wind of [0, 1]) {
    const { grackle, king, remote, u, step } = setup()
    king.x = -13
    remote.x = 40
    u.forestWeather.value.z = wind
    grackle.senses.flush()
    step(0.1)
    assert.equal(king.senses.alarm > 0, wind === 0)
    assert.equal(grackle.senses.crowding(40, 0, 0), 0)
  }
})
