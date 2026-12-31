import assert from 'node:assert/strict'
import test from 'node:test'
import { BufferAttribute } from 'three'
import { rockSheets, levels, strips, impactStrips } from '../src/rock-sheets.js'
import { sheetRows, webLimit } from '../src/rock-webs.js'
import { tide } from '../src/surf.js'
import { swellTest } from './swell-fixture.mjs'

function strike({
  speed = 1.24,
  along = 0,
  high = false,
  split = false,
  rise = 0.18,
  water = 0.04,
  origin = -2,
  copies = 1,
} = {}) {
  const drops = [],
    wet = [],
    air = []
  const profile = new Float32Array((strips + 1) * levels)
  if (!high)
    for (let i = 0; i <= (split ? strips / 2 : strips); i++)
      profile.fill(-Infinity, i * levels + 9, (i + 1) * levels)
  const impacts = Array.from({ length: copies }, (_, i) => ({
    x: (i - (copies - 1) / 2) * 0.45,
    y: 0,
    z: origin,
    nx: 0,
    nz: -1,
    steep: 1,
    floor: 0,
    profile,
  }))
  const shore = {
    w: 48,
    pages: 1,
    last: 0,
    rocks: { impacts, at: (x, z) => (z > origin && x < 0.08 ? [0, high ? 0.49 : 0.165] : null) },
    contact: {
      signal: new Uint8Array(4 * 48 * 36).fill(128 + Math.round(252 * rise)),
      splash: (...hit) => wet.push(hit),
    },
    level: () => water,
    bubbles: (...hit) => air.push(hit),
    velocityX: new Float32Array(48 * 36).fill(along),
    velocityZ: new Float32Array(48 * 36).fill(speed),
  }
  const sand = []
  const sheets = rockSheets(shore, (...hit) => sand.push(hit))
  const pos = new BufferAttribute(new Float32Array(impactStrips * sheetRows * 6), 3),
    film = pos.clone()
  function step(t) {
    shore.last = t
    sheets.step(t, { x: 0, z: 0 }, (d) => drops.push(d))
    return sheets.write(pos, film, sheetRows)
  }
  step(0)
  step(0.07)
  return { sheets, step, pos, film, air, wet, drops, shore, sand }
}

test('only a rising, wet, direct wall strike throws an airborne web', () => {
  for (const settings of [
    { speed: 0.58 },
    { speed: 0.24, along: 1.9 },
    { speed: -1.2 },
    { rise: 0 },
    { water: 0 },
  ]) {
    const { step, sheets, drops } = strike(settings)
    for (let n = 1; n < 16; n++) step(0.07 + n / 30)
    assert.equal(sheets.webs.length, 0)
    assert.equal(drops.length, 0)
  }
})

test('a low lip passes fluid over the crown while a high wall reflects it', () => {
  for (const high of [false, true]) {
    const { step, sheets, drops, pos, film, shore } = strike({ high })
    const w = sheets.webs[0],
      p = w.points[strips / 2]
    assert.equal(w.rows, 4)
    assert(high ? p.vz < 0 : p.vz > 0)
    const y = p.y,
      vy = p.vy
    assert.equal(step(0.07 + 0.1), 2 * strips)
    assert(Math.abs(p.y - y - 0.1 * (vy - 4.905 * 0.1)) < 1e-6)
    assert(high ? p.z < -2 : p.z > -2)
    assert.equal(w.rows, 10)
    assert.equal(drops.length, 0, 'a uniformly moving sheet has no stretching links')
    assert(pos.array.every(Number.isFinite))
    assert(film.getZ(strips * 2 * sheetRows) > 7)
    const prev = pos.array.slice()
    step(0.07 + 0.1)
    assert.deepEqual(pos.array, prev)
    shore.contact.signal.fill(128)
    step(0.24)
    assert.equal(w.rows, 10, 'a lull cuts off the supply')
    step(0)
    assert.equal(sheets.webs.length, 0)
  }
})

test('the same rising flux produces the same parcel paths at 12 and 60 Hz', () => {
  function replay(fps) {
    const { sheets, step } = strike()
    for (let i = 1; i <= fps / 6; i++) step(0.07 + i / fps)
    const w = sheets.webs[0]
    return w.points.slice(0, w.rows * (strips + 1)).map(({ x, y, z, volume }) => [x, y, z, volume])
  }
  assert.deepEqual(replay(12), replay(60))
})

