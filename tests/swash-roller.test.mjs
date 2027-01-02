import assert from 'node:assert/strict'
import test from 'node:test'
import { FoamDrift } from '../src/foam-drift.js'
import { ShallowWater } from '../src/shallow-water.js'
import { faceScale, pileUp, SurfaceRoller } from '../src/swash-roller.js'
import { TidePool } from '../src/tide-pool.js'
import { sandBounds } from '../src/wave-layout.js'

function totals({ depth, bed, u, v, c }) {
  const sum = (f) => depth.reduce((total, h, i) => total + h * f(i), 0)
  return {
    volume: sum(() => 1),
    x: sum((i) => u[i]),
    z: sum((i) => v[i]),
    air: sum((i) => c[i]),
    energy: sum((i) => 9.81 * (bed[i] + depth[i] / 2) + (u[i] ** 2 + v[i] ** 2) / 2),
  }
}
function conserved(before, after) {
  for (const key of ['volume', 'x', 'z', 'air']) assert(Math.abs(before[key] - after[key]) < 1e-12, key)
  assert(after.energy <= before.energy + 1e-12)
}

test('a wet bank reaches the mesh at a stone without spreading through it or onto dry sand', () => {
  const pool = new TidePool({ at: () => null }, false, sandBounds)
  const { roller, drift, model, w } = pool
  const i = pool.index(-1, 0)
  const blue = (k) => roller.relief[4 * k + 2]
  pool.rock.push(i - w, i - 2 * w)
  pool.solid[i - w] = pool.solid[i - 2 * w] = 1
  model.depth.fill(0)
  model.depth[i] = 0.06
  drift.lip[i] = 0.12
  drift.drawn[i] = 0.06
  roller.shape(pool)
  const thin = blue(i)
  assert.equal(roller.relief[4 * i + 3], 128)
  drift.film[i] = 0.1
  roller.shape(pool)
  assert(blue(i) > thin && blue(i - w) === blue(i))
  assert.equal(roller.relief[4 * i + 3], 128)
  assert.equal(blue(i - 2 * w), 0)
  assert.equal(drift.lip[i - w], 0)
  assert.equal(roller.firstRow, Math.floor(i / w) - 1)
  model.depth[i - w] = 0.045
  roller.shape(pool)
  assert.equal(blue(i - w), 0)
  // A thin, stretched end still has a visible wall. Taper it as
  // the last traces drain, even when the entire stack is stretched.
  drift.film[i] = 0
  drift.lip[i] = drift.drawn[i] = 0.016
  roller.shape(pool)
  assert.equal(blue(i), 4)
  assert.equal(roller.relief[4 * i + 3], 255)
  drift.lip[i] = drift.drawn[i] = 0.005
  roller.shape(pool)
  assert.equal(blue(i), 1)
  assert.equal(roller.relief[4 * i + 3], 85)
  model.depth[i] = model.depth[i - w] = 0
  roller.shape(pool)
  assert(!roller.relief.some(Boolean))
  pool.dispose()
})

