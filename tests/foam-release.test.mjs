import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bubbleLayer, FoamDrift } from '../src/foam-drift.js'
import { ShallowWater } from '../src/shallow-water.js'

const i = 12, w = 5, dt = 1 / 30
function sheet(d) {
  const model = new ShallowWater(w, w, 0.1)
  model.depth.fill(d)
  const field = () => new Float32Array(model.n)
  return {
    w, model, dx: model.dx, drift: new FoamDrift(model.n),
    front: field(), shear: field(), solid: field(), weight: field().fill(1),
  }
}

test('a passing lip releases a bounded share of submerged air after the compression', () => {
  function released(d, shear = 0) {
    const pool = sheet(d)
    const { drift, model, front } = pool
    model.c[i] = 0.6
    pool.shear[i] = shear
    front[i] = 1
    drift.spread(pool, dt)
    assert.equal(drift.film[i], 0)
    assert.equal(model.c[i], 0.6)
    front[i] = 0
    for (let tick = 0; tick < 6; tick++) {
      drift.spread(pool, dt)
      assert(model.c[i] >= 0 && model.c[i] <= 0.6)
      assert(Math.abs(d * model.c[i] + bubbleLayer * drift.film[i] - d * 0.6) < 1e-9)
      assert.equal(model.depth[i], d)
    }
    return drift.film[i]
  }
  const shallow = released(0.02)
  assert(shallow > released(0.02, 1))
  assert(shallow > released(0.06))
  assert(released(0.0025) > 0)
  assert.equal(released(0.002), 0)
  assert.equal(released(0.12), 0)
})

test('strain tears thin films faster than dense ones, while rigid spin leaves them intact', () => {
  function retained(cover, spin, dry = false) {
    const pool = sheet(0.02)
    const { drift, model } = pool
    drift.film[i] = cover
    model.v[i + 1] = model.u[i + w] = 0.4
    model.v[i - 1] = model.u[i - w] = -0.4
    if (spin) {
      model.u[i + w] *= -1
      model.u[i - w] *= -1
    }
    if (dry) model.depth[i + w] = 0
    drift.bank(pool, dt)
    assert(!model.c.some(Boolean))
    return drift.film[i] / cover
  }
  const spin = retained(0.04, true)
  assert(Math.abs(spin - Math.exp(-0.4 * dt)) < 1e-6)
  assert.equal(retained(0.04, false, true), spin)
  assert(retained(0.04, false) < retained(0.5, false))
  assert(retained(0.5, false) < spin)
})

test('a moving lip needs rising aerated water entering a thinner sheet', () => {
  const pool = sheet(0.018)
  const { model, drift } = pool
  model.depth[i + w] = 0.004
  model.depth[i - w] = 0.035
  model.v[i] = 0.4
  const feed = (rise) => drift.packLip(pool, i, rise, dt)
  feed(0.08)
  assert.equal(drift.lip[i], 0, 'clear water')
  model.c[i] = 0.4
  feed(-0.06)
  model.v[i] = -0.4
  feed(0.08)
  model.v[i] = 0
  model.u[i] = 0.8
  feed(0.08)
  assert.equal(drift.lip[i], 0, 'retreat, deepening water and flow along the edge')
  model.v[i] = 0.4
  const before = structuredClone(model)
  feed(0.08)
  const translating = drift.lip[i]
  drift.reset()
  drift.packLip(pool, i, 0.08, dt, 4)
  assert(drift.lip[i] > translating && drift.lip[i] < 1)
  drift.reset()
  drift.packLip(pool, i, -0.08, dt, 4)
  assert.equal(drift.lip[i], 0)
  for (let j = 0; j < 6; j++) feed(0.08)
  assert(drift.lip[i] > 0.85 && drift.lip[i] <= 1)
  assert.deepEqual(structuredClone(model), before)
  drift.reset()
  assert(!drift.lip.some(Boolean))
})

test('a stalled lip survives reversal, moves faster with the return and clears at a new front', () => {
  const pool = sheet(0.015)
  const { model, drift } = pool
  const step = () => drift.bank(pool, dt)
  drift.lip[i] = 1
  for (let j = 0; j < 12; j++) step()
  const held = drift.lip[i]
  assert(held > 0.75 && held < 1 && drift.lip[i - w] === 0)
  model.v[i] = -0.09
  step()
  const first = drift.lip[i - w]
  assert(first > 0 && first < held * 0.05)
  model.v[i] = -0.5
  step()
  const tip = drift.lip[i - w]
  assert(tip - first > 4 * first)
  assert(drift.lip[i] + tip < held)
  model.v[i] = 0
  model.depth[i - w] = 0.14
  step()
  assert.equal(drift.lip[i - w], 0, 'overtaken end')
  assert(drift.lip[i] > 0.5, 'sheltered end')
  model.depth[i] = 0
  step()
  assert(!drift.lip.some(Boolean))
  assert(!model.c.some(Boolean))
})

