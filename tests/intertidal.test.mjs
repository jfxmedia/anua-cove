import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BufferAttribute } from 'three'
import { swellTest } from './swell-fixture.mjs'
import { clearWave, sendWave } from '../src/sets.js'
import { land } from '../src/coast.js'
import { coefficients, seaLevel, tide } from '../src/surf.js'
import { levels, rockProfile, rockSheets, strips, fanStrips } from '../src/rock-sheets.js'
import { RockFlow } from '../src/rock-flow.js'
import { TidePool, poolWeight } from '../src/tide-pool.js'
import { sandBounds } from '../src/wave-layout.js'

test('the sandy run-up rounds off inland without narrowing the incoming bore', () => {
  const { left, width, south, span } = sandBounds
  for (const x of [left + 0.9, left + width - 0.9]) {
    const weight = (z) => poolWeight(x, z, sandBounds)
    assert.equal(weight(-1), 1)
    assert.equal(weight(0), 1)
    assert(weight(1.5) > weight(2.5) && weight(2.5) > weight(3.5))
    assert(weight(3.5) > 0)
    assert.equal(weight(south + span), 0)
  }
  assert.equal(poolWeight(-1, 3.5, sandBounds), 1)
})

swellTest('A separated set loses depth and breaking energy while the sea keeps its full pulse', (ctx) => {
  ctx.after(clearWave)
  const launch = 23
  assert(sendWave(launch))
  const x = -3.1,
    z = 1
  const high = coefficients(x, z),
    supplied = high.slice()
  supplied[17] = 0
  const full = {},
    sheet = {}
  // Follow the incident maximum at this bank and its falling shoulder.
  const bed = land(x, z)
  let peak = -Infinity,
    arrival = 0
  for (let k = 0; k <= 100; k++) {
    const t = launch + 5 + k / 50
    const h = seaLevel(supplied, t) - bed
    if (h > peak) {
      arrival = t
      peak = h
    }
  }
  assert(peak > 0.1 && arrival > launch + 5 && arrival < launch + 7)
  for (const t of [arrival, arrival + 0.25]) {
    const depth = seaLevel(high, t, sheet) - bed
    const head = seaLevel(supplied, t, full) - bed
    assert(depth > 0.004 && depth < 0.025 && depth < 0.25 * head)
    assert(sheet.swell < full.swell * 0.25 && Math.abs(sheet.rate) < Math.abs(full.rate) * 0.25)
    assert.equal(tide(x, z, t), seaLevel(high, t, sheet))
  }
  assert.equal(seaLevel(high, launch + 5), seaLevel(supplied, launch + 5))
  const offshore = coefficients(0, -1.6),
    incoming = offshore.slice()
  incoming[17] = 3
  assert.equal(seaLevel(incoming, launch + 4), seaLevel(offshore, launch + 4))
})

swellTest(
  'The sandy gully accepts a bore, drains after the crest and accounts for the exchanged volume',
  (ctx) => {
    ctx.after(clearWave)
    assert(sendWave(16))
    const pool = new TidePool({ at: () => null }, false, sandBounds)
    const x = -1.7,
      z = 1.15,
      initial = pool.model.depth.reduce((a, b) => a + b, 0)
    let peak = 0
    for (let k = 0; k <= 210; k++) {
      const t = 19 + k / 30
      pool.advance(t)
      peak = Math.max(peak, pool.level(x, z, t) - land(x, z))
      if (k === 162) {
        assert(pool.model.v[pool.index(x, z)] < 0)
        assert(pool.level(x, z, t) - land(x, z) < peak / 3)
      }
    }
    const change = (pool.model.depth.reduce((a, b) => a + b, 0) - initial) * pool.dx ** 2
    assert(peak > 0.04 && peak < 0.15, 'peak depth ' + peak)
    assert(pool.level(x, z, 26) < land(x, z))
    assert(Math.abs(change - pool.stats.exchange + pool.stats.infiltrated) < 1e-4)
  },
)

test('Rock contours have circular offsets with no cross-page or row wrap', () => {
  const flow = new RockFlow(32, 48, 2)
  const seeds = [
    [0, 3],
    [16, 16],
    [22, 23],
  ]
  for (const [x, y] of seeds) flow.distance[x + 32 * y] = 0
  flow.bake()
  for (let y = 0; y < 24; y++) {
    for (let x = 0; x < 32; x++) {
      const d = Math.min(...seeds.map(([a, b]) => Math.hypot(x - a, y - b)))
      assert(Math.abs(flow.distance[x + y * 32] - d) < 0.00001)
      assert.equal(flow.distance[x + (24 + y) * 32], 99)
    }
  }
})