test('one breaking face moves relief forward with a bounded contribution from wet backwash', () => {
  const pool = new TidePool({ at: () => null }, false, sandBounds)
  const { model, waterline, roller, w } = pool
  const i = pool.index(-1, 0)
  pool.base.fill(0)
  pool.weight.fill(1)
  pool.solid.fill(0)
  model.bed.fill(0)
  for (const step of [-1, 1, -w, w]) {
    const j = i + step
    const dir = Math.sign(step)
    const speed = Math.abs(step) === 1 ? model.u : model.v
    function draw(mode, ahead) {
      model.u.fill(0)
      model.v.fill(0)
      speed[i] = dir * 0.52
      speed[j] = dir * ahead
      pool.solid[j] = Number(mode === 'rock')
      pool.rise[i] = mode === 'fall' ? -0.2 : 0.2
      pool.breaking[i] = mode === 'still' ? 0 : 1
      model.depth.fill(0.05)
      model.depth[j] = mode === 'dry' ? 0 : mode === 'flat' ? 0.05 : 0.012
      waterline.set(model.depth)
      const solved = waterline.slice()
      const before = totals(model)
      roller.shape(pool)
      assert.deepEqual(totals(model), before)
      assert.deepEqual(waterline, solved)
      const cut = roller.relief[4 * i]
      assert.equal(roller.relief[4 * j + 1], cut)
      assert.equal(roller.relief.reduce((a, b) => a + b), 2 * cut)
      return cut * faceScale
    }
    const weak = draw('wet', 0)
    const strong = draw('wet', -0.8)
    assert(weak > 0 && strong > weak && 0.05 - strong > 0.012 + strong)
    assert.equal(draw('wet', -2), strong)
    for (const mode of ['rock', 'flat', 'still', 'dry', 'fall']) assert.equal(draw(mode, -0.8), 0)
    assert.equal(draw('wet', 0.6), 0)
  }
  pool.dispose()
})

test('unequal currents load a column without creating water, momentum, tracer or energy', () => {
  const i = 12
  for (const slope of [0, 0.02, -0.03]) {
    const model = new ShallowWater(5, 5, 0.1)
    const { depth, bed, u, v, c } = model
    depth.fill(0.06)
    const a = Math.SQRT1_2
    u[i - 6] = 0.72
    v[i - 6] = 0.58
    u[i + 6] = -0.38
    v[i + 6] = -0.17
    bed[i - 6] = slope
    bed[i + 6] = -slope
    c[i - 6] = 0.3
    c[i + 6] = 0.9
    const before = totals(model)
    const q = pileUp(model, i, [6, a, a], 0.8)
    assert(q > 0 && q <= 0.032)
    assert(depth[i] > 0.06 && u[i] > 0 && v[i] > 0 && c[i] > 0)
    conserved(before, totals(model))
    bed[i] = 0.2
    assert.equal(pileUp(model, i, [6, a, a], 0.8), 0)
  }
})

test('only rising, opposed wet sheets produce a secondary ridge and pressure releases it', () => {
  const beach = new TidePool({ at: () => null }, false, sandBounds)
  const { w, model, solid, previousDepth } = beach
  const { depth, bed, u, v } = model
  const i = beach.index(-1, -0.4)
  bed.fill(0)
  solid.fill(0)
  const strike = (mode) => {
    depth.fill(0.06)
    previousDepth.set(depth)
    if (mode !== 'steady') previousDepth[i] -= 0.008
    if (mode === 'dry') depth[i + w] = 0.002
    solid[i - w] = +(mode === 'rock')
    v[i - w] = 0.4
    v[i + w] = mode === 'parallel' ? 0.4 : -0.4
    u[i - w] = u[i + w] = 0
    beach.front.fill(0)
    const count = beach.whitewater(1 / 30)
    const before = totals(model)
    beach.compress(1 / 30, count)
    conserved(before, totals(model))
    return count
  }
  for (const mode of ['parallel', 'steady', 'dry', 'rock']) assert.equal(strike(mode), 0, mode)
  assert.equal(strike('opposing'), 2)
  const peak = depth[i]
  assert(peak > 0.065 && depth[i - w] < 0.06 && depth[i + w] < 0.06)
  assert.equal(beach.whitewater(1 / 30), 0)
  for (let k = 0; k < 20; k++) model.advance(beach.dt)
  assert(depth[i] < peak && depth[i] > 0)
  beach.dispose()
})

