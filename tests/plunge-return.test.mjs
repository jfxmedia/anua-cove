import assert from 'node:assert/strict'
import test from 'node:test'
import { creekRows, creekWater } from '../src/creek-water.js'
import { falls, landing, pool } from '../src/jungle-creek.js'
import { plungeReturn } from '../src/plunge-return.js'

function fixture(seed) {
  const image = { width: 516, height: creekRows, data: new Uint8Array(516 * creekRows * 4) }
  const creek = creekWater({ image, userData: { updateRects: new Map() } }, seed)
  return { creek, image }
}

// Cut off the supply after 0.2 s. The bed return should arrive after
// the last impact, steer the raised shoulder, then drain on its own.
function pulse(x, speed, side, seed) {
  const { creek } = fixture(seed)
  creek.cascade.advance = (tick, level, strike) => {
    if (tick < 0 || tick >= 12) return
    const volume = .00009
    for (let j = 0; j < 18; j++)
      strike(x, falls.z, volume * speed, .5, .7, 0, volume * side, volume)
  }
  let first = Infinity, last = -1, flux = 0, moment = 0, peak = 0, residual = 0
  let turn = Infinity, settled = -1, fastest = 0
  for (let i = 0; i < 150; i++) {
    creek.advance(i / 60, pool)
    for (let j = -10; j <= 10; j++) for (let k = -10; k <= 10; k++) {
      const u = x + j / 11.25, z = falls.z + k / 11.25
      const c = creek.poolCell(u, z)
      if (!c) continue
      if (c.bedX || c.bedZ) {
        turn = Math.min(i, turn)
        settled = i
        fastest = Math.max(fastest, Math.hypot(c.bedX, c.bedZ))
      }
      if (c.updraft) {
        first = Math.min(i, first)
        last = i
        flux += c.returnFlux
        moment += c.returnFlux * (z - falls.z)
      }
      const lift = creek.level(u, z, 0) - falls.y
      if (i >= first && Math.abs(k) >= 2) peak = Math.max(peak, lift)
      if (i > 125) residual = Math.max(residual, Math.abs(lift))
    }
  }
  return { first, last, shift: flux && moment / flux, peak, residual, turn, settled, fastest }
}

test('a bed return follows the delivered momentum, local depth and direction', () => {
  const left = pulse(landing, 3.5, -1.35)
  const right = pulse(landing, 3.5, 1.35)
  assert(left.shift < -.12 && right.shift > .12)
  for (const p of [left, right]) {
    assert(p.turn > 0 && p.turn < p.first && p.settled < p.last)
    assert(p.fastest > .3 && p.fastest < 1.04)
    assert(p.first > 12 && p.first < 32 && p.last < 120)
    assert(p.peak > .03 && p.peak < .09 && p.residual < .008)
  }
  const shallow = pulse(pool.x - .6, 3.5, 1.35)
  const slow = pulse(landing, 1.8, 1.35)
  assert(shallow.first < right.first && slow.first > right.first)
  assert(shallow.turn < right.turn && slow.turn > right.turn)
  assert(slow.peak < .6 * right.peak)
  const weak = pulse(landing, .5, 0)
  assert.equal(weak.last, -1)
  assert.equal(weak.fastest, 0)
})

test('the bed current follows a wet diagonal, stops at a shelf and forgets a pending turn on reset', () => {
  const w = 21, k = 10 * w + 10, step = w + 1
  function run(block, resetAt) {
    const depth = new Float32Array(w * w).fill(.5)
    const wet = Array.from(depth, (_, i) => ({
      k: i, l: i - 1, r: i + 1, b: i - w, t: i + w,
      bl: i - step, br: i - w + 1, tl: i + w - 1, tr: i + step,
      gain: 0, jetX: 0, jetZ: 0, returnFlux: 0,
      bedX: 0, bedZ: 0, bedMX: 0, bedMZ: 0, bedFlux: 0,
    }))
    // The first route for this seed crosses three diagonal cells.
    if (block === 'rock') {
      wet[k + step + 1] = null
      // The pool reflects each side of a dry cell back onto the water.
      for (const c of wet) if (c) {
        for (const side of ['l', 'r', 'b', 't', 'bl', 'br', 'tl', 'tr'])
          if (!wet[c[side]]) c[side] = c.k
      }
    }
    if (block === 'shelf') depth[k + step + w] = .035
    const flow = plungeReturn(wet, depth, w, 12, 60, () => 1 / 3, 2294)
    const next = new Float32Array(w * w), reached = []
    flow.dive(wet[k], 0, 0, .001, .0035, 0, 0)
    for (let tick = 0; tick < 110; tick++) {
      if (tick === resetAt) flow.reset()
      flow.advance(next)
      for (const c of wet) if (c && (c.bedX || c.bedZ)) {
        assert(c.bedX > 0 && c.bedZ > 0)
        assert(resetAt === undefined || tick < resetAt)
        if (!reached.includes(c.k)) reached.push(c.k)
      }
    }
    return reached
  }
  const open = [k + step, k + 2 * step, k + 3 * step]
  assert.deepEqual(run(), open)
  for (const block of ['rock', 'shelf']) assert.deepEqual(run(block), [k + step])
  assert.deepEqual(run(null, 5), [])
  assert.deepEqual(run(null, 20), open)
})

test('the flow forgets pending parcels on reset and replays at either display rate', () => {
  const { creek, image } = fixture(812)
  const still = image.data.slice()
  function run(interval) {
    for (let i = 0; i <= 90; i += interval) creek.advance(i / 60, pool)
    return image.data.slice()
  }
  const active = run(1)
  assert.notDeepEqual(active, still)
  creek.reset()
  const advance = creek.cascade.advance
  creek.cascade.advance = () => {}
  assert.deepEqual(run(1), still)
  creek.reset()
  creek.cascade.advance = advance
  assert.deepEqual(run(2), active)
})

test('the bed impulse redistributes liquid without filling the spring', () => {
  const { creek } = fixture(234)
  // Move the air-free height increments through the real wet stencil,
  // including the reflecting edges. Their sum is the net vertical flux.
  const cells = new Set()
  for (let x = 3; x < 19; x += .05) for (let z = 16; z < 27; z += .05) {
    const c = creek.poolCell(x, z)
    if (c) cells.add(c)
  }
  let rise = 0
  for (let i = 0; i < 140; i++) {
    creek.advance(i / 60, pool)
    let net = 0
    for (const c of cells) {
      net += c.rise
      rise = Math.max(rise, c.updraft)
    }
    assert(Math.abs(net) < .0001, 'net vertical velocity ' + net)
  }
  assert(rise > .5 && rise < 1.25)
})
