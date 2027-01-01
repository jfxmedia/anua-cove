import { swellTest as test, raw, recordedSwell } from './swell-fixture.mjs'
import assert from 'node:assert/strict'
import { pathWidth, sandBounds, seaGrid, train } from '../src/wave-layout.js'
import {
  coefficients,
  seaLevel,
  tide,
  breakerStrength,
  waveTrain,
  packWaveRows,
  waveArrival,
} from '../src/surf.js'
import { clearWave, sendWave } from '../src/sets.js'
import { Swash } from '../src/swash.js'
import { TidePool } from '../src/tide-pool.js'
import { land } from '../src/coast.js'
import { SurfaceMemory } from '../src/impressions.js'
test('the temporal atlas joins across row boundaries and at the end of the sequence', () => {
  const { width: w, height: h } = seaGrid
  assert.equal(raw.length, w * h * 9)
  const linear = waveTrain()
  assert.equal(linear.length, (train.stride * h + 1) * 4)
  const pulses = new Uint8Array(w * h * 4)
  packWaveRows(pulses, 0)
  for (let j = 0; j < h; j++) {
    const end = 4 * ((j + 1) * w - 1),
      start = 4 * ((j + 1) % h) * w
    assert.deepEqual(pulses.subarray(end, end + 4), pulses.subarray(start, start + 4))
    // Include the incident envelope in the CPU/GPU comparison.
    const i = 4 * j * train.stride
    assert.deepEqual(pulses.subarray(4 * j * w, 4 * (j + 1) * w), linear.subarray(i, i + 4 * w))
  }
  const c = coefficients(-2, -1)
  for (const start of [0, train.period, train.stride / train.rate]) {
    let last = seaLevel(c, start - 1)
    for (let k = 1; k <= 1000; k++) {
      const q = seaLevel(c, start - 1 + k / 500)
      assert(Number.isFinite(q) && Math.abs(q - last) < 0.004)
      last = q
    }
  }
})
test('arrival probes match the full wave across sand, rock and outer chart seams', () => {
  const phases = new Float32Array(18)
  for (const [x, z] of [[0, -1], [-7, -2], [6, 1.5], [15, -3], [-19, -11], [32, 18]]) {
    const wave = coefficients(x, z)
    assert.equal(waveArrival(x, z), wave[10])
    assert.equal(waveArrival(x, z, phases), wave[10])
    assert.deepEqual(phases.subarray(0, 6), wave.subarray(0, 6))
  }
})
recordedSwell('small rollers carry water behind the peak without lifting the mean sea level', () => {
  const { height: h } = seaGrid
  const pulses = waveTrain()
  for (const lane of [0, 1]) {
    let sum = 0
    for (let i = 0; i < train.stride * h; i++) sum += pulses[4 * i + lane] - 128
    assert(Math.abs(sum / (train.stride * h)) < 0.01)
  }
  const c = coefficients(-2.4, -2)
  const peak = seaLevel(c, 2.86)
  assert(peak > 0.09)
  assert(seaLevel(c, 3.36) > 0.55 * peak)
  assert(seaLevel(c, 3.86) > 0.12 * peak)
  assert(seaLevel(c, 4.56) < 0)
})
recordedSwell('a larger crest pitches farther out and sheds height before it reaches the sand', () => {
  function face(z, t) {
    const info = {},
      bed = land(0, z),
      depth = seaLevel(coefficients(0, z), t, info) - bed
    return { ...info, air: breakerStrength(info.swell, info.rate, depth, bed) }
  }
  // Follow the first two crests across the same gently sloping beach.
  const small = face(-1.1, 0.533),
    near = face(-0.55, 0.98),
    large = face(-1.1, 3),
    falling = face(-0.8, 3.25),
    spent = face(-0.4, 3.56)
  assert(small.breakAge < 0 && small.air < 0.05 && near.breakAge > 0 && near.air > 0.3)
  assert(large.incident > 1.5 * small.incident && large.breakAge > 0 && large.air > 0.4)
  assert(large.breakAge < falling.breakAge && falling.breakAge < spent.breakAge)
  assert(falling.air > 0.6 && spent.swell < 0.75 * large.swell)
})
recordedSwell('the breaking wave sends a fast thin edge up the sand, then stalls and drains', () => {
  const shore = new Swash(false)
  shore.flow.bake()
  shore.installPool(false)
  assert(shore.kernel)
  const { sand } = shore
  // The accelerated boundary must see the same crest and trailing water as contact queries.
  for (const t of [0, 3.7, 4.3, 22.33, train.period - 0.02]) {
    const batch = sand.bulkWaves(t)
    for (let i = 0; i < sand.mouth.length; i += 13) {
      const info = {},
        level = seaLevel(sand.mouth[i].coeff, t, info)
      assert(Math.abs(batch[3 * i] - level) < 1e-8)
      assert(Math.abs(batch[3 * i + 1] - info.rate) < 1e-8)
      assert(Math.abs(batch[3 * i + 2] - info.swell) < 1e-8)
    }
  }
  const edges = []
  let film = 0,
    forward = 0,
    returnFlow = 0
  const at = sand.index(0, 0.5)
  for (let i = 0; i <= 183; i++) {
    const t = i / 30
    sand.advance(t)
    if (i < 111) continue
    // Measure a complete run-up and retreat. The larger solver domain
    // lets the next bore arrive before the previous one has drained.
    film = Math.max(film, sand.level(0, 0.5, t) - land(0, 0.5))
    forward = Math.max(forward, sand.model.v[at])
    returnFlow = Math.min(returnFlow, sand.model.v[at])
    if ((i - 111) % 12) continue
    let edge = -0.4
    for (let j = -40; j <= 100; j++) {
      const z = j / 100
      if (sand.level(0, z, t) - land(0, z) > 0.003) edge = z
    }
    edges.push(edge)
  }
  // Compare equal 0.4 s windows from 3.7 s to 6.1 s.
  const [start, rush, feeding, tip, stall, ebb, draining] = edges
  assert(rush - start > 0.18 && feeding > rush)
  assert(tip > feeding && tip - feeding < (rush - start) / 2)
  assert(Math.abs(stall - tip) < 0.04 && ebb < stall && draining < tip - 0.18)
  assert(film > 0.003 && film < 0.028 && sand.level(0, 0.5, 6.1) < land(0, 0.5))
  assert(forward > 0.28 && returnFlow < -0.025)
})
recordedSwell('the western lip stays packed through the turn and retreats into the next bore', () => {
  const shore = new Swash(false)
  shore.flow.bake()
  shore.installPool(false)
  assert(shore.kernel)
  const { sand } = shore
  const { w, h, model } = sand
  const { width, height, data } = shore.atlas.image
  const tip = sand.index(-3.9, -0.33)
  const packed = (i) => {
    const at = width * (height - h + Math.floor(i / w)) + width - pathWidth + i % w
    const byte = data[4 * at + 2]
    assert.equal(byte, Math.round(255 * sand.drift.lip[i]))
    return byte / 255
  }
  let frame = 0
  function advance(end) {
    for (; frame <= end; frame++) sand.advance(1.3 + frame / 30)
    shore.writeBasins(false, true, false)
  }
  advance(108)
  assert(model.v[tip] > 0.15 && packed(tip) > 0.85)
  advance(124)
  assert(Math.abs(model.v[tip]) < 0.025 && packed(tip) > 0.5)
  advance(128)
  assert(model.v[tip] < 0 && packed(tip) > 0.4)
  advance(144)
  const returning = tip - 2 * w
  assert.equal(packed(tip), 0)
  assert(model.v[returning] < -0.15 && packed(returning) > 0.07 && packed(returning) < 0.3)
  advance(148)
  assert(model.v[returning] > 0.3 && packed(returning) > 0.7)
})
test('the western beach carries one continuous bore across the exposed sand', (ctx) => {
  ctx.after(clearWave)
  assert(sendWave(16))
  for (const compact of [false, true]) {
    const beach = new TidePool({ at: () => null }, compact, sandBounds)
    // The old boundary mixed the incident trough back into the solved
    // bore at X −3.75. It briefly dried the middle of a flooded beach.
    const cells = [-4.27, -3.75, -3.42, -3.05, -2.95].map((x) => beach.index(x, -0.797))
    for (const i of cells) assert.equal(beach.weight[i], 1)
    const peaks = cells.map(() => ({ rise: 0, frame: 0 }))
    for (let frame = 0; frame <= 96; frame++) {
      beach.advance(16.4 + frame / 30)
      if (frame < 65) continue
      for (const [j, i] of cells.entries()) {
        if (beach.rise[i] > peaks[j].rise) peaks[j] = { rise: beach.rise[i], frame }
      }
    }
    const times = peaks.map((peak) => peak.frame)
    assert(peaks.every((peak) => peak.rise > 0.4))
    assert(Math.max(...times) - Math.min(...times) <= 4)
    assert(cells.every((i) => beach.model.depth[i] > 0.09))
    beach.dispose()
  }
})