test('a thin retreating lip peels into deeper wet cells without crossing dry or blocked faces', () => {
  function drained(d, blocked = false) {
    const pool = sheet(0.02)
    const { model, drift } = pool
    drift.lip[i] = 1
    model.depth[i] = d
    model.u[i] = 0.6
    model.v[i] = -0.6
    if (blocked) {
      model.depth[i + 1] = 0
      pool.solid[i - w] = 1
    }
    drift.bank(pool, dt)
    assert(drift.lip.every(x => x >= 0))
    assert(drift.lip.reduce((a, b) => a + b) < 1)
    assert.equal(drift.lip[i + 1], drift.lip[i - w])
    return drift.lip[i - w]
  }
  assert(drained(0.003) > 2 * drained(0.015))
  assert.equal(drained(0.003, true), 0)
})

test('only aerated current into an exposed wall packs a bank that peels away in stages', () => {
  for (const step of [1, -1, w, -w]) {
    const pool = sheet(0.06)
    const { model, drift } = pool
    const { lip } = drift
    const rock = i + step
    const normal = Math.abs(step) === 1 ? model.u : model.v
    const tangent = normal === model.u ? model.v : model.u
    const tick = () => drift.bank(pool, dt)
    pool.solid[rock] = 1
    model.bed[rock] = 0.1
    model.depth[rock] = 0
    normal[i] = Math.sign(step) * 0.55
    tick()
    assert(!lip.some(Boolean), 'clear approach')
    model.c[i] = 0.4
    model.depth[rock] = 0.15
    tick()
    assert(!lip.some(Boolean), 'overtopped rock')
    model.depth[rock] = 0
    normal[i] = 0
    tangent[i] = 0.55
    tick()
    assert(!lip.some(Boolean), 'parallel flow')
    tangent[i] = 0
    normal[i] = Math.sign(step) * 0.55
    for (let k = 0; k < 8; k++) tick()
    assert(lip[i] > 0.8 && lip[rock] === 0)
    normal[i] = model.c[i] = 0
    for (let k = 0; k < 30; k++) tick()
    const held = lip[i]
    assert(held > 0.5 && held < 0.8)
    normal[i] = normal[i - step] = -Math.sign(step) * 0.45
    const before = structuredClone(model)
    for (let k = 0; k < 5; k++) tick()
    assert.deepEqual(structuredClone(model), before)
    assert(lip[i] > lip[i - step] && lip[i - step] > lip[i - 2 * step] && lip[i - 2 * step] > 0)
    assert(lip.reduce((sum, x) => sum + x, 0) < held)
    model.depth[i - 2 * step] = 0.13
    tick()
    assert(lip[i] > 0 && lip[i - step] > 0 && lip[i - 2 * step] === 0)
    model.depth.fill(0)
    tick()
    assert(!lip.some(Boolean))
  }
})

test('a scanned tip in a flowing cell holds part of a passing lip without damming the sheet', () => {
  const pool = sheet(0.018)
  const { drift, model } = pool
  drift.peaks[i] = 0.04
  model.v[i] = 0.5
  const tick = () => drift.bank(pool, dt)
  tick()
  assert(!drift.lip.some(Boolean), 'no white outline')
  model.c[i] = 0.4
  model.depth[i] = 0.055
  tick()
  assert(!drift.lip.some(Boolean), 'submerged')
  model.depth[i] = 0.018
  const before = structuredClone(model)
  for (let k = 0; k < 6; k++) tick()
  assert.deepEqual(structuredClone(model), before)
  assert(drift.lip[i] > 0.7 && drift.lip[i + w] > 0 && drift.lip[i - w] === 0)
  drift.reset()
  assert(!drift.lip.some(Boolean))
  assert.equal(drift.peaks[i], Math.fround(0.04))
})

