import test from 'node:test'
import assert from 'node:assert/strict'
import { BoxGeometry } from 'three'
import { RockFlow } from '../src/rock-flow.js'
import { land, placements } from '../src/coast.js'
import { Walker, resolve } from '../src/physics.js'
import { duration, runStep } from '../src/route.js'
import { tide } from '../src/surf.js'
import { Swash } from '../src/swash.js'
import { summarize } from '../src/telemetry.js'
test('zero-time boot or resumption preserves a finite camera', () => {
  const player = new Walker([], () => {})
  player.move({ forward: 0, side: 0 }, 0, 0)
  runStep(player, 0, 0, 0)
  assert(Number.isFinite(player.y))
})
test('replay completes with the same impact at dissimilar frame cadences', () => {
  for (const dt of [1 / 60, 1 / 24, 0.273, 1.55]) {
    const hits = [],
      player = new Walker([], (...hit) => hits.push(hit))
    for (let t = 0; t < duration; t += dt)
      runStep(player, t, Math.min(duration, t + dt), 1.3 + Math.min(duration, t + dt))
    assert(player.z < -6.5 && player.depth > 0.15)
    assert.equal(player.splashes, 1)
    assert(player.wetSteps >= 16)
    assert.equal(hits.length, player.wetSteps + 1)
    for (const [x, z, t] of hits) assert(tide(x, z, t) > land(x, z))
  }
})
test('repeated waves cross both ways and leave something that dries', () => {
  const field = new Swash()
  field.flow.bake()
  const cell = field.cells.find((c) => c.y > 0.153 && c.y < 0.17 && Math.abs(c.x) < 1)
  let max = 0,
    min = 255,
    count = 0,
    prior = false
  for (let t = 0; t < 17; t += 0.094) {
    const wet = tide(cell.x, cell.z, t) > cell.y
    if (wet !== prior) count++
    field.update(t)
    prior = wet
    if (t > 1) {
      const value = field.data[cell.i * 4]
      max = Math.max(max, value)
      min = Math.min(min, value)
    }
  }
  assert(count >= 4 && min < max - 15 && max === 255)
})
test('fast movement stops at a rock and diagonal movement slides', () => {
  const o = { x: 0, z: 0, rx: 2, rz: 1, a: Math.PI / 6 }
  const w = new Walker([o], () => {})
  w.x = 0
  w.z = 4
  w.yaw = 0
  w.move({ forward: 1, side: 0, fast: true }, 2, 2)
  assert(w.z > 1)
  const p = { x: 0, z: 0 }
  resolve(p, [o])
  assert(Math.hypot(p.x, p.z) > 2)
  w.move({ forward: 1, side: 1, fast: true }, 1.6, 3.6)
  assert(w.x > 2)
})
test('layout and frame aggregation are stable', () => {
  assert.deepEqual(placements(), placements())
  assert.deepEqual(summarize([20, 10, 30]), { frames: 3, mean: 20, p95: 30, fps: 50 })
})

test('sea-level cut produces opposed flow directions and metric distances', () => {
  const flow = new RockFlow(480, 360)
  const cube = new BoxGeometry(2, 2, 2)
  flow.cut(cube, 0, 0, 0, 1, 0, 1)
  flow.cut(cube, 6, 3, 0, 1, 0, 1)
  const data = flow.bake().image.data
  const sample = (x, z, c) => data[4 * (Math.floor((x + 24) * 10) + 480 * Math.floor((z + 12) * 10)) + c]
  assert(sample(1.5, 0, 0) > 240)
  assert(sample(-1.5, 0, 0) < 15)
  assert(Math.abs(sample(1.5, 0, 2) / 127.5 - 0.5) < 0.12)
  assert.equal(sample(5, 0, 2), 255)
})

test('rock height gates the moving waterline across both flow pages without changing currents', () => {
  const profile = {
    left: -0.1, south: -0.1, w: 2, h: 2, ppm: 10,
    bytes: Uint8Array.of(91, 135, 86, 152, 0, 0, 93, 143),
  }
  const w = 96, rows = 72
  const bake = (scan) => {
    const flow = new RockFlow(w, rows * 2, 2, scan)
    flow.cut(new BoxGeometry(2, 2, 2), 0, 0, 0, 1, 0, 1)
    return flow.bake().image.data
  }
  const clear = bake(null), data = bake(profile)
  for (let i = 0; i < data.length; i += 4) {
    for (let j = 0; j < 3; j++) assert.equal(data[i + j], clear[i + j])
    assert.equal(clear[i + 3], 0)
  }
  for (const [layer, left, south, span] of [[0, -24, -12, 48], [1, -68, -30, 136]]) {
    const x = Math.floor(-left * w / span - 0.5)
    const z = Math.floor(-south * w / span - 0.5) + rows * layer
    for (const k of [0, 1, w, w + 1]) assert.equal(data[4 * (x + z * w + k) + 3], 152)
    assert.equal(data[4 * (x + z * w + 3) + 3], 0)
  }
})