recordedSwell('successive rollers collapse in different places and leave moving foam on the sand', () => {
  const beach = new TidePool({ at: () => null }, false, sandBounds)
  const { c, depth, v } = beach.model
  const x = -1.4
  const at = (z) => beach.index(x, z)
  const sample = (f) => beach.advance(1.3 + f / 30)
  // The first front meets the return several cells seaward of the next.
  // Resolve the brief overlap as the column loads and releases.
  // The scanned shore shifts this crossing one 30 Hz sample later.
  let firstBreak = false
  for (let frame = 0; frame <= 61; frame++) {
    sample(frame)
    // Follow the front through the transect, within one cell of the mark.
    if (frame >= 56) {
      for (const j of [at(-0.7) - beach.w, at(-0.7), at(-0.7) + beach.w])
        if (beach.front[j] > 0.6 && c[j] > 0.55) firstBreak = true
    }
  }
  assert(firstBreak)
  for (let frame = 62; frame <= 120; frame++) sample(frame)
  const face = at(-1.45)
  assert(beach.crest[face] > 0.04 && beach.rise[face] > 0.3)
  assert(c[face] < 0.04 && beach.breaking[face] < 0.05)
  for (let frame = 121; frame <= 144; frame++) sample(frame)
  assert(beach.front[at(-0.05)] > 0.65 && c[at(-0.05)] > 0.6)
  const run = at(0.42)
  const before = c[run]
  for (let frame = 145; frame <= 156; frame++) sample(frame)
  assert(depth[run] > 0.01 && v[run] > 0.35 && c[run] > before + 0.25)
  assert(beach.front[at(-0.05)] < 0.1)
  beach.dispose()
})

