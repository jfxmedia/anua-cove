import assert from 'node:assert/strict'
import { swellTest as test } from './swell-fixture.mjs'
import { arrival, clearWave, longWave, manualWaves, sendWave, waveSlots } from '../src/sets.js'
import { coefficients, seaLevel } from '../src/surf.js'
import { Swash } from '../src/swash.js'
import { land } from '../src/coast.js'
import { train } from '../src/wave-layout.js'

test('one set owns the rising and falling face where an ordinary roller would split it', (ctx) => {
  ctx.after(clearWave)
  // At the first point one button press used to produce two distinct
  // peaks at 41.23 and 42.18 s. The second site split a natural set.
  for (const [x, z, launch] of [[-1.7, -1.95, 38], [-3.5, -4.3, null]]) {
    const c = coefficients(x, z)
    if (launch !== null) sendWave(launch)
    const origin = launch === null ? arrival(4) : manualWaves(launch + 1).origin[0]
    const t = origin + c[10] - train.advance
    const info = {}
    let peak = 0,
      low = Infinity
    for (let j = -78; j <= 108; j++) {
      seaLevel(c, t + j / 60, info)
      if (peak > 0.035 && peak - info.swell > 0.018) low = Math.min(low, Math.max(0, info.swell))
      assert(info.swell < low + 0.018, 'a second front rose through the falling set')
      peak = Math.max(peak, info.swell)
    }
    assert(peak > 0.15 && low < 0.08)
    clearWave()
  }
})

test('set shoulders hand back the smaller train continuously with its correct rise', () => {
  const t = arrival(4)
  const sample = (age) => {
    const info = { rate: 0 }
    longWave(t + age, 0.82, 0, info)
    return info
  }
  assert.equal(sample(0).trainWeight, 0)
  assert.equal(sample(5.2).trainWeight, 1)
  for (const age of [-1.8, 2.9]) {
    const { trainRate, trainWeight } = sample(age)
    const rate = (sample(age + 1e-5).trainWeight - sample(age - 1e-5).trainWeight) / 2e-5
    assert(trainWeight > 0 && trainWeight < 1)
    assert(Math.abs(rate - trainRate) < 1e-6)
  }
})

test('a falling set cannot light a crest higher than the remaining shoreline film', () => {
  const c = coefficients(-3.5, -0.6)
  assert(c[16] > 0)
  const info = {}
  let high = 0
  for (let j = 0; j <= 120; j++) {
    const depth = seaLevel(c, 20 + j / 60, info) - c[16]
    assert(info.swell <= Math.max(0, depth) + 1e-8)
    high = Math.max(high, info.swell)
  }
  assert(high > 0.05)
})

test('shoaling advances the crest without changing the set area or desynchronizing its rise', (ctx) => {
  ctx.after(clearWave)
  const launch = arrival(0) - 0.85
  sendWave(launch)
  for (const waves of [null, manualWaves(launch + 1)]) {
    const height = (age, shoal, info) => longWave(arrival(0) + age, shoal, 0, info, 0, waves)
    for (const shoal of [0.85, 0.94, 1]) {
      let area = 0
      for (let j = -510; j <= 510; j++) area += height(j / 100, shoal) / 100
      assert(Math.abs(area) < 0.00001)
    }
    assert(height(-0.3, 0.85) > height(0, 0.85))
    assert(height(-0.3, 0.25) < height(0, 0.25))
    // One second after the pitched crest there is still a shoulder.
    // Water falls back through the reference level before the next set.
    assert(height(0.7, 0.85) > 0.3 * height(-0.3, 0.85))
    assert(height(2.2, 0.85) < 0)
    for (const age of [-3.4, -0.68, -0.41, -0.22, 0.1, 0.43, 1.2, 2.2]) {
      const info = { rate: 0 }
      height(age, 0.85, info)
      const slope = (height(age + 1e-5, 0.85) - height(age - 1e-5, 0.85)) / 2e-5
      assert(Math.abs(info.rate - slope) < 1e-6)
    }
  }
})

test('one big wave replaces an overlapping set, travels to the sand and fades out', (ctx) => {
  ctx.after(clearWave)
  const launch = arrival(0) - 0.85
  const outer = coefficients(-1.7, -4)
  const inner = coefficients(-1.7, -2)
  function peak(c) {
    let y = -Infinity,
      age = 0
    for (let i = 0; i < 240; i++) {
      const level = seaLevel(c, launch + i / 60)
      if (level > y) {
        y = level
        age = i / 60
      }
    }
    return { y, age }
  }
  const ordinary = peak(outer)
  const before = seaLevel(outer, launch)
  const after = seaLevel(outer, launch + 12)
  assert(sendWave(launch))
  assert.equal(seaLevel(outer, launch), before)
  const a = peak(outer),
    b = peak(inner)
  assert(a.y > ordinary.y * 1.7 && a.y < 0.7)
  assert(b.y < 0.9 * a.y)
  assert(a.age > 1 && b.age - a.age > 0.9 && b.age < 4)
  assert.equal(seaLevel(outer, launch + 12), after)
  clearWave()
  assert.deepEqual(peak(outer), ordinary)
})