test('separating backwash opens the same moving film progressively through a turn', () => {
  for (const step of [1, -1, w, -w]) {
    const pool = sheet(0.016)
    const { drift, model } = pool
    const normal = Math.abs(step) === 1 ? model.u : model.v
    const direction = Math.sign(step)
    const j = i + step
    const tick = () => drift.bank(pool, dt)
    drift.lip[i] = 0.8
    model.depth[j] = 0.024
    normal[i] = normal[j] = direction * 0.15
    tick()
    assert(!drift.drawn.some(Boolean), 'translation')
    normal[j] = direction * 0.04
    tick()
    assert(!drift.drawn.some(Boolean), 'compression')
    normal[j] = direction * 0.4
    const before = structuredClone(model)
    tick()
    const first = drift.drawn[i] / drift.lip[i]
    assert(first > 0 && first < 0.1 && drift.drawn[j] > 0)
    for (let k = 0; k < 7; k++) tick()
    const stretched = drift.drawn[i] / drift.lip[i]
    assert(stretched > 4 * first && stretched < 1)
    assert.deepEqual(structuredClone(model), before)
    normal.fill(0)
    tick()
    assert(Math.abs(drift.drawn[i] / drift.lip[i] - stretched) < 1e-6)
    model.depth[j] = 0.125
    tick()
    assert.equal(drift.drawn[j], 0)
    assert(drift.drawn[i] > 0)
    drift.reset()
    assert(!drift.drawn.some(Boolean))
  }
})

test('a draining edge sweeps the stack into wet backwash only when the water moves', () => {
  const run = (speed, fall, blocked) => {
    const pool = sheet(0.013)
    const { model, drift } = pool
    pool.dt = 1 / 120
    model.depth[i] = 0.004
    model.head[i] = model.depth[i] + fall * pool.dt
    model.v[i] = -speed
    pool.solid[i - w] = +blocked
    drift.lip[i] = 1
    drift.drawn[i] = 0.4
    drift.bank(pool, dt)
    assert(drift.lip.reduce((sum, x) => sum + x, 0) < 1)
    for (const j of [i, i - w]) assert(Math.abs(drift.drawn[j] - 0.4 * drift.lip[j]) < 1e-6)
    return drift.lip[i - w]
  }
  assert.equal(run(0, 0.05, false), 0)
  assert.equal(run(0.08, 0.05, true), 0)
  const carried = run(0.08, 0, false)
  assert(carried > 0 && run(0.08, 0.025, false) > 3 * carried)
})

test('the wet end slips along a stone while the packed base clings', () => {
  for (const step of [1, -1, w, -w]) {
    const pool = sheet(0.02)
    const { drift, model } = pool
    const speed = Math.abs(step) === 1 ? model.u : model.v
    const wall = i + (speed === model.u ? w : 1)
    const j = i + step
    pool.solid[wall] = 1
    model.depth[wall] = 0
    model.depth[j] = 0.03
    speed[i] = speed[j] = 0.6 * Math.sign(step)
    const run = (drawn) => {
      drift.reset()
      drift.lip[i] = 0.06
      drift.drawn[i] = drawn
      drift.bank(pool, dt)
      assert.equal(drift.lip[wall], 0)
      assert(Math.abs((drift.lip[i] + drift.lip[j]) * (1 + dt * 0.36) - 0.06) < 1e-7)
      assert(drift.drawn.every((a, k) => a >= 0 && a <= drift.lip[k]))
      return drift.lip[j]
    }
    const pinned = run(0)
    assert(drift.drawn[i] > 0, 'the faster outer current stretches the contact')
    const free = run(0.06)
    assert(free > 5 * pinned)
    assert(Math.abs(run(0.03) - 0.5 * (pinned + free)) < 1e-7)
    model.depth[j] = 0.015
    assert.equal(run(0.06), run(0), 'no extra release up the beach')
    assert.equal(drift.drawn[i], 0)
  }
})

test('contact holds dense foam through a slow turn, then a faster current strips the base', () => {
  const pool = sheet(0.03)
  const { drift, model, solid } = pool
  const j = i - 1
  solid[i + 1] = 1
  model.bed[i + 1] = 0.1
  model.depth[i + 1] = 0
  // Measure mobility relative to the current so speed alone cannot
  // account for the change in adhesion.
  const mobility = (amount, speed) => {
    drift.reset()
    drift.lip[i] = amount
    model.u[i] = -speed
    drift.bank(pool, dt)
    return drift.lip[j] / (amount * speed * dt / pool.dx)
  }
  const slow = mobility(0.6, 0.22)
  assert(slow > 0 && slow < 0.5 * mobility(0.06, 0.22))
  assert(mobility(0.6, 0.9) > 2 * slow)
  model.u.fill(0)
  for (let t = 0; t < 600; t++) drift.bank(pool, dt)
  assert(!drift.lip.some(Boolean), 'a wet stone cannot keep a permanent ring')
})

