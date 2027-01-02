import assert from 'node:assert/strict'
import test from 'node:test'
import { Scene } from 'three'
import { cascadeFoam } from '../src/cascade-foam.js'
import { land } from '../src/coast.js'
import { creekWater, creekRows, creekTop } from '../src/creek-water.js'
import { falls, landing, pool } from '../src/jungle-creek.js'
import { plumeWidth, plungeAir, plungeVolume, pocketCapacity } from '../src/plunge-air.js'

function setup() {
  const image = { width: 384, height: creekRows, data: new Uint8Array(384 * creekRows * 4) }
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

test('the same fine air spreads into a wider, less opaque cloud at depth', () => {
  const width = plumeWidth, height = 64, updates = new Map()
  const atlas = { image: { width, height, data: new Uint8Array(4 * width * height) },
    userData: { updateRects: updates } }
  const volume = plungeVolume(atlas, 0, 0)
  function sample(depth) {
    volume.scatter(landing, falls.z, depth, .002, 1)
    volume.publish(true)
    let area = 0, peak = 0, mass = 0
    for (const byte of updates.get(0).source) {
      if (!byte) continue
      area++
      peak = Math.max(peak, byte)
      mass += byte / (255 - byte)
    }
    return { area, peak, mass }
  }
  const shallow = sample(.035), deep = sample(.525)
  assert(deep.area >= 2 * shallow.area && shallow.peak > 2 * deep.peak)
  assert(Math.abs(deep.mass / shallow.mass - 1) < .06)
})

test('a single strike carries air through eight layers and back to the surface above the gravel', () => {
  const { flow, foam, step, strip, creek } = setup()
  flow.strikes.push(jet)
  const { stats, bubbles, suds } = foam
  // Each radius is distinct in this strike and stays constant through
  // emergence. Instance indices change as shallower bubbles surface.
  const deep = new Map(), returned = new Set()
  const layers = Array(8).fill(0)
  for (let i = 0; i < 330; i++) {
    step(i)
    const { parcel } = bubbles.geometry.attributes
    assert.equal(stats.dives, 0)
    if (!i) assert(stats.entrained > 4 && !stats.surfaced)
    for (let j = 0; j < stats.entrained; j++) {
      const x = parcel.getX(j), y = parcel.getY(j), z = parcel.getZ(j), r = parcel.getW(j)
      const depth = creek.level(x, z, falls.y) - y
      assert(depth > 0 && y - r >= land(x, z))
      if (depth > .44) deep.set(r, depth)
      else if (deep.has(r)) {
        assert(Math.abs(depth - deep.get(r)) < .02)
        deep.set(r, depth)
      }
    }
    const caps = suds.geometry.attributes.parcel
    for (let j = suds.geometry.instanceCount - stats.surfaced; j < suds.geometry.instanceCount; j++) {
      const r = caps.getW(j)
      if (deep.get(r) < .01) returned.add(r)
    }
    if (stats.entrained && i % 5 === 0) {
      // Two RGBA tiles sit side by side in each row of the same upload.
      const bytes = strip(), half = 2 * plumeWidth
      for (let row = 0; row < bytes.length; row += 2 * half)
        for (let j = 0; j < half; j++) {
          layers[j % 4] += bytes[row + j]
          layers[4 + j % 4] += bytes[row + half + j]
        }
    }
  }
  assert(deep.size > 0 && returned.size === deep.size)
  assert(layers.every(n => n > 0))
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

test('a second falling jet can turn a rising pocket back down until it moves away', () => {
  const { creek } = setup()
  const pockets = plungeAir(creek)
  const pulse = [{ ...jet, vx: 0, vy: -1.6, vz: 0 }]
  // Follow the original cohort only. The second strike delivers momentum
  // to the real pool grid, without adding any new pockets to this sample.
  function track(offset, volume, current = creek.jetDrift) {
    creek.reset()
    pockets.reset()
    creek.cascade.advance = (tick, level, strike) => {
      if (tick >= 38 && tick < 48)
        strike(landing, falls.z + offset, .0034, .4, .6, 0, 0, volume)
    }
    let radius, nearest = Infinity, surfaced = false
    const depths = [], stats = {}
    const caps = { add(x, y, z, r) { if (r === radius) surfaced = true } }
    for (let i = 0; i < 180; i++) {
      creek.advance(i / 60, pool)
      pockets.advance(i, i ? [] : pulse, .32, current, [])
      pockets.publish({ add(x, y, z, r) {
        const distance = (x - landing) ** 2 + (z - falls.z) ** 2
        if (i === 36 && distance < nearest) {
          nearest = distance
          radius = r
        }
        if (r === radius) depths[i] = creek.level(x, z, falls.y) - y
      } }, caps, stats)
    }
    assert(surfaced)
    assert.equal(stats.surfaced + stats.entrained, 0)
    return depths
  }
  const core = track(0, .001)
  const wave = track(0, 0)
  const aside = track(.7, .001)
  const horizontal = track(0, .001, (x, z, out) => creek.jetDrift(x, z, out))
  assert(core[37] < core[36] && core[47] > core[37] + .02 && core[61] < core[47])
  assert(wave[47] < wave[37] && aside[47] < aside[37])
  assert(Math.abs(horizontal[47] - wave[47]) < 1e-9)
  assert.deepEqual(track(0, .001), core)
})

test('leaving the pool clears the downward carrier before re-entry', () => {
  const { creek } = setup()
  creek.cascade.advance = (tick, level, strike) => {
    if (!tick) strike(landing, falls.z, .0034, .4, .6, 0, 0, .001)
  }
  const drift = {}
  function sample() {
    assert(creek.jetDrift(landing, falls.z, drift, true))
    return drift.downFlux
  }
  creek.advance(0, pool)
  assert(sample() > 0)
  creek.advance(1 / 60, { x: pool.x - 20, z: pool.z })
  assert.equal(sample(), 0)
  creek.advance(2, pool)
  assert.equal(sample(), 0)
})

test('the bottom turn carries the same cloud in the direction of the incoming jet', () => {
  const { creek } = setup()
  const pockets = plungeAir(creek)
  const pulse = [{ ...jet, volume: .003, vx: 0, vy: -3.5, vz: 0 }]
  function track(side, bed, volume = .00009) {
    creek.reset()
    pockets.reset()
    creek.cascade.advance = (tick, level, strike) => {
      if (tick < 0 || tick >= 12) return
      for (let j = 0; j < 18; j++)
        strike(landing, falls.z, .00009 * 3.5, .5, .7, 0, .00009 * side, volume)
    }
    const current = (x, z, out, submerged, near) => creek.jetDrift(x, z, out, submerged, bed && near)
    const centres = []
    for (let i = 0; i <= 48; i++) {
      creek.advance(i / 60, pool)
      pockets.advance(i, i < 5 ? pulse : [], 1, current, [])
      if (i !== 10 && i !== 48) continue
      let sum = 0, count = 0
      pockets.publish({ add(x, y, z) {
        sum += z - falls.z
        count++
      } }, { add() {} }, {})
      assert(count > 50)
      centres.push(sum / count)
    }
    return centres
  }
  for (const side of [-1.35, 1.35]) {
    const still = track(side, false), moving = track(side, true)
    assert.equal(still[0], moving[0], 'no bottom transport during the initial dive')
    assert((moving[1] - still[1]) * Math.sign(side) > .006)
    assert.deepEqual(track(side, true), moving)
  }
  assert.deepEqual(track(1.35, true, 0), track(1.35, false, 0), 'waves alone have no bed jet')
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
    let submerged = 0, surfaced = 0, deep = 0, large = 0
    for (let i = -180; i <= 0; i += stride) {
      const t = end + i / 60
      creek.advance(t, pool)
      foam.step(t, pool, true)
      const { entrained, surfaced: caps } = foam.stats
      assert(entrained + caps < pocketCapacity)
      // Compare the same 30 observations at both display rates.
      if (i <= -60 || i % 2) continue
      submerged += entrained
      surfaced += caps
      const { attributes, instanceCount } = foam.bubbles.geometry
      const { parcel, shape } = attributes
      for (let j = instanceCount - entrained; j < instanceCount; j++) {
        const level = creek.level(parcel.getX(j), parcel.getZ(j), falls.y)
        const depth = level - parcel.getY(j)
        if (depth > .32) deep++
        if (parcel.getW(j) > .005) large++
        // Rising bubbles flatten without losing volume until the
        // surface intersects them. The mesh axes are radius multiples.
        if (depth > parcel.getW(j)) {
          const ratio = shape.getX(j) * shape.getY(j) * shape.getZ(j)
          assert(Math.abs(ratio - 1) < 1e-6)
        }
      }
    }
    assert(large > .01 * submerged && large < .15 * submerged)
    return { submerged, surfaced, deep, large, volume: strip().slice() }
  }
  const full = measure(8.3, 1), mid = measure(87.2, 1), low = measure(150, 1)
  assert(full.submerged > mid.submerged && mid.submerged > low.submerged && low.submerged > 0)
  assert(full.surfaced > mid.surfaced && mid.surfaced > low.surfaced && low.surfaced > 0)
  assert(full.deep > mid.deep && mid.deep > low.deep)
  assert.deepEqual(mid, measure(87.2, 2))
})