test('small crests advance through the same transect, vary in height and spill mainly in the shallows', () => {
  function run(z) {
    const y = land(-2, z),
      c = coefficients(-2, z),
      info = {}
    const records = [],
      crests = []
    let foam = 0
    // Two minutes of ordinary surf, including quiet stretches between groups.
    for (let k = 0; k < 7200; k++) {
      const t = k / 60,
        d = seaLevel(c, t, info) - y
      records.push(info.swell)
      if (breakerStrength(info.swell, info.rate, d, y) > 0.35) foam++
      if (
        k > 1 &&
        records[k - 1] > 0.02 &&
        records[k - 2] < records[k - 1] &&
        records[k - 1] > info.swell &&
        (!crests.length || k / 60 - crests.at(-1).t > 1.2)
      )
        crests.push({ t: (k - 1) / 60, height: records[k - 1] })
    }
    return { crests, foam }
  }
  const outside = run(-7),
    middle = run(-4),
    inside = run(-2)
  assert(outside.foam === 0 && inside.foam > 90 && inside.foam > middle.foam)
  const spacing = inside.crests.slice(1).map((e, i) => e.t - inside.crests[i].t)
  const heights = inside.crests.map((q) => q.height)
  assert(heights.length > 26 && Math.max(...heights) > 1.9 * Math.min(...heights))
  assert(Math.max(...spacing) - Math.min(...spacing) > 1.6)
  const tracked = middle.crests.filter((p) =>
    inside.crests.some((q) => q.t - p.t > 0.65 && q.t - p.t < 1.88),
  )
  assert(tracked.length >= middle.crests.length * 0.84)
})
test('the rendered wave sequence erases a footprint as its swash reaches the sand', () => {
  const memory = new SurfaceMemory({ sample: () => 0, level: tide })
  const walker = { x: 1, z: 3, lift: 0 }
  memory.step(walker, 0, 10)
  memory.stepAt(0, 0.1, 0, 1, 0)
  assert.equal(memory.prints.length, 1)
  const shape = memory.prints[0].shape
  for (let k = 1; k <= 1200; k++) memory.step(walker, k / 60, 10)
  assert(shape > 0.5 && memory.eroded === 1 && memory.prints.length === 0)
})