test('neighbouring flows split at a step in the crown and shed drops out of their volume', () => {
  const { step, sheets, drops, shore } = strike({ split: true })
  const w = sheets.webs[0]
  const volume = () => w.points.slice(0, w.rows * (strips + 1)).reduce((v, p) => v + p.volume, 0)
  const start = volume() + drops.reduce((v, d) => v + (4 * Math.PI * d.r ** 3) / 3, 0)
  shore.contact.signal.fill(128)
  step(0.16)
  assert(drops.length > 0 && drops.every((d) => d.r > 0.001 && d.r <= 0.006 && Number.isFinite(d.vy)))
  assert(w.points.some((p) => p.torn))
  assert(
    Math.abs(start - volume() - drops.reduce((v, d) => v + (4 * Math.PI * d.r ** 3) / 3, 0)) < 1e-10,
  )
})

test('a falling web splits across exposed rock and moving water and lands once', () => {
  const { step, sheets, wet, air, shore } = strike()
  shore.contact.signal.fill(128)
  for (let j = 1; j <= 12; j++) step(0.07 + j / 16)
  const w = sheets.webs[0]
  assert(w.points.some((p) => p.hit === 1) && w.points.some((p) => p.hit === 2))
  assert(wet.some(([x, y, z]) => z > -2 && x < 0.08 && y > 0.04))
  assert(air.some(([x, z]) => x >= 0.08 && z > -2))
  const amounts = [wet.length, air.length]
  for (let j = 13; j <= 32; j++) step(0.07 + j / 16)
  assert.deepEqual([wet.length, air.length], amounts)
  assert.equal(sheets.fans.length, 0)
  assert.equal(w.rows, 0)
})

test('concurrent jets remain visible alongside the climbing films', () => {
  const { step, sheets, film } = strike({ copies: 14 })
  const drawn = step(0.14)
  assert.equal(drawn, (12 + 14) * strips)
  // Continued pressure supplies more film while the first wave falls.
  step(0.34)
  step(0.54)
  assert.equal(sheets.webs.length, webLimit)
  assert(film.array.every(Number.isFinite))
  sheets.reset()
  assert.equal(sheets.webs.length, 0)
})

test('the pressure feed can outlast the attached fan and stops on reversal', () => {
  const { step, sheets, shore } = strike()
  for (let j = 1; j <= 36; j++) step(0.07 + j / 60)
  assert.equal(sheets.fans.length, 0)
  const count = () => sheets.webs.reduce((n, w) => n + w.rows, 0)
  const before = count()
  assert(before > 2 * sheetRows)
  shore.velocityZ.fill(-1)
  step(0.73)
  assert.equal(count(), before)
})

test('exposed beach receives the return in the sand wetness system', () => {
  const { step, shore, sand } = strike({ origin: 0 })
  shore.contact.signal.fill(128)
  for (let j = 1; j <= 12; j++) step(0.07 + j / 16)
  assert(sand.length > 0)
  assert(sand.every(([x, z, r, t]) => x >= 0.08 && z > 0 && r > 0 && t > 0.07))
})

test('the visible froth follows the parcel and can refloat without depositing twice', () => {
  const { sheets, shore, step, wet } = strike()
  shore.contact.signal.fill(128)
  const field = () => new BufferAttribute(new Float32Array(4 * sheets.capacity), 4)
  const clouds = { parcel: field(), roll: field(), foam: field() }
  const count = sheets.froth(clouds, 0)
  assert(count > 0 && count <= sheets.capacity)
  for (let j = 0; j < count; j++) {
    const { parcel, roll, foam } = clouds
    assert(Math.abs(Math.hypot(roll.getX(j), roll.getY(j), roll.getZ(j)) - 1) < 1e-6)
    assert(parcel.getW(j) > 0 && foam.getW(j) === -2)
    assert(foam.getY(j) >= 1 && foam.getY(j) * parcel.getW(j) < 0.1)
  }
  const points = sheets.webs[0].points
  const second = strips + 1
  assert(points[second].link && clouds.foam.getY(second) > 1)
  for (const [coord, getter] of [
    ['x', 'getX'],
    ['y', 'getY'],
    ['z', 'getZ'],
  ]) {
    const mid = (points[0][coord] + points[second][coord]) / 2
    assert(Math.abs(clouds.parcel[getter](second) - mid) < 1e-6)
  }
  step(0.14)
  for (let j = 1; j <= 11; j++) step(0.14 + j / 16)
  const attached = sheets.webs[0].points.find((p) => p.volume && p.hit === 1)
  assert(attached)
  const doses = wet.length
  shore.level = () => 0.24
  step(0.9)
  assert.equal(attached.hit, 2)
  assert.equal(attached.y, 0.24)
  assert.equal(wet.length, doses)
  sheets.reset()
  assert.equal(sheets.froth(clouds, 0), 0)
})

