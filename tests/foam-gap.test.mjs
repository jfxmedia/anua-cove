import { test } from 'node:test'
import assert from 'node:assert/strict'
import { FoamTrails } from '../src/foam-trails.js'
import { Swash } from '../src/swash.js'
import { sandStart } from '../src/wave-layout.js'
import { swellTest } from './swell-fixture.mjs'

test('skipped time drains lifted film and discards peeling credit from the old lip', () => {
  const trails = new FoamTrails(7, 7, 0.1, false)
  const root = { age: 1, spent: 0.95, life: 1, strength: 1 }
  const tip = { age: 1, spent: 0.3, life: 2, liquid: 0.9, prev: root }
  trails.live.push(root, tip)
  trails.peeling[24] = 0.02
  trails.skip(0.25)
  assert.deepEqual(trails.live, [tip])
  assert.equal(root.strength, 0)
  assert.equal(trails.peeling[24], 0)
  assert.equal(tip.age, 1.25)
  assert.ok(tip.spent > 0.3 && tip.liquid < 0.9)
})

// Compare the packed atlas including rows beyond the new painted extent.
function checkAtlas(shore) {
  const { data, width } = shore.atlas.image
  for (const basin of [shore.pool, shore.sand]) {
    const { w, h, bytes } = basin
    const x = basin === shore.pool ? 0 : sandStart
    const pitch = 4 * 3 * w
    for (let y = h; y < 4 * h; y++) {
      const at = 4 * (width * y + x)
      assert.deepEqual(data.subarray(at, at + pitch), bytes.subarray(y * pitch, (y + 1) * pitch))
    }
  }
}

swellTest('trails survive pauses and short stalls but expire during a long inland trip', () => {
  const shore = new Swash(false, true)
  shore.flow.bake()
  shore.installPool(false)
  shore.setParticles(true)
  const beach = { x: -5, z: -0.3 }
  const { sand, pool } = shore
  let t = 1
  for (let j = 0; j < 45; j++) {
    t = 1 + j / 30
    shore.update(t, 8.5, beach)
  }
  const ages = new Map(sand.trails.live.map((p) => [p, p.age]))
  assert.ok(ages.size > 0 && sand.trails.paintedRows > sand.h)
  shore.update(t, 8.5, beach)
  for (const [p, age] of ages) assert.equal(p.age, age)

  t += 0.23
  shore.update(t, 8.5, beach)
  const survivor = sand.trails.live.find((p) => ages.has(p))
  assert.ok(survivor && Math.abs(survivor.age - ages.get(survivor) - 0.23) < 1e-6)
  assert.ok(pool.trails.paintedRows > pool.h)
  const old = new Set([...sand.trails.live, ...pool.trails.live])
  const sleep = () => {
    shore.update(t + 0.1, 8.5, { x: 0.38, z: 30 })
    shore.update(t + 15, 8.5, { x: 0.38, z: 27 })
    assert.equal(shore.sectors.cove, false)
  }
  const wake = () => {
    t += 15.1
    shore.update(t, 8.5, { x: 0.38, z: 25.9 })
    assert.equal(shore.sectors.cove, true)
    checkAtlas(shore)
  }
  sleep()
  assert.ok(sand.trails.live.includes(survivor))
  wake()
  for (const basin of [sand, pool]) {
    assert.ok(basin.stats.skipped > 15)
    assert.ok(!basin.trails.live.some((p) => old.has(p)))
  }
  assert.ok(sand.trails.live.length > 0 && sand.trails.film.x1 > 0)
  sleep()
  shore.setParticles(false)
  const { origin, data, pitch } = sand.trails.film
  for (let y = 0; y < 3 * sand.h; y++) {
    const at = origin + y * pitch
    assert.ok(data.subarray(at, at + 4 * 3 * sand.w).every((byte) => byte === 128))
  }
  checkAtlas(shore)
  wake()
  for (const basin of [sand, pool]) {
    assert.equal(basin.trails.live.length, 0)
    assert.equal(basin.trails.paintedRows, basin.h)
    assert.ok(!basin.bytes.subarray(4 * 3 * basin.w * basin.h).some(Boolean))
  }
})

