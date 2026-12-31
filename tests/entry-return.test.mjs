import assert from 'node:assert/strict'
import test from 'node:test'
import { Scene } from 'three'
import { cascadeFoam } from '../src/cascade-foam.js'
import { creekWater, creekRows } from '../src/creek-water.js'
import { advanceEntry, newEntry, rate, sectors } from '../src/entry-flow.js'
import { flightAt, poolReturns } from '../src/entry-return.js'
import { pool } from '../src/jungle-creek.js'
import { ledgeFront, ledgeHeight } from '../src/falls-rock.js'
import { entryProfile, stoneEntry } from '../src/stone-entry.js'
import { motionTag } from '../gpu/motion-inputs.js'

// A low throw from the wading approach, across the shallow gravel shelf.
const x = 11.179, z = 22.25
const profile = entryProfile(3.052, -4.669, 0, .2738, {
  seed: 1013904242, radius: .03538, halfHeight: .03404,
  spin: -8.985, angle: .201, waterVx: -.092, waterVz: -.068,
})
const wake = { moving() {}, hit() {} }

test('the rim separates above connected water and every lifted parcel comes back once', () => {
  const e = newEntry(x, .5, z, 0, profile)
  const water = { level: () => .5, land(a, b, vx, vy, vz, volume) {
    assert(vy < 0)
    returned += volume
  } }
  let returned = 0, emitted = 0, partial = 0, wide = 0
  const early = [], late = []
  for (let tick = 1; tick <= rate; tick++) {
    advanceEntry(e, tick / rate, wake, d => {
      emitted += d.volume
      if (d.t < .09) early.push(d.r)
      if (d.t > .2) late.push(d.r)
    }, water)
    for (const p of e.sheets[0]?.nodes ?? []) if (p.live && p.torn) {
      if (p.opening > .05 && p.opening < .5) partial++
      if (p.opening > .6) wide++
    }
  }
  assert(partial > 0 && wide > 0)
  const mean = a => a.reduce((s, r) => s + r, 0) / a.length
  assert(mean(late) > 1.2 * mean(early))
  assert(returned > emitted && emitted > .1 * e.volume)
  assert(Math.abs(returned + emitted - e.volume) < 1e-12)
})

test('a tear separates the upper edges of a drawn strip while the foot stays joined', () => {
  const entry = stoneEntry(new Scene(), {}, { level: () => .5 })
  entry.start(x, z, 0, profile)
  entry.step(.2, wake)
  assert.equal(motionTag(entry.mesh), 0)
  const { index, attributes: { position }, drawRange } = entry.mesh.geometry
  const drawn = new Set(index.array.subarray(0, drawRange.count))
  function gap(a) {
    return Math.hypot(position.getX(a) - position.getX(a + 1),
      position.getY(a) - position.getY(a + 1), position.getZ(a) - position.getZ(a + 1))
  }
  let split = 0
  for (let i = 0; i < sectors - 1; i++) {
    const root = 3 * i + 2, rim = root + 5 * sectors * 3
    if (drawn.has(rim) && drawn.has(rim + 1) && gap(root) < 1e-6 && gap(rim) > .003) split++
  }
  assert(split > 0)
})

