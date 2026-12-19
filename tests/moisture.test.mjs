import test from 'node:test'
import assert from 'node:assert/strict'
import { BoxGeometry } from 'three'
import { land } from '../src/coast.js'
import { Swash } from '../src/swash.js'
import { tide } from '../src/surf.js'
import { Walker } from '../src/physics.js'
import { SurfaceMemory } from '../src/impressions.js'
import { rockSpray } from '../src/spray.js'

test('a breaker wets sand and rock, sheen drains first and midday dries sooner', () => {
  const s = new Swash()
  const cell = s.cells.find((m) => Math.abs(m.x) < 0.12 && m.y > 0.125 && m.y < 0.15)
  const { x, y, z, i } = cell
  s.cells = [cell]
  const sample = (hour) => {
    s.reset()
    s.update(0, hour)
    assert(tide(x, z, 0) > y)
    assert.equal(s.film[i], 1)
    for (let j = 1; j <= 20; j++) s.update(j / 10, hour)
    assert(tide(x, z, 2) < 0)
    assert(s.wet[i] > 0.8 && s.film[i] < 0.2)
    assert(s.runup[i] > 0.13 && s.drain[i] < 0)
    assert(Math.abs(s.front[4 * i + 1] / 255 - 0.34 - s.runup[i]) < 0.002)
    return s.wet[i]
  }
  const dawn = sample(6.6),
    midday = sample(12)
  assert(dawn > midday + 0.04)
  for (let j = 21; j <= 30; j++) s.update(j / 10, 12)
  assert.equal(s.wet[i], 1)
  assert.equal(s.film[i], 1)
})
test('only the foamy tip stays on bare sand for a second and the next sheet clears it', () => {
  const s = new Swash(true)
  const cell = s.cells.find((c) => c.y > 0.11 && c.y < 0.13 && Math.abs(c.x) < 0.4)
  const { i, y } = cell
  const pool = { waterline: [y], shear: [0], model: { u: [0], v: [0], c: [0] } }
  Object.assign(cell, { basin: pool, poolIndex: 0, blend: 1 })
  s.cells = [cell]
  const edge = (time, depth, foam) => {
    pool.waterline[0] = y + depth
    pool.model.c[0] = foam
    s.update(time)
    assert(Math.abs(s.foam[i] - foam) < 1e-6)
    return s.front[4 * i + 3]
  }
  assert.equal(edge(0, 0.006, 0.4), 0)
  assert.equal(edge(0.1, -0.012, 0), 255)
  for (let j = 2; j <= 11; j++) assert(edge(j / 10, -0.012, 0) > 0)
  for (let j = 12; j <= 15; j++) edge(j / 10, -0.012, 0)
  assert.equal(edge(1.6, -0.012, 0), 0)
  edge(1.7, 0.006, 0)
  assert.equal(edge(1.8, -0.012, 0), 0)
  edge(1.9, 0.006, 0.4)
  assert(edge(2, -0.012, 0) > 0)
  assert.equal(edge(2.1, 0.07, 0.4), 0)
  assert.equal(edge(2.2, -0.012, 0), 0)
})
test('left and right feet transfer water independently, fade on dry sand and erode under a wave', () => {
  const m = new SurfaceMemory({ sample: () => 0 })
  const p = { x: 0, z: 4, lift: 0 }
  m.step(p, 0, 10)
  m.stepAt(0, -4, 0, -1, 0)
  m.stepAt(0, 4, 0, 1, 0)
  m.stepAt(0, 4, 0, -1, 0)
  m.stepAt(0, 4, 0, -1, 0)
  // Follow the same 13.3 cm contour on the steeper beach.
  m.stepAt(-0.046875, 0.859375, 0, 1, 1.1)
  assert.equal(m.prints.length, 4)
  const [dry, wet, second] = m.prints
  assert.equal(dry.water, 0)
  assert.equal(wet.water, 1)
  assert(second.water < wet.water && second.water > 0)
  for (let i = 1; i <= 60; i++) m.step(p, i * 0.1, 10)
  // A brief first lap removes most of the relief. Repeated coverage
  // reaches this upper-shore sample by ten seconds.
  assert(m.prints[3].shape < 0.09 && m.prints[3].shape > 0)
  assert(wet.water > 0.45 && wet.film < 0.005)
  for (let i = 61; i <= 100; i++) m.step(p, i * 0.1, 10)
  assert(m.eroded === 1 && m.prints.length === 3)
  m.deposit(0, -6, 0.006, 10)
  m.deposit(0, 11, 0.006, 10)
  assert.equal(m.patches.length, 1)
  m.step(p, 12, 12)
  assert(m.patches[0].film < m.patches[0].water)
  m.reset()
  assert.equal(m.prints.length + m.patches.length, 0)
  assert.equal(m.feet[0] + m.feet[1], 0)
})
test('foot contact comes from stride distance, goes quiet in flight and resumes with paired landing', () => {
  const hits = []
  const p = new Walker(
    [],
    () => {},
    (...args) => hits.push(args),
  )
  const input = { side: 0, forward: 1, fast: false }
  // The brisk walk stamps the sand at the new 86 cm spacing.
  p.move(input, 1, 1)
  assert.deepEqual(
    hits.map((h) => h[3]),
    [-1, 1, -1],
  )
  const along = (hit) => -hit[0] * Math.sin(p.heading) - hit[1] * Math.cos(p.heading)
  for (let i = 1; i < hits.length; i++) {
    assert(Math.abs(along(hits[i]) - along(hits[i - 1]) - 0.86) < 0.027)
  }
  p.jump(1)
  p.move(input, 0.55, 1.55)
  assert.equal(hits.length, 3)
  p.move(input, 0.26, 1.81)
  assert.equal(hits.length, 5)
  assert.deepEqual(
    hits.slice(-2).map((h) => h[3]),
    [-1, 1],
  )
  assert.equal(hits[3][4], hits[4][4])
})
test('rising water can throw spray off the exposed face but never off an empty water tile', () => {
  const s = new Swash()
  s.flow.bake()
  assert.equal(rockSpray(s, false).sites.length, 0)
  s.flow.cut(new BoxGeometry(2, 1.8, 1.8), 0, 0, -1.25, 1, 0, 1)
  s.flow.bake()
  const spray = rockSpray(s, false)
  assert(spray.sites.length > 0)
  s.cells = s.cells.filter((q) => Math.abs(q.x) < 1.4 && Math.abs(q.z + 1.25) < 1.6)
  for (let j = 0; j <= 200; j++) {
    const t = j / 25
    s.update(t)
    spray.step(t, { x: 0, z: 0 }, (d) => {
      assert(d.y > land(d.x, d.z) - 0.02 && d.vy > 0)
      assert(tide(d.x, d.z, t) > tide(d.x, d.z, t - 0.08))
    })
  }
  assert(spray.total > 0)
  spray.reset()
  assert.equal(spray.total, 0)
})