test('a balanced pinch releases paired streams down the seam even at zero forward speed', () => {
  for (const axis of [1, 9]) {
    const model = new ShallowWater(9, 9, 0.1)
    const { w, n, dx, depth, u, v } = model
    const pool = {
      model,
      w,
      dx,
      solid: new Uint8Array(n),
      weight: new Float32Array(n).fill(1),
      front: new Float32Array(n).fill(1),
    }
    const roller = new SurfaceRoller(n)
    const i = 40
    const along = axis === w ? 1 : w
    const incoming = axis === w ? v : u
    const tangent = axis === w ? roller.u : roller.v
    const normal = axis === w ? roller.v : roller.u
    depth.fill(0.04)
    incoming[i - axis] = 0.6
    incoming[i + axis] = -0.6
    const before = totals(model)
    const strike = (rise, dt = 1 / 30) => {
      roller.reset()
      roller.pinch(pool, i, [axis], rise, 0.04, 0.04, dt)
      return roller.air.reduce((a, b) => a + b)
    }
    const source = strike(0.015, 0)
    assert.equal(roller.air[i], source)
    assert(Math.abs(strike(0.015) - source) < 1e-6)
    const side = roller.air[i + along]
    assert(side > 0 && side === roller.air[i - along])
    assert(tangent[i + along] > 0 && tangent[i + along] === -tangent[i - along])
    assert(normal.every((x) => x === 0))
    assert.equal(roller.air[i + axis] + roller.air[i - axis], 0)
    assert(Math.abs(tangent[i + along] ** 2 - 2 * 9.81 * 0.015) < 1e-6)
    roller.advance(pool, 1 / 30)
    assert(roller.air[i + along] === roller.air[i - along] && roller.air[i + along] > 0)
    assert(roller.air[i + along] < side)
    conserved(before, totals(model))
    for (const barrier of [pool.solid, pool.weight, depth]) {
      const j = i + along
      const value = barrier[j]
      barrier[j] = barrier === pool.solid ? 1 : 0
      assert(Math.abs(strike(0.015) - source) < 1e-6)
      assert.equal(roller.air[j], 0)
      assert.equal(roller.air[i - along], side)
      barrier[j] = value
    }
    incoming[i + axis] = 0
    assert.equal(strike(0.015), 0)
  }
})

test('a diagonal rolling lip sends only opposing flow sideways without displacing its centre', () => {
  const model = new ShallowWater(9, 9, 0.1)
  const { w, n, dx, depth, u, v } = model
  const pool = { model, w, dx, solid: new Uint8Array(n), weight: new Float32Array(n).fill(1) }
  const roller = new SurfaceRoller(n)
  const i = 40
  depth.fill(0.04)
  for (const step of [1, w]) {
    depth[i - step] = 0.07
    u[i - step] = v[i - step] = 0.5
  }
  const { air } = roller
  assert(roller.feed(pool, i, 1))
  const source = air[i]
  assert.equal(air.reduce((a, b) => a + b), source)
  roller.reset()
  for (const step of [1, w]) u[i + step] = v[i + step] = -0.5
  assert(roller.feed(pool, i, 1))
  assert(air[i] > 0 && air[i] < source)
  assert(Math.abs(air.reduce((a, b) => a + b) - source) < 1e-6)
  for (const step of [1, w]) {
    assert(air[i + step] > 0 && air[i + step] === air[i - step])
    const du = roller.u[i + step] - roller.u[i]
    const dv = roller.v[i + step] - roller.v[i]
    assert(Math.abs(du + dv) < 1e-6)
    assert(step === 1 ? du > 0 : dv > 0)
    assert.equal(air[i + step + (step === 1 ? w : 1)], 0)
  }
})

