import assert from 'node:assert/strict'
import { swellTest as test } from './swell-fixture.mjs'
import { clearWave, longWave, manualWave, sendWave } from '../src/sets.js'
import { coefficients, seaLevel } from '../src/surf.js'
import { Swash } from '../src/swash.js'
import { land } from '../src/coast.js'
import { train } from '../src/wave-layout.js'

test('one set owns the rising and falling face where an ordinary roller would split it', (ctx) => {
  ctx.after(clearWave)
  // At the first point one button press used to produce two distinct
  // peaks at 41.23 and 42.18 s. Also check the deeper approach.
  for (const [x, z, launch] of [[-1.7, -1.95, 38], [-3.5, -4.3, 16]]) {
    const c = coefficients(x, z)
    assert(sendWave(launch))
    const { origin } = manualWave(launch + 1)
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

test('set shoulders hand back the smaller train continuously with its correct rise', (ctx) => {
  ctx.after(clearWave)
  assert(sendWave(4))
  const wave = manualWave(5)
  const sample = (age) => {
    const info = { rate: 0 }
    longWave(wave.origin + age, 0.82, 0, info, 0, wave)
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

test('a falling set cannot light a crest higher than the remaining shoreline film', (ctx) => {
  ctx.after(clearWave)
  assert(sendWave(16))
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
  assert(sendWave(16))
  for (const t of [16.4, 17]) {
    const wave = manualWave(t)
    const height = (age, shoal, info) => longWave(wave.origin + age, shoal, 0, info, 0, wave)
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

test('one manual wave displaces ordinary rollers, travels to the sand and fades out', (ctx) => {
  ctx.after(clearWave)
  const launch = 16
  // Measure incident height offshore. At Z = -4 the large swell
  // should already be breaking and feeding the depth-limited bore.
  const outer = coefficients(-1.7, -6)
  const shelf = coefficients(-1.7, -4)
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
    middle = peak(shelf),
    b = peak(inner)
  assert(a.y > ordinary.y * 1.7 && a.y < 0.7)
  assert(middle.y < 0.8 * a.y && middle.y > b.y)
  assert(middle.age > a.age && middle.age < b.age)
  assert(b.y < 0.9 * a.y)
  assert(a.age > 1 && b.age - a.age > 0.9 && b.age < 4)
  assert.equal(seaLevel(outer, launch + 12), after)
  clearWave()
  assert.deepEqual(peak(outer), ordinary)
})

test('repeat input cannot add a second large front or boost a crest already in motion', (ctx) => {
  ctx.after(clearWave)
  const first = 1.3
  const transect = [-7, -5.2, -4.6, -4, -3, -2, -1, 0].map((z) => coefficients(-1.7, z))
  function passage(repeat) {
    assert(sendWave(first))
    const levels = []
    for (let i = 0; i < 360; i++) {
      const t = first + i / 30
      if (repeat && i % 5 === 0) assert.equal(sendWave(t), false)
      for (const c of transect) {
        const info = {}
        levels.push(seaLevel(c, t, info), info.rate, info.swell)
      }
    }
    return levels
  }
  const single = passage(false)
  clearWave()
  assert.deepEqual(passage(true), single)
  assert.equal(manualWave(first + 12).amplitude, 0)
  assert(sendWave(first + 12), 'repeated controls must not extend the active set')
  assert(manualWave(first + 13).amplitude > 0)
})

test('the upper beach stays dry through the cove chart boundary during large sets', (ctx) => {
  ctx.after(clearWave)
  // Sample both sides of the mesh edge and the whole transition into
  // the island chart, including the return flow.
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
  for (let k = 40; k <= 135; k++)
    for (const { x, z, c, bed } of samples)
      assert(seaLevel(c, k / 10) < bed, `detached water at ${x},${z} at t=${k / 10}`)
})

test('no background pulse changes the train or blocks the player wave', (ctx) => {
  ctx.after(clearWave)
  const info = { rate: 0.25 }
  // Sweep through multiple former offshore set windows, including
  // negative travel times and a jump across clock periods.
  for (let i = -600; i <= 3600; i++) {
    const t = i / 10
    assert.equal(longWave(t, 0.82, 0.4, info, 0.2, manualWave(t)), 0)
    assert.equal(info.trainWeight, 1)
    assert.equal(info.trainRate, 0)
    assert.equal(info.setHeight, 0)
    assert.equal(info.spent, 0)
    assert.equal(info.rate, 0.25)
  }
  for (const t of [16.8, 17, 18, 20, 21.8]) {
    assert(sendWave(t))
    assert(manualWave(t + 1).amplitude > 0)
    clearWave()
    assert.equal(manualWave(t + 1).amplitude, 0)
  }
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
  const levels = sand.bulkHeights(t).slice(0, sand.mouth.length)
  const batch = sand.bulkWaves(t)
  for (let i = 0; i < levels.length; i++) assert.equal(levels[i], batch[3 * i])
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
  let high = 0,
    steepest = 0
  const depth = (t) => sand.level(-1.7, 1.5, t) - land(-1.7, 1.5)
  for (let i = -60; i <= 270; i++) {
    const t = launch + i / 30
    sand.advance(t)
    // Once the bore is carrying water inland, the offshore boundary
    // used to leave a second steep face (>10 cm in 10 cm).
    if (i >= 40 && i <= 117) {
      for (const x of [-2.25, -1.7, -1, -0.35, 0.25, 0.8]) {
        if (sand.level(x, -3.45, t) < 0.12) continue
        let prev = sand.level(x, -4.5, t)
        for (let j = -44; j <= -37; j++) {
          const y = sand.level(x, j / 10, t)
          steepest = Math.max(steepest, prev - y)
          prev = y
        }
      }
    }
    if (i >= 120 && i <= 180) high = Math.max(high, depth(t))
  }
  assert(steepest > 0.02 && steepest < 0.08, 'shelf drop ' + steepest)
  assert(high > 0.1 && depth(launch + 9) < high / 2)
})

test('accelerated surf follows one launch through expiry, rearming and reset', (ctx) => {
  ctx.after(clearWave)
  const shore = new Swash(false)
  shore.flow.bake()
  shore.installPool(false)
  const { sand } = shore
  assert(sendWave(1))
  for (const t of [1.2, 3.4, 7.25, 8, 12.9, 13]) checkBoundary(sand, t)
  assert(sendWave(13))
  for (const t of [13.2, 14.6, 18.7, 19]) checkBoundary(sand, t)
  clearWave()
  for (const t of [14.6, 17, 18.5, 20.5, 74, 106]) checkBoundary(sand, t)
})