const pebble = { x: 0, z: 0, floor: 0, top: 0.05, radius: 0.042 }
function impact(u, v, level = 0.032, sites = [{ ...pebble }], rise = 0.2) {
  const wet = [],
    foam = []
  const signal = new Uint8Array(4 * 48 * 36)
  const shore = {
    rocks: { impacts: sites },
    contact: { signal, splash: (...args) => wet.push(args) },
    w: 48,
    pages: 1,
    last: 0,
    level: () => level,
    velocityX: new Float32Array(48 * 36).fill(u),
    velocityZ: new Float32Array(48 * 36).fill(v),
    bubbles: (...args) => foam.push(args),
  }
  const sheets = rockSheets(shore)
  function step(t, rate = rise) {
    for (const site of sites) signal[4 * site.i + 3] = Math.round(128 + 252 * rate)
    shore.last = t
    sheets.step(t, { x: 0, z: 0 })
  }
  step(0)
  return { wet, foam, sheets, step }
}

test('steady flow past a wet stone stays clear and a fresh rise can strike only once', () => {
  const face = { x: 0, z: 0, y: 0.02, nx: 0, nz: -1, floor: -0.02 }
  for (const site of [{ ...pebble }, face]) {
    const { sheets, foam, wet, step } = impact(0, 0.64, 0.032, [site], 0)
    for (let j = 1; j <= 90; j++) step(j / 30, 0.016 * Math.sin(j / 9))
    assert.equal(sheets.fans.length + wet.length + foam.length, 0)
    step(3.1, 0.18)
    assert.equal(sheets.fans.length, 1)
    const count = wet.length
    assert(count > 0)
    step(4.2, 0.16)
    assert.equal(wet.length, count)
    assert.equal(foam.length, 1)
    step(4.3, -0.1)
    step(4.4, 0.18)
    assert.equal(foam.length, 2)
  }
})

test('Only an exposed, wet obstacle with sufficient normal impact speed releases a fan', () => {
  const wall = { x: 0, z: 0, y: 0.02, nx: 0, nz: -1, floor: -0.02 }
  for (const hit of [
    impact(0, 0.35),
    impact(0, 1, 0),
    impact(0, 1, 0.11),
    impact(1.3, 0.1, 0.04, [{ ...wall }]),
    impact(0, -1, 0.04, [{ ...wall }]),
  ]) {
    assert.equal(hit.sheets.fans.length + hit.wet.length + hit.foam.length, 0)
  }
  assert(impact(0, 1.2, 0.04, [{ ...wall }]).sheets.fans[0].vz < 0)
  assert(impact(0, -1.2).sheets.fans[0].vz < 0)
})

test('A head-on strike rises up a steep face, and wets the stone', () => {
  const wall = { x: 0, z: 0, y: 0.02, nx: 0, nz: -1, floor: -0.02 }
  const steep = impact(0, 1.2, 0.04, [{ ...wall, steep: 1 }])
  const slope = impact(0, 1.2, 0.04, [{ ...wall, steep: 0 }])
  const f = steep.sheets.fans[0]
  assert(f.lift > slope.sheets.fans[0].lift && Math.abs(f.vz) < 0.1 * f.lift)
  assert(f.lift ** 2 / 19.62 > 0.1 && f.lift ** 2 / 19.62 < 0.23)
  assert(f.duration < 0.06 && f.life < (2 * f.lift) / 9.81)
  assert.equal(steep.wet.length, 1)
  const [x, y, z, strength] = steep.wet[0]
  assert(x === wall.x && z === wall.z && y > f.y && strength > 0)
})

test('A cobble spills forward, spreads and falls, with bounded strips and a refractory interval', () => {
  const { wet, foam, sheets, step } = impact(0, 1.24)
  const f = sheets.fans[0]
  assert(f.vz > 0 && wet.length === 1 && foam.length === 1)
  const pos = new BufferAttribute(new Float32Array(strips * 16 * 3), 3),
    film = pos.clone()
  const y = []
  for (const t of [0.03, 0.12, 0.206]) {
    step(t)
    assert.equal(sheets.write(pos, film, 8), strips)
    assert(pos.array.every(Number.isFinite))
    const middle = strips * 8 + 7
    y.push(pos.getY(middle))
    assert(pos.getX(pos.count - 1) - pos.getX(7) > 2 * f.width)
    assert.equal(pos.getY(middle), pos.getY(middle - 8))
  }
  assert(y[1] > pebble.top && y[1] > y[0] && y[1] > y[2])
  step(f.life + 0.01)
  assert.equal(sheets.fans.length, 0)
  assert.equal(foam.length, 1)
  sheets.reset()
  step(0)
  assert.deepEqual(sheets.fans[0], { ...f, age: 0 })
  const many = impact(
    0,
    1.2,
    0.038,
    Array.from({ length: 20 }, (_, j) => ({ ...pebble, x: j * 0.37 - 3 })),
  )
  assert.equal(many.sheets.fans.length * strips, fanStrips)
})

