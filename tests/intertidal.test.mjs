import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BufferAttribute } from 'three'
import { swellTest } from './swell-fixture.mjs'
import { land } from '../src/coast.js'
import { coefficients, seaLevel, tide } from '../src/surf.js'
import { rockSheets, fanStrips } from '../src/rock-sheets.js'
import { TidePool } from '../src/tide-pool.js'
import { sandBounds } from '../src/wave-layout.js'

swellTest('A separated set loses depth and breaking energy while the sea keeps its full pulse', () => {
  const x = -3.1,
    z = 1,
    t = 22.5
  const high = coefficients(x, z),
    supplied = high.slice()
  supplied[17] = 0
  const full = {},
    sheet = {}
  const depth = seaLevel(high, t, sheet) - land(x, z)
  assert(seaLevel(supplied, t, full) - land(x, z) > 0.1)
  assert(depth > 0.004 && depth < 0.025)
  assert(sheet.swell < full.swell * 0.25 && Math.abs(sheet.rate) < Math.abs(full.rate) * 0.25)
  assert.equal(tide(x, z, t), seaLevel(high, t, sheet))
  assert.equal(seaLevel(high, 21), seaLevel(supplied, 21))
  const offshore = coefficients(0, -1.6),
    incoming = offshore.slice()
  incoming[17] = 3
  assert.equal(seaLevel(incoming, 20), seaLevel(offshore, 20))
})

swellTest(
  'The sandy gully accepts a bore, drains after the crest and accounts for the exchanged volume',
  () => {
    const pool = new TidePool({ at: () => null }, false, sandBounds)
    const x = -1.7,
      z = 1.15,
      initial = pool.model.depth.reduce((a, b) => a + b, 0)
    let peak = 0
    for (let k = 0; k <= 210; k++) {
      const t = 19 + k / 30
      pool.advance(t)
      peak = Math.max(peak, pool.level(x, z, t) - land(x, z))
      if (k === 150) {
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

const pebble = { x: 0, z: 0, floor: 0, top: 0.05, radius: 0.042 }
function impact(u, v, level = 0.032, sites = [{ ...pebble }]) {
  const drops = [],
    foam = []
  const shore = {
    rocks: { impacts: sites },
    contact: { splash() {} },
    w: 48,
    pages: 1,
    last: 0,
    level: () => level,
    velocityX: new Float32Array(48 * 36).fill(u),
    velocityZ: new Float32Array(48 * 36).fill(v),
    bubbles: (...args) => foam.push(args),
  }
  const sheets = rockSheets(shore)
  function step(t) {
    shore.last = t
    sheets.step(t, { x: 0, z: 0 }, (d) => drops.push(d))
  }
  step(0)
  return { drops, foam, sheets, step }
}

test('Only an exposed, wet obstacle with sufficient normal impact speed releases a fan', () => {
  const wall = { x: 0, z: 0, y: 0.02, nx: 0, nz: -1, floor: -0.02 }
  for (const hit of [
    impact(0, 0.35),
    impact(0, 1, 0),
    impact(0, 1, 0.11),
    impact(1.3, 0.1, 0.04, [{ ...wall }]),
    impact(0, -1, 0.04, [{ ...wall }]),
  ]) {
    assert.equal(hit.sheets.fans.length + hit.drops.length + hit.foam.length, 0)
  }
  assert(impact(0, 1.2, 0.04, [{ ...wall }]).sheets.fans[0].vz < 0)
  assert(impact(0, -1.2).sheets.fans[0].vz < 0)
})

test('A cobble spills forward, spreads and falls, with bounded strips and a refractory interval', () => {
  const { drops, foam, sheets, step } = impact(0, 1.24)
  const f = sheets.fans[0]
  assert(f.vz > 0 && drops.length >= 5 && foam.length === 1)
  const pos = new BufferAttribute(new Float32Array(4 * 16 * 3), 3),
    film = pos.clone()
  const y = []
  for (const t of [0.03, 0.12, 0.206]) {
    step(t)
    assert.equal(sheets.write(pos, film, 0, 8), 4)
    assert(pos.array.every(Number.isFinite))
    y.push(pos.getY(39))
    assert(pos.getX(63) - pos.getX(7) > 2 * f.width)
    assert.equal(pos.getY(39), pos.getY(31))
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
  assert.equal(many.sheets.fans.length * 4, fanStrips)
})