swellTest('a sleeping stream drains surface foam at the local fresh fraction and keeps new drops', () => {
  const shore = new Swash(false, true)
  shore.flow.bake()
  shore.installPool(false)
  const beach = { x: -5, z: -.3 }, inland = { x: 0, z: 30 }
  const b = shore.spring, { c } = b.model
  shore.update(18, 8.5, beach)
  const fresh = b.index(6.6, 7), salt = b.index(6.4, -2)
  assert(b.model.depth[fresh] > .02 && b.model.depth[salt] > .02)
  c[fresh] = 1
  c[salt] = 0
  b.foam[fresh] = b.foam[salt] = .8
  const age = (value, seconds, fraction) =>
    Math.fround(value * (1 - (.78 + .91 * fraction) / 40) ** (seconds * 40))
  const start = b.time
  shore.update(18.1, 8.5, inland)
  shore.update(33, 8.5, inland)
  const missed = 33 - 1 / 30 - start
  shore.bubbles(6.6, 7, .5)
  shore.bubbles(6.6, 7, .5)
  const mixed = Math.fround(Math.fround(age(Math.fround(.8), missed, 1) + .22) + .22)
  assert.equal(b.foam[fresh], mixed)
  assert.equal(b.foam[salt], age(Math.fround(.8), missed, 0))
  const force = b.force
  let steps = 0
  b.force = function (t) {
    steps++
    assert.equal(c[fresh], 1)
    assert.equal(c[salt], 0)
    assert.equal(this.foam[fresh], age(mixed, .25, 1))
    assert.equal(this.foam[salt], age(age(Math.fround(.8), missed, 0), .25, 0))
    force.call(this, t)
  }
  shore.update(33.25, 8.5, beach)
  assert.equal(steps, 1)
  assert.equal(b.bytes[4 * fresh + 3], Math.round(255 * b.foam[fresh]))
  b.force = force
  shore.update(33.4, 8.5, inland)
  shore.update(49, 8.5, beach)
  assert(b.foam[fresh] < .001)
})

swellTest('a sleeping basin loses old tracer before a fresh splash and advances the remaining time once', () => {
  const shore = new Swash(false, true)
  shore.flow.bake()
  shore.installPool(false)
  shore.setParticles(false)
  const beach = { x: -5, z: -0.3 }
  const inland = { x: 0, z: 30 }
  const basins = [shore.pool, shore.sand]
  shore.update(18, 8.5, beach)
  shore.update(18.1, 8.5, inland)
  shore.update(33, 8.5, inland)
  // Check the source before the first hydraulic step can move the bubbles.
  function expectSource(b, i, value) {
    const step = b.boundary
    b.boundary = function (t) {
      assert.ok(Math.abs(this.model.c[i] - value) < 1e-12)
      this.boundary = step
      return step.call(this, t)
    }
  }
  const wet = b => b.model.depth.findIndex((d, i) => d > 0.02 && b.weight[i] === 1)
  for (const b of basins) {
    const { c } = b.model
    const i = wet(b)
    assert.ok(i >= 0)
    const x = b.bounds.left + (i % b.w + 0.5) * b.dx
    const z = b.bounds.south + (Math.floor(i / b.w) + 0.5) * b.dx
    c[i] = 0.8
    shore.bubbles(x, z, 1)
    const aged = 0.8 * Math.exp(-0.81 * (33 - 1 / 30 - b.time))
    const mixed = aged + 0.39 * (1 - aged)
    assert.ok(Math.abs(c[i] - mixed) < 1e-12)
    expectSource(b, i, mixed * Math.exp(-0.81 * 0.25))
  }
  shore.update(33.25, 8.5, beach)
  // A slow frame at the beach has no sleeping interval. A subsequent
  // trip without a fresh splash still drains the original tracer.
  for (const b of basins) {
    const i = wet(b)
    b.model.c[i] = 0.6
    expectSource(b, i, 0.6)
  }
  shore.update(33.55, 8.5, beach)
  shore.update(33.65, 8.5, inland)
  for (const b of basins) {
    const i = wet(b)
    b.model.c[i] = 0.7
    expectSource(b, i, 0.7 * Math.exp(-0.81 * (36 - 1 / 30 - b.time)))
  }
  shore.update(36, 8.5, beach)
  // The ridge already uses the shorter wake budget before the usual
  // replay limit expires. A drop at 180 ms is still new at 200 ms.
  shore.update(36.18, 8.5, inland)
  for (const b of basins) {
    const i = wet(b)
    const x = b.bounds.left + (i % b.w + 0.5) * b.dx
    const z = b.bounds.south + (Math.floor(i / b.w) + 0.5) * b.dx
    b.model.c[i] = 0
    shore.bubbles(x, z, 1)
    expectSource(b, i, 0.39 * Math.exp(-0.81 * 0.02))
  }
  shore.update(36.2, 8.5, beach)
  for (const b of basins) assert.equal(b.boundary, Object.getPrototypeOf(b).boundary)
})