test('surface foam follows a reversing film with bounded flux and no dry or solid leakage', () => {
  const model = new ShallowWater(5, 5, 0.1)
  const { depth, c, u, v, n } = model
  const solid = new Uint8Array(n)
  const pool = { model, solid, w: model.w, dx: model.dx, weight: new Float32Array(n).fill(1) }
  const drift = new FoamDrift(n)
  const i = 12
  depth.fill(0.012)
  depth[i + 1] = 0
  solid[i - 1] = 1
  for (const sign of [1, -1]) {
    c.fill(0)
    c[i] = 0.8
    u[i] = v[i] = sign * 0.65
    const before = totals(model)
    drift.spread(pool, 1 / 30)
    conserved(before, totals(model))
    assert(drift.slip[i] > 0 && drift.slip[i] <= 0.241)
    assert(c[i + 5 * sign] > 0 && c[i] < 0.8)
    assert.equal(c[i + sign], 0)
    assert.equal(c[i - 5 * sign], 0)
  }
  depth.fill(0.01)
  depth[i] = 0.003
  c.fill(1)
  c[i] = 0.99
  u[i - 1] = v[i - 5] = 2
  u[i + 1] = v[i + 5] = -2
  u[i] = v[i] = 0
  solid.fill(0)
  const before = totals(model)
  drift.spread(pool, 1 / 30)
  assert(c.every((x) => x >= 0 && x <= 1))
  assert(c[i] > 0.99)
  conserved(before, totals(model))
  drift.reset()
  assert(!drift.slip.some(Boolean))
})

test('a rising jump carries the fresh skin past a stalled seam but older foam can drain', () => {
  const beach = new TidePool({ at: () => null }, false, sandBounds)
  const { w, model, roller, drift, trails } = beach
  const i = beach.index(-1, -0.4)
  const { bed, depth, v, c } = model
  bed.fill(0)
  depth.fill(0.05)
  depth[i - w] = 0.08
  depth[i + w] = 0.04
  v.fill(-0.3)
  v[i - w] = 0.31
  v[i + w] = -0.44
  beach.previousDepth.set(depth)
  beach.previousDepth[i] -= 0.009
  beach.time = 1
  beach.whitewater(1 / 30)
  const hit = beach.strikes[0]
  assert(Math.abs(hit.drift) < 0.01 && hit.roll > 0.65)
  assert(roller.air[i] > 0.8 && roller.v[i] > 0.65)
  const before = totals(model)
  drift.advance(beach)
  assert(drift.fields[1][i] > 0)
  const x = i % w,
    z = Math.floor(i / w)
  const young = { x, z, age: 0, life: 1, sx: 0, sz: 0 }
  const old = { ...young, age: 0.5 }
  trails.live = [young, old]
  trails.advance(beach, 1 / 60)
  assert(young.z > z && old.z < z && c[i] > 0)
  roller.advance(beach, 1 / 30)
  assert(roller.air[i + w] > 0.12 && v[i + w] < 0)
  assert(roller.air[i - 1] > 0 && roller.air[i + 1] > 0)
  for (let k = 0; k < 32; k++) roller.advance(beach, 1 / 30)
  assert(!roller.air.some(Boolean))
  conserved(before, totals(model))
  beach.dispose()
})

test('a roller loses more slip to thin backwash and turns air along the crest', () => {
  function pass(speed, depth) {
    const model = new ShallowWater(9, 9, 0.1)
    const { n, w, dx } = model
    const pool = { model, w, dx, solid: new Uint8Array(n), weight: new Float32Array(n).fill(1) }
    const roller = new SurfaceRoller(n)
    const i = 40
    model.depth.fill(depth)
    model.v.fill(speed)
    roller.air[i] = 0.85
    roller.v[i] = 1
    const before = totals(model)
    roller.advance(pool, 1 / 30)
    conserved(before, totals(model))
    assert(Math.abs(roller.air.reduce((a, b) => a + b) - 0.85 * Math.exp(-1 / 5.1)) < 1e-6)
    return { carry: roller.v[i + w], sideways: roller.air[i - 1] + roller.air[i + 1] }
  }
  const thin = pass(-0.5, 0.018)
  const deep = pass(-0.5, 0.09)
  const riding = pass(1, 0.018)
  assert(thin.carry > -0.5 && thin.carry < deep.carry && deep.carry < riding.carry)
  assert.equal(riding.carry, 1)
  assert(thin.sideways > riding.sideways)
})

