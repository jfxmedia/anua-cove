import assert from 'node:assert/strict'
import test from 'node:test'
import { Scene } from 'three'
import { rate, rows, warmTicks, maxLiveTicks } from '../src/cascade.js'
import { cascadeFoam } from '../src/cascade-foam.js'
import { waterfall } from '../src/waterfall.js'
import { creekWater, creekRows } from '../src/creek-water.js'
import { maxFrameSeconds } from '../src/day.js'
import { pool } from '../src/jungle-creek.js'

function setup(driver) {
  const image = { width: 516, height: creekRows, data: new Uint8Array(516 * creekRows * 4) }
  const updateRects = new Map()
  const water = creekWater({ image, userData: { updateRects } }, 12345)
  const flow = water.cascade
  flow.enableFluid(driver)
  const step = flow.film.step
  let count = 0
  flow.film.step = (...args) => {
    count++
    step(...args)
  }
  return { water, flow, image, updateRects, get steps() { return count } }
}

const at = distance => ({ x: pool.x, z: pool.z - distance })
const compare = (a, b) => {
  assert.equal(a.flow.tick, b.flow.tick)
  assert.deepEqual(a.flow.strikes, b.flow.strikes)
  assert.deepEqual(a.image.data, b.image.data)
}

test('Free Look wakes a remote waterfall without sending the traveler into it', () => {
  const remote = setup(), near = setup()
  const body = at(40)
  const eye = at(0)
  remote.water.contactPose = () => assert.fail('camera requested body contacts')
  remote.water.advance(1, body)
  assert.equal(remote.steps, 0)
  for (const t of [1.1, 1.15, 1.2]) {
    remote.water.advance(t, body, false, eye)
    near.water.advance(t, at(15))
    compare(remote, near)
  }
  const last = remote.flow.tick
  remote.water.advance(1.25, at(15), false, body)
  assert(remote.flow.tick > last)
})

test('a 185.6 ms hitch and repeated slow draws match every single 60 Hz water step', () => {
  const a = setup(), b = setup()
  const player = at(15.9)
  for (const sim of [a, b]) sim.water.advance(1, player)
  assert.equal(a.steps, rows - 1 + warmTicks)
  let t = 1
  for (const ms of [185.6, 250, 151, 178, 185.6, 185.6, 33.3, 16.7]) {
    t += Math.min(ms / 1000, maxFrameSeconds)
    const before = a.steps, old = a.flow.tick
    a.water.advance(t, player)
    const now = Math.floor(t * rate + 1e-6)
    for (let i = old + 1; i <= now; i++) b.water.advance(i / rate, player)
    assert.equal(a.steps - before, now - old)
    compare(a, b)
  }
  assert.equal(maxLiveTicks, 11)
})

test('inbound survey is bounded and silent and matches at 30 and 60 Hz, including after a turn', () => {
  function approach(stride) {
    const s = setup()
    let impulses = 0
    s.water.entryStep = () => { impulses++ }
    for (let i = 0; i < 60; i += stride) {
      const before = s.steps
      s.water.advance(i / rate, at(19 - .05 * i))
      assert(s.steps - before <= 12)
      assert.equal(s.flow.tick, undefined)
    }
    assert(s.steps >= rows - 1)
    assert.equal(impulses, 0)
    assert.equal(s.flow.fluid.stats.cpu, 0)
    assert.equal(s.flow.strikes.length, 0)
    assert.equal(s.updateRects.size, 0)
    const ready = s.steps
    s.water.advance(1, at(16))
    assert.equal(s.steps - ready, warmTicks + stride)
    assert.equal(impulses, warmTicks)
    assert(s.flow.strikes.length > 0)
    // A brief sidestep preserves the full pool just across the boundary.
    s.water.advance(1.18, at(16.1))
    s.water.advance(1.36, at(15.95))
    assert.equal(s.steps - ready, warmTicks + stride + 21)
    return s
  }
  compare(approach(1), approach(2))
})