test('fine mist loses speed first and a bead hits between ticks without an extra kick', () => {
  const d = { x, y: .55, z, t: 1 + Number.EPSILON, vx: 2, vy: .1, vz: .22, r: .004, volume: 2.68e-7 }
  const fine = {}, large = {}
  flightAt({ ...d, r: .0012 }, .12, fine)
  flightAt(d, .12, large)
  assert(fine.x < large.x && fine.vx < large.vx && large.vy < 0)
  const hits = [], rings = []
  const creek = { cascade: { obstacles: [], strikes: [] }, level: () => .5, inPool: () => true }
  const rain = poolReturns({ creek }, { disturb: (...a) => rings.push(a) }, () => {}, assert.fail)
  function run(bead) {
    rain.launch(bead)
    for (let i = 0; i <= 20; i++) {
      rain.begin(1 + i / 60, (...a) => hits.push(a))
      rain.advance()
    }
    assert(bead.landed)
  }
  run(d)
  assert.equal(hits.length, 1)
  assert.equal(rings.length, 1)
  const [a, b, impulse, , , mx, mz] = hits[0]
  assert(impulse > 0 && mx > 0 && mz > 0)
  assert.deepEqual(rings[0].slice(0, 2), [a, b])
  let low = 0, high = .25
  for (let i = 0; i < 16; i++) {
    const mid = .5 * (low + high)
    flightAt(d, mid, large)
    if (large.y > .5) low = mid
    else high = mid
  }
  assert(Math.abs(large.x - a) < .001)
  creek.cascade.obstacles.push({ x, y: .55, z, rx: .08, ry: .08, rz: .08 })
  run({ ...d, landed: false })
  assert.equal(hits.length, 1)
  creek.cascade.obstacles.length = 0
  const pending = { ...d, landed: false }
  rain.launch(pending)
  rain.reset()
  rain.advance()
  assert(pending.landed && hits.length === 1)
})

test('stone rain inside the recess reaches the pool once, but rain from above lands on the lip', () => {
  const image = { width: 516, height: creekRows, data: new Uint8Array(516 * creekRows * 4) }
  const creek = creekWater({ image }, 413993), hits = []
  const rain = poolReturns({ creek }, { disturb() {} }, () => {}, assert.fail)
  const z = 21, x = ledgeFront(1, z) + .005
  const inside = { x, y: .62, z, t: 0, vx: 0, vy: -5.4, vz: 0, r: .004, volume: 2.68e-7 }
  const above = { ...inside, y: ledgeHeight(1, x, z) + .015 }
  rain.launch(inside)
  rain.launch(above)
  for (let i = 1; i <= 10; i++) {
    rain.begin(i / 60, (...a) => hits.push(a))
    rain.advance()
    if (i === 1) assert(above.landed && !inside.landed)
  }
  assert(inside.landed)
  assert.equal(hits.length, 1)
  assert.deepEqual(hits[0].slice(0, 2), [x, z])
})

function replay(hz) {
  const image = { width: 516, height: creekRows, data: new Uint8Array(516 * creekRows * 4) }
  const creek = creekWater({ image }, 12345)
  const swash = { creek, level: (a, b) => creek.level(a, b, .5) }
  const drops = [], rings = [], samples = []
  const wavelets = { wake, disturb: (...a) => rings.push(a) }
  const rain = poolReturns(swash, wavelets, d => drops.push(d), assert.fail)
  const scene = new Scene()
  const entry = stoneEntry(scene, {}, swash, rain)
  const foam = cascadeFoam(new Scene(), scene, {}, creek)
  creek.advance(1, pool)
  entry.start(x, z, 1, profile)
  creek.splash(x, z, profile.power, profile)
  for (let i = 1; i <= hz; i++) {
    const time = 1 + i / hz
    creek.advance(time, pool)
    entry.step(time, wake)
    foam.step(time, pool, true)
    if (i % (hz / 6)) continue
    const { instanceCount, attributes: { parcel } } = foam.suds.geometry
    let caps = 0
    for (let j = 0; j < instanceCount; j++)
      if (Math.hypot(parcel.getX(j) - x, parcel.getZ(j) - z) < .9) caps++
    samples.push([caps, creek.level(x, z, 0), creek.boil(x, z), entry.mesh.geometry.drawRange.count])
  }
  assert(drops.length > 100 && drops.every(d => d.landed))
  assert(rings.length > 20 && rings.every(([, , strength, drop]) => strength <= .32 && drop))
  assert(!entry.mesh.visible && !samples[0][0] && samples[2][0] > 5 && samples.at(-1)[0] < samples[2][0])
  return { samples, rings }
}

test('sheet return, capillary rings and pool bubble caps agree at three display rates', () => {
  const ref = replay(60)
  for (const hz of [30, 144]) assert.deepEqual(replay(hz), ref)
})