test('a stretching backwash drains old foam without a new source of air', () => {
  const pool = new TidePool({ at: () => null }, false, sandBounds)
  const i = pool.index(-1, -0.4)
  const { depth, v, c } = pool.model
  depth.fill(0.04)
  pool.previousDepth.set(depth)
  c.fill(0.6)
  v.fill(-0.65)
  v[i - pool.w] = -1
  v[i + pool.w] = -0.3
  pool.whitewater(1 / 30)
  assert.equal(pool.stats.addedFoam, 0)
  assert(c[i] > 0 && c[i] < c[i + 4])
  assert.equal(pool.roller.air[i], 0)
  pool.dispose()
})

test('two rolling fronts merge without picking a direction or spilling through a rock or dry gap', () => {
  const model = new ShallowWater(9, 9, 0.1)
  const { depth, n, w, dx } = model
  const solid = new Uint8Array(n)
  const weight = new Float32Array(n).fill(1)
  const pool = { model, w, dx, solid, weight }
  const roller = new SurfaceRoller(n)
  const i = 40
  depth.fill(0.05)
  depth[i - 1 - w] = 0
  solid[i + 1 + w] = 1
  roller.air[i - 1] = roller.air[i + 1] = 1
  roller.u[i - 1] = 1
  roller.u[i + 1] = -1
  roller.advance(pool, 1 / 30)
  assert(roller.air[i] > 0.5)
  assert(Math.abs(roller.u[i]) < 1e-6 && roller.v[i] === 0)
  assert.equal(roller.air[i - 1 - w] + roller.air[i + 1 + w], 0)
  assert(roller.air[i - 1 + w] > 0 && roller.air[i + 1 - w] > 0)
  roller.reset()
  assert([roller.air, roller.u, roller.v].every((a) => !a.some(Boolean)))
})

test('thin backwash feeds the rolling foam only through its opposing velocity', () => {
  const model = new ShallowWater(5, 5, 0.1)
  const { w, n, dx } = model
  const beach = { model, w, dx, solid: new Uint8Array(n), weight: new Float32Array(n).fill(1) }
  const roller = new SurfaceRoller(n)
  const i = 12
  for (const step of [1, -1, w, -w]) {
    const [normal, tangent] = Math.abs(step) === 1 ? [model.u, model.v] : [model.v, model.u]
    function roll(depth, back, side = 0) {
      roller.reset()
      model.depth.fill(0.04)
      model.depth[i - step] = 0.08
      model.depth[i + step] = depth
      normal.fill(0)
      tangent.fill(0)
      normal[i - step] = Math.sign(step) * 0.6
      normal[i + step] = -Math.sign(step) * back
      tangent[i + step] = side
      const before = totals(model)
      roller.feed(beach, i, 1)
      assert.deepEqual(totals(model), before)
      // Include air released to either side of the pinch.
      return roller.air.reduce((sum, a) => sum + a, 0)
    }
    const still = roll(.006, 0)
    assert.equal(roll(.006, 0, .65), still)
    assert.equal(roll(.006, -.15), still)
    const fast = roll(.006, .45)
    assert(fast > roll(.006, .25) && fast > 2 * still && fast < .35)
    assert(Math.abs(roll(.006, .6) - roll(.006, 2)) < 1e-6)
    assert.equal(roll(.0041, 2), 0)
    assert.equal(roll(0, 2), 0)
    assert(Math.abs(roll(.03, .6) - roll(.03, 0)) < 1e-6)
  }
})