test('a loose end outruns the stack only into deeper water with a single diagonal budget', () => {
  const pool = sheet(0.02)
  const { drift, model } = pool
  const x = i + 1, z = i - w
  const move = (speed, drawn) => {
    drift.reset()
    drift.lip[i] = 0.06
    drift.drawn[i] = drawn
    model.u[i] = speed
    model.v[i] = -speed
    drift.bank(pool, dt)
    assert(drift.drawn.every((a, k) => a >= 0 && a <= drift.lip[k]))
    assert(Math.abs(drift.lip.reduce((sum, x) => sum + x, 0) * (1 + dt * 0.36) - 0.06) < 1e-7)
    return [drift.lip[x], drift.lip[z]]
  }
  model.depth[x] = 0.03
  const stack = move(0.24, 0)
  const loose = move(0.24, 0.06)
  assert(loose[0] > 1.3 * stack[0] && loose[1] === stack[1])
  model.depth[z] = 0.03
  const fast = move(1.4, 0.06)
  assert(fast[0] === fast[1] && fast[0] < 0.03)
  assert(drift.lip[i] < 1e-6)
})

test('only a moving tail rides beyond the swash and sinks as the face lifts through it', () => {
  const pool = sheet(0.14)
  const { drift, model } = pool
  pool.dt = 1 / 120
  const run = (rise, speed, amount) => {
    drift.reset()
    drift.film[i] = 0.12
    drift.lip[i] = 0.18
    drift.drawn[i] = amount
    model.head[i] = model.depth[i] - rise * pool.dt
    model.u[i] = speed
    // The next cell is shallow enough to expose a leaking film.
    model.depth[i + 1] = 0.079
    drift.bank(pool, dt)
    assert(!drift.film.some(Boolean))
    assert.equal(drift.drawn[i], drift.lip[i])
    return drift.drawn[i]
  }
  const retreat = run(-0.05, 0.18, 0.06)
  const lifted = run(0.3, 0.18, 0.06)
  assert(retreat > 0.04 && retreat < 0.06 && lifted > 0 && lifted < retreat)
  assert.equal(run(0, 0, 0.06), 0)
  assert.equal(run(0, 0.18, 0), 0)
  model.depth[i] = 0.18
  assert.equal(run(0, 0.18, 0.06), 0)
})

test('a thread crosses deeper return flow and drains tip first as the crest arrives', () => {
  const pool = sheet(0.088)
  const { drift, model, front } = pool
  const j = i - w, k = i + w
  drift.lip[i] = drift.lip[j] = drift.lip[k] = 0.06
  drift.drawn[i] = drift.drawn[j] = 0.06
  for (let t = 0; t < 12; t++) drift.bank(pool, dt)
  assert(drift.lip[j] > 0.045 && drift.lip[j] > 4 * drift.lip[k])
  assert.equal(drift.lip[j], drift.lip[i])
  front[j] = 0.8
  for (let t = 0; t < 6; t++) {
    const was = drift.drawn[j]
    drift.bank(pool, dt)
    assert(drift.drawn[j] > 0 && drift.drawn[j] < was)
  }
  assert(drift.drawn[j] < 0.25 * drift.drawn[i])
  model.depth[j] = 0.125
  drift.bank(pool, dt)
  assert.equal(drift.lip[j], 0)
  assert(drift.drawn[i] > 0.04)
  assert(!model.c.some(Boolean))
})

