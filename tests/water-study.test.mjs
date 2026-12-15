import assert from 'node:assert/strict'
import { swellTest as test } from './swell-fixture.mjs'
import { Spring } from '../src/spring.js'
import { BranchFlow } from '../water/flow.js'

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
  steps(stream, flow, 27)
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