test('a stationary surface over a bed step and a blocked jump cannot launch a travelling crest', () => {
  const beach = new TidePool({ at: () => null }, false, sandBounds)
  const { model, roller } = beach
  const i = beach.index(-1, -0.4)
  model.bed.fill(0)
  model.depth.fill(0.05)
  model.bed[i + 1] = 0.03
  model.depth[i + 1] = 0.02
  model.u[i - 1] = 0.44
  model.u[i + 1] = -0.31
  roller.feed(beach, i, 1)
  assert.equal(roller.air[i], 0)
  model.bed[i + 1] = 0
  beach.solid[i + 1] = 1
  roller.feed(beach, i, 1)
  assert.equal(roller.air[i], 0)
  beach.solid[i + 1] = 0
  roller.feed(beach, i, 1)
  assert(roller.air[i] > 0.9 && roller.u[i] > 0.44 && roller.v[i] === 0)
  beach.reset()
  assert.equal(roller.air[i], 0)
  beach.dispose()
})

test('an 83 ms catch-up preserves the same foam and impacts as five 60 Hz frames', () => {
  function run(stride) {
    const pool = new TidePool({ at: () => null }, false, sandBounds)
    pool.setParticles(false)
    pool.advance(3)
    pool.splash(-1.59, -1.12, 1)
    for (let i = stride; i <= 10; i += stride) pool.advance(3 + i * pool.dt)
    pool.dispose()
    return pool
  }
  const steady = run(2), late = run(10)
  assert(steady.stats.addedFoam > 0)
  assert.equal(steady.stats.steps, 11)
  assert.deepEqual(late.stats, steady.stats)
  assert.deepEqual(late.strikeHistory, steady.strikeHistory)
  for (const field of ['depth', 'u', 'v', 'c']) assert.deepEqual(late.model[field], steady.model[field])
  assert.deepEqual(late.previousDepth, steady.previousDepth)
  assert.deepEqual(late.roller.air, steady.roller.air)
  assert.deepEqual(late.roller.ridge, steady.roller.ridge)
  assert.deepEqual(late.drift.fields, steady.drift.fields)
  assert.deepEqual(late.bytes, steady.bytes)
})

test('a diagonal meeting needs an open wet path, even with strong compression', () => {
  const pool = new TidePool({ at: () => null }, false, sandBounds)
  const { model, roller, w } = pool
  const { depth, u, v } = model
  const i = pool.index(-1, 0)
  pool.weight.fill(1)
  pool.solid.fill(0)
  depth.fill(0.012)
  for (const [step, x, z] of pool.axes.slice(2)) {
    roller.cover.fill(0)
    roller.cover[i - step] = roller.cover[i + step] = 0.37
    u[i - step] = 0.4 * x
    u[i + step] = -0.4 * x
    v[i - step] = 0.4 * z
    v[i + step] = -0.4 * z
    const height = () => roller.gather(pool, i, 2, 1 / 30)
    assert(height() > 0)
    pool.solid[i - 1] = 1
    assert.equal(height(), 0)
    pool.solid[i - 1] = 0
    depth[i + w] = 0
    assert.equal(height(), 0)
    depth[i + w] = 0.012
  }
  pool.dispose()
})

test('an aerated seam rises on a retreating sheet without adding liquid or a second impact', () => {
  const pool = new TidePool({ at: () => null }, false, sandBounds)
  const { model, previousDepth, roller, drift, w } = pool
  const { depth, u, v } = model
  const i = pool.index(-1, 0)
  const at = 4 * i
  function meet(step, speed, mode) {
    pool.reset()
    pool.weight.fill(1)
    pool.solid.fill(0)
    depth.fill(0.008)
    previousDepth.fill(0.01)
    const l = i - step, r = i + step
    const along = step === 1 ? u : v
    along[l] = speed
    along[r] = mode === 'same' ? speed : -speed
    if (mode === 'dry') depth[l] = 0
    if (mode === 'stone') {
      pool.solid[l] = 1
      along[l] = 0
    }
    if (mode === 'shear') u[l] = speed * 4
    drift.lip[l] = 0.35
    if (mode !== 'clear') drift.film[r] = 0.22
    const before = totals(model)
    assert.equal(pool.whitewater(1 / 30), 0)
    roller.shape(pool)
    assert.deepEqual(totals(model), before, mode)
    assert.equal(pool.stats.addedFoam, 0)
    assert.equal(roller.air[i], 0)
    return roller.relief[at + 1] * faceScale
  }
  for (const mode of ['clear', 'same', 'dry', 'stone', 'shear']) assert.equal(meet(w, 0.48, mode), 0, mode)
  const weak = meet(1, 0.22)
  for (let j = 0; j < 4; j++) pool.whitewater(1 / 30)
  assert(roller.ridge[i] > 1.5 * weak && roller.ridge[i] <= 0.016001)
  const strong = meet(w, 0.48)
  assert(weak > 0 && strong > weak && strong <= 0.016)
  assert.equal(meet(1, 0.48), strong)
  assert(roller.relief[at + 2] > 0)
  u.fill(0)
  for (let tick = 0; tick < 22; tick++) {
    pool.whitewater(1 / 30)
    if (!tick) assert(roller.ridge[i] > 0 && roller.ridge[i] < strong)
  }
  roller.shape(pool)
  assert.equal(roller.relief[at + 1], 0)
  assert.equal(roller.relief[at + 2], 0)
  pool.dispose()
})