test('repeated launches reach the outer shelf as distinct crests before the first wave drains', (ctx) => {
  ctx.after(clearWave)
  const c = coefficients(-1.7, -4.6)
  const first = 1.3
  sendWave(first)
  const atSecondPress = seaLevel(c, first + 1.65)
  sendWave(first + 1.65)
  assert.equal(seaLevel(c, first + 1.65), atSecondPress)
  sendWave(first + 3.3)
  for (const offset of [0, 1.65, 3.3]) {
    const crest = first + offset + 1.65
    const y = seaLevel(c, crest)
    assert(y > 0.2, 'missing crest at ' + crest)
    assert(y > seaLevel(c, crest - 0.64) + 0.12)
  }
  clearWave()
  assert.equal(manualWaves(first + 5).count, 0)
})

test('the upper beach stays dry through the cove chart boundary during large sets', (ctx) => {
  ctx.after(clearWave)
  // Sample both sides of the mesh edge and the whole transition into
  // the island chart. A second incoming pulse meets the first backwash.
  const samples = []
  for (const x of [-9, -5, -2.7, -1.7, 0, 1.8, 3]) {
    for (let j = 43; j <= 90; j++) {
      const z = j / 10
      const c = coefficients(x, z)
      assert(c[16] > 0.3 && c[11] > 0.9, `lost shallow bed at ${x},${z}`)
      samples.push({ x, z, c, bed: land(x, z) })
    }
  }
  sendWave(1.3)
  sendWave(2.95)
  for (let k = 40; k <= 135; k++)
    for (const { x, z, c, bed } of samples)
      assert(seaLevel(c, k / 10) < bed, `detached water at ${x},${z} at t=${k / 10}`)
})

test('rapid and same-frame input stays bounded and reset clears the entire train', (ctx) => {
  ctx.after(clearWave)
  const c = coefficients(-1.7, -4.6)
  const sample = () => seaLevel(c, 2.95)
  const ordinary = sample()
  sendWave(1.3)
  const single = sample()
  sendWave(1.3)
  assert(sample() > single)
  for (let i = 0; i < 100; i++) sendWave(1.3 + i * 0.001)
  assert.equal(manualWaves(2.95).count, waveSlots)
  assert(sample() > single && sample() < 0.9)
  assert.equal(manualWaves(14).count, 0)
  clearWave()
  assert.equal(sample(), ordinary)
})

test('a strong run-up stays connected across the submerged shelf even during backwash', (ctx) => {
  ctx.after(clearWave)
  for (const launch of [2.22, 38]) {
    assert(sendWave(launch))
    for (const x of [-1.7, 0.6, 1.1]) {
      const line = Array.from({ length: 81 }, (_, i) => {
        const z = -4 + i / 20
        return { z, bed: land(x, z), wave: coefficients(x, z) }
      })
      let peak = 0
      for (let k = 135; k <= 207; k++) {
        let connected = true
        for (const { z, bed, wave } of line) {
          const depth = seaLevel(wave, launch + k / 30) - bed
          if (depth <= 0) connected = false
          // A thin film can separate as the water runs out on sand.
          if (!connected) assert(depth < 0.025, `detached ${depth} m at ${x},${z}, t+${k / 30}`)
          if (z > -0.45) peak = Math.max(peak, depth)
        }
      }
      assert(peak > 0.18)
    }
  }
})

function checkBoundary(sand, t) {
  const batch = sand.bulkWaves(t)
  for (let i = 0; i < sand.mouth.length; i += 13) {
    const info = {}
    const level = seaLevel(sand.mouth[i].coeff, t, info)
    assert(Math.abs(batch[3 * i] - level) < 1e-8)
    assert(Math.abs(batch[3 * i + 1] - info.rate) < 1e-8)
    assert(Math.abs(batch[3 * i + 2] - info.swell) < 1e-8)
  }
}

test('the manual crest and its backwash reach the accelerated beach boundary', (ctx) => {
  ctx.after(clearWave)
  const shore = new Swash(false)
  shore.flow.bake()
  shore.installPool(false)
  assert(shore.kernel)
  const { sand } = shore
  const launch = 2.22
  assert(sendWave(launch))
  for (const dt of [0.4, 3.9, 4.2, 4.7, 5.3, 7.2, 10.4, 12]) {
    const t = launch + dt
    checkBoundary(sand, t)
  }
  let high = 0
  const depth = (t) => sand.level(-1.7, 1.5, t) - land(-1.7, 1.5)
  for (let i = -60; i <= 270; i++) {
    const t = launch + i / 30
    sand.advance(t)
    if (i >= 120 && i <= 180) high = Math.max(high, depth(t))
  }
  assert(high > 0.1 && depth(launch + 9) < high / 2)
})

test('accelerated surf follows overlapping launches through expiry and reset', (ctx) => {
  ctx.after(clearWave)
  const shore = new Swash(false)
  shore.flow.bake()
  shore.installPool(false)
  const { sand } = shore
  for (const t of [1, 1.1, 1.1, 2, 3, 4, 5, 6, 7]) sendWave(t)
  for (const t of [1.2, 3.4, 7.25, 8, 12.9, 14, 18.7, 19]) checkBoundary(sand, t)
  clearWave()
  checkBoundary(sand, 8)
})
