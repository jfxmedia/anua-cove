import assert from 'node:assert/strict'
import { raw, swellTest as test } from './swell-fixture.mjs'
import { coefficients, seaLevel, setSwellField, waveTrain } from '../src/surf.js'
import { train } from '../src/wave-layout.js'
import { Swash } from '../src/swash.js'

test('seeded rollers vary in spacing and strength and cross the wrap without a still gap or sea level drift', () => {
  for (const seed of [0, 42, train.seed, 0xffffffff]) {
    setSwellField(raw, seed)
    const pulse = waveTrain()
    let broad = 0, lip = 0, peak = -Infinity, at = 0
    const times = [], heights = []
    // Start in a trough and include the first crest of the next turn.
    const count = pulse.length / 4 - 1
    let start = 0
    while (start < count && pulse[4 * start + 1] > 128) start++
    for (let i = start + 1; i <= start + count; i++) {
      const j = 4 * (i % count), value = pulse[j + 1] - 128
      broad += pulse[j] - 128
      lip += value
      assert(pulse[j + 2] > 0 && pulse[j + 2] < 255)
      if (value > peak) {
        peak = value
        at = i
      }
      if (value <= 0 && peak > 0) {
        times.push(at / train.rate)
        heights.push(peak / 1024)
        peak = 0
      }
    }
    assert(Math.abs(broad / count) < .01 && Math.abs(lip / count) < .01)
    assert(times.length > 300 && times.length < 360)
    assert(Math.min(...heights) > .025 && Math.max(...heights) < .11)
    assert(Math.max(...heights) - Math.min(...heights) > .04)
    times.push(times[0] + train.period)
    const gaps = times.slice(1).map((t, i) => t - times[i])
    assert(Math.min(...gaps) > 2.5 && Math.max(...gaps) < 5.5)
    assert(Math.max(...gaps) - Math.min(...gaps) > 1)
  }
})

test('reloading a seed restores the sea and Wasm inlets match contact through seeks', () => {
  const saved = waveTrain().slice()
  setSwellField(raw, 44551)
  assert.notDeepEqual(waveTrain(), saved)
  setSwellField(raw, train.seed)
  assert.deepEqual(waveTrain(), saved)
  const s = new Swash(false)
  s.flow.bake()
  s.installPool(false)
  assert(s.kernel)
  for (const t of [0, 15, 72, train.period - .001, train.period + .001, 2.4]) {
    const values = s.sand.bulkWaves(t)
    for (let i = 0; i < s.sand.mouth.length; i += 11) {
      const info = {}
      const y = seaLevel(s.sand.mouth[i].coeff, t, info)
      assert(Math.abs(values[3 * i] - y) < 1e-8)
      assert(Math.abs(values[3 * i + 1] - info.rate) < 1e-8)
      assert(Math.abs(values[3 * i + 2] - info.swell) < 1e-8)
    }
  }
  const c = coefficients(-2, -2)
  assert.notEqual(seaLevel(c, 0), seaLevel(c, train.period))
})