test('a moving crown turns into the faster wet outlet without borrowing air through a stone', () => {
  for (const axis of [1, -1, 9, -9]) {
    function wrap(barrier) {
      const model = new ShallowWater(9, 9, 0.1)
      const { n, w, dx, depth, bed } = model
      const solid = new Uint8Array(n), weight = new Float32Array(n).fill(1)
      const roller = new SurfaceRoller(n)
      const i = 40, side = Math.abs(axis) === 1 ? w : 1
      const normal = side === w ? roller.u : roller.v
      const tangent = side === w ? model.v : model.u
      const turn = side === w ? roller.v : roller.u
      depth.fill(0.03)
      solid[i + axis] = 1
      bed[i + axis] = 0.09
      depth[i + axis] = barrier === 'covered' ? 0.04 : 0
      roller.air[i] = 0.85
      normal[i] = Math.sign(axis)
      tangent[i - side] = -0.18
      tangent[i + side] = 0.45
      if (barrier === 'dry') depth[i + side] = 0
      if (barrier === 'edge') weight[i + side] = 0
      if (barrier === 'stone') solid[i + side] = 1
      const before = totals(model)
      roller.advance({ model, w, dx, solid, weight }, 1 / 30)
      conserved(before, totals(model))
      assert(Math.abs(roller.air.reduce((a, b) => a + b) - 0.85 * Math.exp(-1 / 5.1)) < 1e-6)
      assert.equal(roller.air[i + axis], 0)
      return [roller.air[i - side], roller.air[i + side], turn[i + side], roller.air[i]]
    }
    const [slow, fast, velocity, crown] = wrap()
    const [a, b, straight, held] = wrap('covered')
    assert(fast > slow && slow > a && a === b)
    assert(velocity > straight && crown < held && crown > fast)
    for (const barrier of ['dry', 'edge', 'stone']) assert.equal(wrap(barrier)[1], 0)
  }
})

test('a candidate between impact pockets must beat every neighbour before it displaces any', () => {
  const pool = new TidePool({ at: () => null }, false, sandBounds)
  const strike = (i, power) => pool.recordStrike(i, power, 1, 0, 0.05, 0, 1, 1)
  const col = (x) => Math.round(x / pool.dx)
  strike(col(0), 0.45)
  strike(col(0.5), 0.75)
  strike(col(0.25), 0.6)
  assert.deepEqual(pool.strikes.map((h) => h.power), [0.45, 0.75])
  strike(col(1), 0.2)
  strike(col(2), 0.4)
  strike(col(0.25), 0.9)
  assert.deepEqual(pool.strikes.map((h) => h.power), [0.9, 0.2, 0.4])
  strike(col(3), 0.6)
  strike(col(4), 0.8)
  assert.deepEqual(pool.strikes.map((h) => h.power).sort(), [0.4, 0.6, 0.8, 0.9])
})
