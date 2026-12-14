import { swellTest as test, raw } from './swell-fixture.mjs'
import assert from 'node:assert/strict'
import { seaGrid, train } from '../src/wave-layout.js'
import { coefficients, seaLevel, tide, breakerStrength } from '../src/surf.js'
import { land } from '../src/coast.js'
import { SurfaceMemory } from '../src/impressions.js'
test('the temporal atlas joins across row boundaries and at the end of the sequence', () => {
  const { width: w, height: h } = seaGrid
  assert.equal(raw.length, w * h * 12)
  for (let j = 0; j < h; j++) {
    const i = 3 * ((j + 3 * h) * w + w - 1),
      k = 3 * (3 * h + ((j + 1) % h)) * w
    assert.equal(raw.compare(raw, k, k + 3, i, i + 3), 0)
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
test('small crests advance through the same transect, vary in height and spill mainly in the shallows', () => {
  function run(z) {
    const y = land(-2, z),
      c = coefficients(-2, z),
      info = {}
    const records = [],
      crests = []
    let foam = 0
    for (let k = 0; k < 3600; k++) {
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
  assert(outside.foam === 0 && inside.foam > 65 && inside.foam > middle.foam)
  const spacing = inside.crests.slice(1).map((e, i) => e.t - inside.crests[i].t)
  const heights = inside.crests.map((q) => q.height)
  assert(heights.length > 13 && Math.max(...heights) > 1.9 * Math.min(...heights))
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
