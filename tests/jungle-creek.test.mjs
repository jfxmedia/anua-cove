import test from 'node:test'
import assert from 'node:assert/strict'
import { creekAt, creekPath, falls, pool, landing, fallsView } from '../src/jungle-creek.js'
import { creekWater, creekRows, creekTop } from '../src/creek-water.js'
import { land } from '../src/coast.js'
import { Walker } from '../src/physics.js'
import { seaAxes, waterTile } from '../src/water.js'

function setup() {
  const image = { width: 516, height: creekRows, data: new Uint8Array(516 * creekRows * 4) }
  const updateRects = new Map()
  const field = creekWater({ image, userData: { updateRects } })
  return { field, image, updateRects }
}

test('a continuously wet, winding creek reaches a deep jungle pool on both meshes', () => {
  const { field } = setup()
  const end = creekPath.at(-1)
  // Measure to the spring beneath the slab, including the crossing of
  // the pool. The old highland sites should be dry forest again.
  const length = end.s + Math.hypot(falls.x - end.x, falls.z - end.z) + 1.6
  assert.ok(Math.abs(length - 50 * .3048) < .03)
  assert.ok(end.x > creekPath[0].x && end.s > Math.hypot(end.x - creekPath[0].x, end.z - creekPath[0].z))
  for (const [x, z] of [[17.9, 39], [38.4, 60], [44, 60]]) {
    assert.equal(creekAt(x, z), null)
    assert.equal(field.level(x, z, 0), 0)
    assert.ok(land(x, z) > 0)
  }
  const grids = [seaAxes(false), seaAxes(true)]
  let last = 0
  for (const { x, z, level } of creekPath) {
    assert.ok(level >= last)
    last = level
    for (const { xs, zs } of grids)
      assert.ok(waterTile(xs.find(u => u >= x), zs.find(v => v >= z)))
    if (z < 17.5) continue
    const surface = field.level(x, z, 0)
    assert.ok(Math.abs(surface - level) < .012)
    assert.ok(surface - land(x, z) > .1)
  }
  const { x, z } = falls
  assert.ok(field.level(pool.x, pool.z, 0) - land(pool.x, pool.z) > 2.3)
  assert.ok(Math.abs(field.level(x, z, 0) - field.level(x - .03, z, 0) - 1.83) < .001)
  assert.ok(land(x + 1.3, z) < field.level(x + 1.3, z, 0))
  assert.ok(land(x + 1.75, z) > field.level(x + 1.75, z, 0))
  assert.ok(creekAt(x + .2, z).vx < -1)
  assert.equal(field.level(-4, 3, .23), .23)
})

test('pool disturbances propagate out from the jets, independent of display rate', () => {
  const a = setup(), b = setup()
  let peak = 0, remote = 0
  for (let i = 0; i <= 360; i++) {
    a.field.advance(i / 60, pool)
    if (i % 2) continue
    b.field.advance(i / 60, pool)
    peak = Math.max(peak, Math.abs(a.field.level(landing, pool.z, 0) - falls.y))
    remote = Math.max(remote, Math.abs(a.field.level(pool.x, pool.z, 0) - falls.y))
  }
  assert.ok(peak > .01 && peak < .15)
  assert.ok(remote > .0002 && remote < peak / 2)
  assert.deepEqual(a.image.data, b.image.data)
  const [patch] = a.updateRects.values()
  assert.equal(a.updateRects.size, 1)
  assert.ok(patch.y >= creekTop && patch.width * patch.height < 7200)
  a.field.splash(pool.x, pool.z, .9)
  for (const { field } of [a, b]) field.advance(6.025, pool)
  assert.ok(a.field.level(pool.x, pool.z, 0) < b.field.level(pool.x, pool.z, 0) - .002)
  a.field.reset()
  assert.equal(a.field.level(pool.x, pool.z, 0), falls.y)
})

test('wade in, swim across the pool and step out through the shallows', () => {
  const { field } = setup()
  const p = new Walker([], () => {}, () => {}, (x, z) => field.level(x, z, 0))
  const [x, z, yaw] = fallsView
  Object.assign(p, { x, z, y: land(x, z) + 1.62, yaw })
  function walk(n) {
    for (let i = 0; i < n; i++) p.move({ forward: 1, side: 0 }, 1 / 60, i / 60)
  }
  walk(230)
  assert.ok(p.swimming && p.depth > 2 && p.x > pool.x - .5 && p.currentX < 0)
  p.yaw = Math.PI / 2
  walk(260)
  assert.ok(!p.swimming && p.depth < .6 && p.x < x + .65)
})
