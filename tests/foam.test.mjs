import { test } from 'node:test'
import assert from 'node:assert/strict'
import { FoamTrails } from '../src/foam-trails.js'
import { TidePool } from '../src/tide-pool.js'

test('foam drains and has opposing rim slopes without changing coverage, even on overlap', () => {
  const trails = new FoamTrails(7, 7, 0.1, false)
  const bytes = new Uint8Array(4 * 21 * 28)
  const cell = (x, z) => 4 * (21 * (17 + z) + 10 + x)
  const i = cell(0, 0)
  const raft = { x: 3, z: 3, radius: 2, age: 0, life: 2, strength: 0.8 }
  trails.live.push(raft)
  bytes[3] = 137
  trails.paint(bytes)
  assert.equal(bytes[i], 204)
  assert.equal(bytes[i + 1], 204)
  assert(bytes[cell(1, 0) + 2] > bytes[cell(-1, 0) + 2])
  assert(bytes[cell(0, 1) + 3] > bytes[cell(0, -1) + 3])
  raft.age = 1.2
  trails.paint(bytes)
  assert.equal(bytes[i], 204)
  assert.equal(bytes[i + 1], 0)
  for (let j = 0; j < 24; j++) trails.live.push({ ...raft, age: 0 })
  trails.paint(bytes)
  assert.equal(bytes[i], 255)
  assert.equal(bytes[i + 1], 51)
  for (let j = 4 * 21 * 7; j < bytes.length; j += 4)
    for (let k = 1; k <= 3; k++) assert(bytes[j + k] <= bytes[j])
  trails.reset()
  trails.paint(bytes)
  assert.equal(bytes[3], 137)
  assert(bytes.subarray(4 * 21 * 7).every((v) => v === 0))
})

test('rising counterflows make a short visible fold at rest without adding mass, shear or tracer', () => {
  const pool = new TidePool({ at: () => null }, false)
  const { w, v, depth, c } = pool.model
  const i = pool.index(-7.66, -2.29)
  const alpha = 4 * (Math.floor(i / w) * 3 * w + (i % w)) + 3
  const dt = 1 / 30
  depth.fill(0.1)
  v[i - w] = 0.4
  v[i + w] = -0.4
  pool.previousDepth.set(depth)
  pool.whitewater(dt)
  assert.equal(pool.front[i], 0)
  depth[i] = 0.12
  const level = depth[i]
  pool.whitewater(dt)
  pool.resolve()
  assert(pool.front[i] > 0.64)
  assert.equal(pool.bytes[alpha], Math.round(0.65 * 255))
  assert.equal(depth[i], level)
  assert.equal(v[i], 0)
  assert.equal(c[i], 0)
  assert.equal(pool.shear[i], 0)
  for (let j = 0; j < 3; j++) pool.whitewater(dt)
  assert(Math.abs(pool.front[i] - 0.65 / Math.E) < 1e-6)
  depth[i] = 0
  pool.whitewater(dt)
  assert.equal(pool.front[i], 0)
  depth[i] = 0.2
  pool.whitewater(dt)
  assert.equal(pool.front[i], 0)
  depth[i + w] = 0
  depth[i] = 0.25
  pool.whitewater(dt)
  assert.equal(pool.front[i], 0)
  depth[i + w] = 0.1
  v[i + w] = 0.3
  depth[i] = 0.3
  pool.whitewater(dt)
  assert.equal(pool.front[i], 0)
  pool.reset()
  assert(pool.front.every((v) => v === 0))
  pool.dispose()
})