test('a short sidestep keeps mature foam and delivers each splash, plume and mist burst once', () => {
  const { flow, water } = setup()
  function effects() {
    const sheet = waterfall(new Scene(), {}, flow)
    const foam = cascadeFoam(new Scene(), new Scene(), {}, water)
    const drops = [], mist = [], air = []
    return {
      drops, mist, air, foam,
      step(t, p) {
        sheet.step(t, p, e => drops.push(e), { burst: (...a) => mist.push(a) }, { waterfallBurst: (...a) => air.push(a) }, true)
        foam.step(t, p, true)
      },
    }
  }
  const inside = at(15.99), outside = at(16.01)
  const steady = effects(), crossing = effects()
  const back = rate + maxLiveTicks
  for (let i = 0; i <= back; i++) {
    const p = i < rate || i === back ? inside : outside
    water.advance(i / rate, p)
    steady.step(i / rate, inside)
    crossing.step(i / rate, p)
    assert.deepEqual(crossing.foam.stats, steady.foam.stats)
  }
  for (const key of ['drops', 'mist', 'air']) {
    assert(steady[key].length > 0)
    assert.equal(crossing[key].length, steady[key].length)
    assert.deepEqual(crossing[key], steady[key])
  }
  for (const key of ['surface', 'suds', 'bubbles']) {
    const parcels = fx => fx.foam[key].geometry.attributes.parcel.array
    assert.deepEqual(parcels(crossing), parcels(steady))
  }
  assert(crossing.foam.stats.surface > 0)
  for (let i = back + 1; i <= back + maxLiveTicks + 1; i++) {
    water.advance(i / rate, outside)
    crossing.step(i / rate, outside)
  }
  assert.equal(flow.tick, undefined)
  assert.equal(crossing.foam.stats.surface, 0)
  assert.equal(crossing.foam.stats.submerged, 0)

  // The new landing history overlaps the last six ticks before parking.
  const lastEmitted = back + maxLiveTicks, resume = lastEmitted + 2
  const count = crossing.drops.length
  water.advance(resume / rate, inside)
  assert(flow.events.some(e => e.i <= lastEmitted))
  const fresh = flow.events.filter(e => e.i > lastEmitted)
  assert(fresh.length > 0)
  crossing.step(resume / rate, inside)
  assert.equal(crossing.drops.length - count, fresh.length)
})

test('idle, retreat and distant frames never run the survey continuously', () => {
  const s = setup()
  s.water.advance(0, at(19))
  s.water.advance(1 / rate, at(18))
  const started = s.steps
  assert(started > 0)
  for (let i = 2; i < 32; i++) s.water.advance(i / rate, at(i < 18 ? 18 : 18.3))
  assert.equal(s.steps, started)
  s.water.advance(32 / rate, at(16))
  const live = s.steps
  for (let i = 33; i < 65; i++) s.water.advance(i / rate, at(16.1))
  assert.equal(s.steps - live, maxLiveTicks)
  assert.equal(s.flow.tick, undefined)
  s.water.advance(65 / rate, at(20))
  assert.equal(s.steps - live, maxLiveTicks)
})

test('a seek, reset or stone invalidates partially traced paths before they reach the pool', () => {
  for (const reason of ['seek', 'back', 'reset', 'stone']) {
    const a = setup(), b = setup()
    a.water.advance(2, at(19))
    for (let i = 1; i <= 20; i++) a.water.advance(2 + i / rate, at(18.5 - i * .08))
    if (reason === 'reset') a.water.reset()
    const player = at(15.98)
    if (reason === 'stone') player.lodgedStone = { id: 'stone', x: 14.4, y: 1.247, z: 21.83, radius: .15 }
    const time = reason === 'seek' ? 5 : reason === 'back' ? .5 : 2 + 21 / rate
    const before = a.steps
    for (const sim of [a, b]) sim.water.advance(time, player)
    assert.equal(a.steps - before, rows - 1 + warmTicks)
    compare(a, b)
  }
})

test('a backlog suppresses only intermediate GPU waits and they resume automatically', async () => {
  let extra = 0, final = 0
  const { water, flow } = setup({
    submit(pressure, _, intermediate) {
      if (intermediate) extra++
      else final++
      return Promise.resolve(pressure.solve().slice())
    },
  })
  for (const i of [0, 11, 22, 24, 34, 44, 54, 64, 74, 76]) {
    await water.advance(i / rate, pool, true)
    await flow.fluid.pending
    assert.equal(flow.tick, i)
  }
  assert.equal(extra, 0)
  assert.equal(final, 10)
  for (let i = 78; i <= 134; i += 2) await water.advance(i / rate, pool, true)
  assert.equal(extra, 1)
  assert.equal(flow.tick, 134)
  assert.equal(flow.fluid.stats.applied + flow.fluid.stats.cpu, 134 + warmTicks)
})
