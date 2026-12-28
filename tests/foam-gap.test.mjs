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