test('a rising crest feeds one attached film, follows the slope and drains to the moving sea', () => {
  let level = 0.02
  const wet = [],
    foam = []
  const wall = {
    x: 0,
    z: 0,
    y: 0.02,
    floor: -0.04,
    nx: 0,
    nz: -1,
    steep: 0.9,
  }
  const vertices = [-0.18, -0.2, -0.1, 0.18, -0.2, -0.1, -0.18, 0.6, 0.3, 0.18, 0.6, 0.3]
  wall.profile = rockProfile(wall, vertices, [0, 1, 2, 1, 2, 3])
  assert.equal(wall.profile[5], -Infinity)
  assert(Math.abs(wall.profile[4 * levels + 5] + 0.01) < 1e-6)
  const shore = {
    rocks: { impacts: [wall] },
    w: 48,
    pages: 1,
    last: 0,
    contact: { signal: new Uint8Array(4 * 48 * 36).fill(180), splash: (...args) => wet.push(args) },
    bubbles: (...args) => foam.push(args),
    level: () => level,
    velocityX: new Float32Array(48 * 36),
    velocityZ: new Float32Array(48 * 36),
  }
  const sheets = rockSheets(shore)
  const pos = new BufferAttribute(new Float32Array(strips * 16 * 3), 3),
    film = pos.clone()
  function step(t, v) {
    shore.last = t
    shore.velocityZ.fill(v)
    sheets.step(t, { x: 0, z: 0 })
    sheets.write(pos, film, 8)
  }
  step(0, 0.46)
  step(0.05, 1.15)
  assert.equal(sheets.fans.length, 1)
  const f = sheets.fans[0],
    first = f.height
  level = 0.07
  step(0.18, 0)
  const peak = f.height
  assert(peak > 0.12 && peak > first)
  const mid = strips * 8
  assert(Math.abs(pos.getY(mid) - level + 0.009) < 1e-6)
  assert(pos.getZ(mid + 6) > pos.getZ(mid + 1))
  assert(film.getY(mid + 5) > 0.5)
  assert(pos.array.every(Number.isFinite))
  step(0.34, 0)
  assert.equal(sheets.fans.length, 1)
  assert.equal(sheets.fans[0], f)
  assert(f.height < peak && f.height > 0)
  assert.equal(wet.length, 1)
  step(0.5, 0)
  step(0.6, 0)
  assert.equal(sheets.fans.length, 0)
  assert.equal(foam.length, 2)
})

test('a large wave carries the free rim above the last scanned ledge without a missing frame', () => {
  const a = { x: 0, z: 0, y: 0.03, floor: -0.05, nx: 0, nz: -1, steep: 1 }
  a.profile = rockProfile(
    a,
    [-0.3, -0.1, 0, 0.3, -0.1, 0, -0.3, 0.57, 0, 0.3, 0.57, 0],
    [0, 1, 2, 1, 2, 3],
  )
  const shore = {
    rocks: { impacts: [a] },
    w: 48,
    pages: 1,
    last: 0,
    velocityX: new Float32Array(48 * 36),
    velocityZ: new Float32Array(48 * 36).fill(1.8),
    level: (x, z, t) => Math.min(0.75, 0.04 + 4 * t),
    contact: { signal: new Uint8Array(4 * 48 * 36).fill(254), splash() {} },
    bubbles() {},
  }
  const sheets = rockSheets(shore)
  const pos = new BufferAttribute(new Float32Array(strips * 30 * 3), 3),
    film = pos.clone()
  let previous = 0
  for (let i = 0; i <= 19; i++) {
    const t = (shore.last = i / 60)
    sheets.step(t, { x: 0, z: 0 })
    assert.equal(sheets.write(pos, film, 15), strips)
    const k = strips * 15 + 10
    if (i >= 4) assert(film.getY(k) > 0.15)
    if (i >= 12) assert(pos.getY(k) > 0.75 && pos.getZ(k) < -0.025)
    assert(Math.abs(pos.getZ(k) - previous) < 0.08)
    previous = pos.getZ(k)
    assert(pos.array.every(Number.isFinite))
  }
})