test('a blocked lip divides along wet escape currents, retaining its base and loose web', () => {
  for (const axis of [1, w]) for (const obstacle of ['wall', 'tip']) {
    for (const closed of ['none', 'dry', 'solid', 'edge', 'still']) {
      // A resolved wall supersedes a sub-cell peak in the contact stencil.
      if (closed === 'solid' && obstacle === 'tip') continue
      const { drift, model, ...rest } = sheet(0.025)
      const side = axis === 1 ? w : 1
      const normal = axis === 1 ? model.u : model.v
      const tangent = axis === 1 ? model.v : model.u
      normal[i] = 0.6
      if (obstacle === 'wall') {
        rest.solid[i + axis] = 1
        model.bed[i + axis] = 0.1
      } else drift.peaks[i] = 0.1
      const a = i - side, b = i + side
      tangent[a] = -0.2
      tangent[b] = 0.4
      if (closed === 'dry') model.depth[b] = 0
      if (closed === 'solid') rest.solid[b] = 1
      if (closed === 'edge') rest.weight[b] = 0
      if (closed === 'still') tangent[b] = -0.1
      drift.lip[i] = 0.6
      drift.drawn[i] = 0.1
      const before = structuredClone(model)
      drift.bank({ ...rest, model }, dt)
      assert(drift.lip[a] > 0 && drift.lip[i] > 0.4)
      if (closed === 'none') assert(Math.abs(drift.lip[b] - 2 * drift.lip[a]) < 1e-6)
      else assert.equal(drift.lip[b], 0, closed)
      assert(drift.drawn[i] > 0 && !drift.drawn[a] && !drift.drawn[b])
      assert(Math.abs(drift.nextLip.reduce((sum, value) => sum + value, 0) - 0.6) < 1e-6)
      assert.deepEqual(structuredClone(model), before)
    }
  }
})

test('the loose end leaves a pinned bank on the first separating step and follows the faster outlet', () => {
  for (const sign of [-1, 1]) {
    const pool = sheet(0.018)
    const { drift, model } = pool
    const x = i + sign, z = i + sign * w
    pool.solid[i - sign] = pool.solid[i - sign * w] = 1
    model.depth[x] = model.depth[z] = 0.035
    model.u[i] = model.v[i] = sign * 0.27
    model.u[x] = sign * 0.62
    model.v[z] = sign * 0.14
    drift.lip[i] = 0.8
    const original = structuredClone(model)
    drift.bank(pool, dt)
    const { nextDrawn: web, nextLip: lip } = drift
    assert(web[x] > web[z] && web[z] > 0 && web[i] > web[x])
    assert(lip[i] > lip[x] + lip[z] && lip[i] > web[i])
    assert(Math.abs(lip[i] + lip[x] + lip[z] - 0.8) < 1e-6)
    assert(web.every((amount, k) => amount >= 0 && amount <= lip[k]))
    assert.deepEqual(structuredClone(model), original)
    drift.reset()
    drift.lip[i] = 0.8
    model.depth[x] = 0
    pool.solid[z] = 1
    drift.bank(pool, dt)
    assert.equal(lip[x] + lip[z] + web[x] + web[z], 0)
  }
})

test('a cross current can turn the bank without stripping it as fast as an outward flush', () => {
  const pool = sheet(0.03)
  const { drift, model, solid } = pool
  solid[i + 1] = 1
  model.depth[i + 1] = 0
  model.bed[i + 1] = 0.1
  function escape(across, along) {
    drift.reset()
    drift.lip[i] = 0.6
    model.u[i] = -across
    model.v[i] = along
    drift.bank(pool, dt)
    return drift.lip[i - 1] / across
  }
  assert(escape(0.15, 0.72) < 0.6 * escape(0.72, 0.15))
})

test('both visible paths hold at a wet face until the flow strips it or covers the rock', () => {
  function travel(speed, height) {
    const pool = sheet(0.02)
    const { drift, model, solid } = pool
    solid[i - 1] = 1
    model.bed[i - 1] = height
    model.depth[i - 1] = 0
    drift.film[i] = 0.24
    model.u.fill(speed)
    drift.bank(pool, dt)
    drift.advance({ ...pool, time: 0, dt })
    const [a, , b] = drift.fields
    assert.equal(a[i], b[i])
    return a[i] / a[i + 1]
  }
  assert(travel(0.2, 0.09) < 0.4)
  assert.equal(travel(1, 0.09), 1)
  assert.equal(travel(0.2, 0.005), 1)
})

test('a flooded ledge slows visible foam only while shallow and aerated', () => {
  function travel(depth, air) {
    const pool = sheet(depth)
    const { drift, model, solid } = pool
    pool.rock = [i]
    pool.base = new Float32Array(model.n)
    solid[i] = 1
    model.bed[i] = 0.07
    model.c[i] = air
    model.u.fill(0.3)
    drift.bank(pool, dt)
    drift.advance({ ...pool, time: 0, dt })
    assert.equal(model.c[i], air)
    assert.equal(model.u[i], 0.3)
    return drift.fields[0][i] / drift.fields[0][i + 1]
  }
  assert(travel(0.05, 0.08) < 0.7)
  assert.equal(travel(0.11, 0.08), 1)
  assert.equal(travel(0.05, 0), 1)
})

