import assert from 'node:assert/strict'
import { swellTest as test } from './swell-fixture.mjs'
import { Spring } from '../src/spring.js'
import { BranchFlow } from '../water/flow.js'
import { Swash } from '../src/swash.js'
import { measurement, shot } from '../water/route.js'

function steps(stream, flow, n) {
  for (let j = 0; j < n; j++) {
    stream.time = (stream.time ?? -stream.dt) + stream.dt
    stream.force(stream.time)
    flow.before()
    stream.model.advance(stream.dt)
    stream.transport()
    flow.after()
  }
  stream.surface()
  const balance = stream.model.volume() - stream.initial - stream.stats.exchange - stream.stats.inflow
  assert(Math.abs(balance) < 1e-6, 'branch must not add or remove water')
}

test('fallen wood raises the upstream head and diverts flow through the gap', () => {
  const open = new Spring(),
    stream = new Spring()
  const flow = new BranchFlow(stream),
    bed = stream.model.bed.slice()
  steps(open, new BranchFlow(open), 280)
  flow.down = true
  steps(stream, flow, 280)
  assert(flow.hit)
  assert(stream.level(6.5, 12, 7) > open.level(6.5, 12, 7) + 0.012)
  assert(stream.sample(stream.model.v, 7.5, 11) < open.sample(open.model.v, 7.5, 11) - 0.09)
  assert(stream.sample(flow.silt, 6, 10) > 0.03)
  assert.equal(stream.sample(flow.silt, 7, 14), 0)
  const leaf = { x: 6.5, z: 11.75, spin: 1 }
  flow.deflect(leaf, 0.02)
  assert(leaf.z > 11.8)
  flow.down = false
  steps(stream, flow, 70)
  assert.deepEqual(stream.model.bed, bed)
  const released = { ...leaf }
  flow.deflect(leaf, 0.02)
  assert.deepEqual(leaf, released)
  assert(flow.silt.some((v) => v > 0))
  flow.reset()
  assert(flow.silt.every((v) => v === 0))
})

test('resetting midway restores the bed and the tracer stays in spare atlas rows', () => {
  const stream = new Spring(),
    flow = new BranchFlow(stream),
    bed = stream.model.bed.slice()
  flow.down = true
  steps(stream, flow, 30)
  assert.notDeepEqual(stream.model.bed, bed)
  const { w, h } = stream,
    width = 2 * w,
    height = 2 * h
  const data = new Uint8Array(4 * width * height).fill(127)
  flow.pack({ image: { data, width, height } })
  assert(data.slice(0, 4 * width * h).every((v) => v === 127))
  for (let j = h; j < height; j++)
    assert(data.subarray(j * 4 * width, j * 4 * width + 4 * w).every((v) => v === 127))
  assert(data.some((v) => v > 127))
  flow.reset()
  assert.deepEqual(stream.model.bed, bed)
})

test('branch, plume and stream remain in step on JS and WebAssembly', () => {
  const pair = [false, true].map((fast) => {
    const swash = new Swash(true)
    swash.flow.bake()
    swash.installPool(true, fast)
    assert.equal(!!swash.kernel, fast)
    return new BranchFlow(swash.spring)
  })
  for (const closed of [true, false]) {
    for (const flow of pair) {
      flow.down = closed
      steps(flow.spring, flow, 60)
    }
    const [a, b] = pair
    for (const key of ['bed', 'depth', 'u', 'v', 'c'])
      assert.deepEqual(a.spring.model[key], b.spring.model[key])
    assert.deepEqual(a.silt, b.silt)
  }
})

test('comparison uses elapsed time, independent of renderer and frame rate', () => {
  const route = (fps) => Array.from({ length: 12 * fps }, (_, i) => shot(i / fps))
  const phone = route(30),
    pc = route(60)
  for (let i = 0; i < phone.length; i++) assert.deepEqual(phone[i], pc[i * 2])
  assert.equal(shot(0).name, 'Spring')
  assert.equal(shot(4).name, 'Breakers')
  assert(shot(10).y < -0.9)
  assert.equal(measurement([20, 21, 30, 55]).stalls, 1)
  assert.equal(measurement([20, 21, 30, 55]).p95, 55)
})
