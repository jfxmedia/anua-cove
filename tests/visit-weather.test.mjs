import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { hourMs, cycleMs, wrapHour } from '../src/day.js'
import {
  visitWeather, replayWeather, rainStart, showerAt, leafLoad, groundLoad, stormCloud, flowFraction,
} from '../src/rain-cycle.js'
import { packCascade, unpackCascade } from '../src/cascade-packet.js'
import { rate } from '../src/cascade.js'

afterEach(replayWeather)
const sample = t => [showerAt(t), leafLoad(t), groundLoad(t), stormCloud(t), flowFraction(t)]
const hours = seconds => seconds * 1000 / hourMs

test('short morning and evening showers leave entire windows clear and most play sunny', () => {
  let dry = 0, wet = 0, rainSeconds = 0, mornings = 0, evenings = 0
  const days = 20, day = cycleMs / 1000
  for (let seed = 0; seed < days; seed++) {
    const update = visitWeather(seed)
    let dawn = 0, dusk = 0, duration = 0
    for (let t = 0; t < day; t++) {
      const h = hours(t)
      update(t, h)
      if (showerAt(t) > 0) {
        assert((h > 4.5 && h < 8.4) || (h > 16 && h < 20.2))
        duration++
        rainSeconds++
      } else if (duration) {
        assert(duration >= 20 && duration <= 46)
        if (h < 12) dawn++
        else dusk++
        duration = 0
      }
    }
    dry += +(dawn === 0) + +(dusk === 0)
    wet += dawn + dusk
    mornings += dawn
    evenings += dusk
  }
  assert(dry > 0 && mornings > 0 && evenings > 0)
  assert(wet > days && wet <= 4 * days)
  assert(rainSeconds < .01 * days * day)
})

test('solar hour changes initiation, while an existing front keeps its history through a clock scrub', () => {
  const visit = visitWeather(9)
  visit(2, 18)
  assert.equal(showerAt(2), 0)
  visit(64, 18)
  const burst = sample(64)
  assert(burst[0] > .75 && burst[1] > burst[2])
  for (const hour of [6, 12, 0, 18, 12]) {
    visit(64, hour)
    assert.deepEqual(sample(64), burst)
  }
  visit(112, 12)
  assert.equal(showerAt(112), 0)
  assert(groundLoad(112) > leafLoad(112))
  visit(300, 12)
  assert.deepEqual(sample(300), [0, 0, 0, 0, .16])
  for (const [seed, h] of [[9, 12], [1, 18], [9, 0]]) {
    visitWeather(seed)(64, h)
    assert.equal(showerAt(64), 0)
  }
  visitWeather(9)(64, 6)
  assert.deepEqual(sample(64), burst)
})

test('stepping, seeking, re-entry and creek reconstruction agree on an active visit', () => {
  const hour = t => wrapHour(18 + hours(t))
  const visit = visitWeather(9)
  const probes = [64, 80, 120, 124, 300, 480, 960, 10810, 12642, 20856]
  let i = 0
  for (const t of probes) {
    for (; i < t; i += .125) visit(i, hour(i))
    visit(t, hour(t))
    const stepped = sample(t)
    visitWeather(9)(t, hour(t))
    assert.deepEqual(sample(t), stepped)
  }
  visit(124, hour(124))
  const fraction = flowFraction(124)
  assert(fraction > .4 && fraction < 1)
  const flow = { tick: 124 * rate, row: () => [], film: { channels: [] }, crowns: [], obstacles: [] }
  const packet = packCascade(124, flow, false)
  replayWeather()
  assert.notEqual(flowFraction(124), fraction)
  assert.equal(unpackCascade(packet).inlet, fraction)
})

test('a clear visit retains the preceding creek recession, with no six-minute noon repeat', () => {
  const hydrograph = Array.from({ length: 121 }, (_, i) => flowFraction(i))
  const normal = visitWeather(9, 'cove')
  for (let t = 0; t <= 120; t++) {
    normal(t, 12)
    assert.deepEqual(sample(t), [0, 0, 0, 0, hydrograph[t]])
  }
  for (const start of ['falls', 'rockfoam', 'creek']) {
    visitWeather(9, start)(8.2, 12)
    assert.equal(flowFraction(8.2), 1)
  }
  visitWeather(9, 'ribbons')(150, 18)
  assert.deepEqual(sample(150), [0, 0, 0, 0, .16])
  for (const t of [300, 660, 1020, 1380, 1740]) {
    normal(t, 12)
    assert.deepEqual(sample(t), [0, 0, 0, 0, .16])
  }
})

test('rain starts play through one shower, then return to local weather', () => {
  for (const name of ['approach', 'drizzle', 'medium', 'heavy', 'downpour', 'after', 'rainforest', 'rainpool', 'leafdrip', 'shower']) {
    const t = rainStart(name, 298)
    replayWeather()
    const reference = sample(t)
    const visit = visitWeather(9, name, name)
    visit(t, 12)
    assert.deepEqual(sample(t), reference)
    visit(345, 12)
    assert.equal(flowFraction(345), 1)
    visit(t + 360, 12)
    assert.deepEqual(sample(t + 360), [0, 0, 0, 0, .16])
    replayWeather()
    assert.deepEqual(sample(t + 360), reference)
  }
})

test('resetting from a requested storm restores fresh creek flow without replaying a noon storm', () => {
  for (const [start, rain] of [['leafdrip'], ['shower'], ['cove', 'downpour']]) {
    const visit = visitWeather(9, start, rain)
    visit(300, 12)
    assert.equal(showerAt(300), 1)
    visit(1.3, 12, true)
    assert.deepEqual(sample(1.3), [0, 0, 0, 0, 1])
    replayWeather() // a benchmark temporarily owns the clock
    visit(8.2, 12)
    assert.equal(flowFraction(8.2), 1)
    visit(300, 12)
    assert.deepEqual(sample(300), [0, 0, 0, 0, .16])
  }
  const ribbons = visitWeather(9, 'ribbons')
  ribbons(150, 18)
  ribbons(1.3, 18, true)
  ribbons(64, 18)
  assert(showerAt(64) > .75)
})