function driftingParcel() {
  const hit = strike()
  hit.shore.contact.signal.fill(128)
  const { points } = hit.sheets.webs[0]
  for (const q of points) q.volume = 0
  const p = points[0]
  Object.assign(p, { x: 0, z: -2.01, y: 0.04, hit: 2, air: 1, volume: 1e-6, vx: 0, vz: 1.24 })
  return { ...hit, p }
}

test('drifting foam strands outside a steep face until water clears it', () => {
  const { sheets, step, shore, air, wet, sand, p } = driftingParcel()
  const impacts = [air.length, wet.length, sand.length]
  const { volume } = p
  shore.level = (x, z) => (z > -2 ? 0.055 : 0.04)
  step(0.07 + 1 / 60)
  assert.equal(p.hit, 1)
  assert(p.z < -2, 'the anchor must not sink into the wall')
  assert.equal(p.y, 0.04)
  const field = () => new BufferAttribute(new Float32Array(4 * sheets.capacity), 4)
  const clouds = { parcel: field(), roll: field(), foam: field() }
  assert.equal(sheets.froth(clouds, 0), 1)
  assert(clouds.parcel.getZ(0) < -2)
  assert.equal(clouds.foam.getZ(0), 1)
  shore.level = () => 0.08
  step(0.07 + 2 / 60)
  assert.equal(p.hit, 1)
  assert(p.z < -2)
  assert.equal(p.y, 0.08)
  shore.level = () => 0.18
  step(0.07 + 3 / 60)
  assert.equal(p.hit, 2)
  assert(p.z > -2)
  assert.equal(p.y, 0.18)
  assert.equal(p.volume, volume)
  assert.deepEqual([air.length, wet.length, sand.length], impacts)
})

test('drifting foam still reaches a low shelf or passes under an overhang', () => {
  for (const [span, state, elevation] of [
    [[0, 0.065], 1, 0.065],
    [[0.12, 0.23], 2, 0.04],
    [[0, 0.03], 2, 0.04],
  ]) {
    const { step, shore, p } = driftingParcel()
    shore.rocks.at = (x, z) => (z > -2 ? span : null)
    step(0.07 + 1 / 60)
    assert(p.z > -2)
    assert.equal(p.hit, state)
    assert.equal(p.y, elevation)
  }
})

swellTest('landed parcels reuse only the offshore forcing at the current anchor', () => {
  const { sheets, shore, step } = strike()
  let water = 0.04
  let anchored = 0,
    fresh = 0
  const anchors = new Set()
  const seen = new WeakSet()
  shore.level = (x, z, t, offshore) => {
    if (offshore) {
      // Keep sampling the current tide, even when the wet pool changes.
      assert.equal(offshore(t), tide(x, z, t))
      const key = x + ':' + z
      if (seen.has(offshore)) anchored++
      else fresh++
      anchors.add(key)
      seen.add(offshore)
    }
    return water
  }
  shore.contact.signal.fill(128)
  for (let j = 1; j <= 12; j++) step(0.07 + j / 16)
  assert(anchored > fresh && fresh > 0)
  const p = sheets.webs[0].points.find((p) => p.volume && p.hit === 1)
  assert(p)
  const { x, z } = p
  water = 0.24
  step(0.9)
  assert.equal(p.hit, 2)
  assert(x !== p.x || z !== p.z)
  anchors.clear()
  water = 0.04
  step(0.95)
  step(1)
  assert.equal(p.hit, 1)
  assert(anchors.has(p.x + ':' + p.z))
})
