import assert from 'node:assert/strict'
import test from 'node:test'
import { Scene } from 'three'
import { cascadeFoam } from '../src/cascade-foam.js'
import { creekWater, creekRows, creekTop } from '../src/creek-water.js'
import { falls, landing, pool } from '../src/jungle-creek.js'
import { pocketCapacity } from '../src/plunge-air.js'

function setup() {
  const image = { width: 288, height: creekRows, data: new Uint8Array(288 * creekRows * 4) }
  const updates = new Map()
  const creek = creekWater({ image, userData: { updateRects: updates } })
  const foam = cascadeFoam(new Scene(), new Scene(), {}, creek)
  const flow = { strikes: [] }
  function step(tick, enabled = true) {
    flow.tick = tick
    foam.step(tick / 60, pool, enabled, flow)
  }
  const key = (creekTop + 66) * image.width + 192
  return { creek, foam, flow, step, strip: () => updates.get(key)?.source, image }
}

const jet = { i: 0, stage: 2, x: landing, y: falls.y, z: falls.z,
  vx: -1.1, vy: -3.4, vz: .05, volume: .0018, rough: .8 }

test('a single strike entrains air, dives to the lower layers, resurfaces and vents without another hit', () => {
  const { flow, foam, step, strip } = setup()
  flow.strikes.push(jet)
  const { stats, bubbles } = foam
  let deepest = 0, previous = 0, rising = 0, caps = 0, peak = 0
  const layers = [0, 0, 0, 0]
  for (let i = 0; i < 165; i++) {
    step(i)
    const { parcel } = bubbles.geometry.attributes
    assert.equal(stats.dives, 0)
    if (!i) assert(stats.entrained > 4 && !stats.surfaced)
    if (stats.entrained) {
      const d = falls.y - parcel.getY(0)
      if (d + .001 < previous) rising++
      deepest = Math.max(deepest, d)
      previous = d
      if (i % 5 === 0) strip().forEach((q, j) => { layers[j % 4] += q })
    }
    caps = Math.max(caps, stats.surfaced)
    peak = Math.max(peak, stats.entrained)
  }
  assert(peak < pocketCapacity && caps > 0 && rising > 15)
  assert(deepest > .085 && layers.every(n => n > 0))
  assert.equal(stats.surfaced + stats.entrained, 0)
  assert(strip().every(q => q === 0))
})

test('grazing, interrupted and returning water cannot start a plunge', () => {
  for (const alt of [{ vy: -.2 }, { vy: 3 }, { stage: 1 }, { secondary: true, returning: true }]) {
    const { flow, step, foam, strip } = setup()
    flow.strikes.push({ ...jet, ...alt })
    step(0)
    assert.equal(foam.stats.entrained, 0)
    assert.equal(strip(), undefined)
  }
})

test('clearing and replaying the column preserves the current map and atlas boundaries', () => {
  const { flow, step, creek, strip, image } = setup()
  const saved = image.data.slice()
  flow.strikes.push(jet)
  step(0)
  const initial = strip().slice()
  assert(initial.some(q => q > 0))
  step(0, false)
  assert.deepEqual(image.data, saved)
  step(0)
  assert.deepEqual(strip(), initial)
  creek.reset()
  assert(strip().every(q => q === 0))
})

test('the real hydrograph thins the plume and its returning caps without exhausting the batch', () => {
  function measure(end, stride) {
    const { creek, foam, strip } = setup()
    let submerged = 0, surfaced = 0
    for (let i = -180; i <= 0; i += stride) {
      const t = end + i / 60
      creek.advance(t, pool)
      foam.step(t, pool, true)
      const { entrained, surfaced: caps } = foam.stats
      assert(entrained + caps < pocketCapacity)
      if (i <= -60) continue
      submerged += entrained * stride / 60
      surfaced += caps * stride / 60
    }
    return { submerged, surfaced, volume: strip().slice() }
  }
  const full = measure(8.3, 1), mid = measure(87.2, 1), low = measure(150, 1)
  assert(full.submerged > mid.submerged && mid.submerged > low.submerged && low.submerged > 0)
  assert(full.surfaced > mid.surfaced && mid.surfaced > low.surfaced && low.surfaced > 0)
  assert.deepEqual(mid.volume, measure(87.2, 2).volume)
})