test('a draining shoulder sheds its share of a split lip without losing the packed base', () => {
  for (const axis of [1, -1, w, -w]) {
    const side = Math.abs(axis) === 1 ? w : 1
    function split(depth) {
      const pool = sheet(0.025)
      const { drift, solid, model } = pool
      solid[i + axis] = 1
      model.bed[i + axis] = 0.1
      const [normal, tangent] = side === w ? [model.u, model.v] : [model.v, model.u]
      normal[i] = Math.sign(axis) * 0.6
      tangent[i - side] = -0.4
      tangent[i + side] = 0.4
      model.depth[i - side] = depth
      drift.lip[i] = 0.6
      drift.bank(pool, dt)
      const { nextLip } = drift
      assert(Math.abs(nextLip[i] + nextLip[i - side] + nextLip[i + side] - 0.6) < 1e-6)
      return nextLip[i - side]
    }
    const wet = split(0.025), thin = split(0.006)
    assert(thin > 0 && thin < wet)
    assert(split(0.003) < thin)
    assert.equal(split(0.0025), 0)
  }
})

test('backwash strips a flooded pebble faster but an exposed shoulder still holds the bank', () => {
  function escape(clearance, secondFace) {
    const pool = sheet(0.04)
    const { model, drift, solid } = pool
    solid[i - 1] = 1
    model.bed[i - 1] = 0.04 - clearance
    model.depth[i - 1] = Math.max(0, clearance)
    if (secondFace) {
      solid[i - w] = 1
      model.bed[i - w] = 0.08
      model.depth[i - w] = 0
    }
    drift.lip[i] = 0.6
    model.u[i] = 0.2
    drift.bank(pool, dt)
    return drift.nextLip[i + 1]
  }
  const exposed = escape(-0.04, false), covered = escape(0.02, false)
  assert(covered > exposed)
  assert(escape(0.006, false) > exposed && escape(0.006, false) < covered)
  assert.equal(escape(0.02, true), exposed)
})

test('the first aerated load rounds wet shoulders while the thickest part stays upstream', () => {
  for (const axis of [1, -1, w, -w]) {
    const pool = sheet(0.025)
    const { model, drift, solid } = pool
    const side = Math.abs(axis) === 1 ? w : 1
    const [normal, tangent] = side === w ? [model.u, model.v] : [model.v, model.u]
    solid[i + axis] = 1
    model.bed[i + axis] = 0.1
    model.depth[i + axis] = 0
    normal[i] = 0.6 * Math.sign(axis)
    tangent[i - side] = -0.2
    tangent[i + side] = 0.4
    model.c[i] = 0.5
    const before = structuredClone(model)
    drift.bank(pool, dt)
    const a = drift.nextLip[i - side], b = drift.nextLip[i + side]
    assert(a > 0 && b > a && drift.nextLip[i] > a + b)
    assert(Math.abs(b - 2 * a) < 1e-6)
    assert(Math.abs(drift.nextLip[i] + a + b - 0.6) < 1e-6)
    assert(!drift.drawn.some(Boolean))
    assert.deepEqual(structuredClone(model), before)
  }
})

test('a separating film opens beside a stone without treating solid motion or rigid spin as strain', () => {
  function retained(wall, spin, cover) {
    const pool = sheet(0.02)
    const { model, drift, solid } = pool
    drift.film[i] = cover
    model.v[i + 1] = 0.4
    model.v[i - 1] = -0.4
    model.u[i + w] = spin ? -0.4 : 0.4
    model.u[i - w] = -model.u[i + w]
    if (wall) {
      solid[i + wall] = 1
      model.depth[i + wall] = 0
      model.u[i + wall] = model.v[i + wall] = 100
    }
    drift.bank(pool, dt)
    return drift.film[i] / cover
  }
  for (const wall of [1, -1, w, -w]) {
    for (const spin of [false, true])
      assert.equal(retained(wall, spin, 0.04), retained(0, spin, 0.04))
    const thin = retained(wall, false, 0.04), packed = retained(wall, false, 0.6)
    assert(thin < retained(wall, false, 0.15) && retained(wall, false, 0.15) < packed)
    assert.equal(packed, retained(wall, true, 0.6))
  }
})
