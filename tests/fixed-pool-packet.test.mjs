import assert from 'node:assert/strict'
import { test } from 'node:test'
import { poolInput, poolPacketSize, poolResult } from '../src/pool-state.js'

const fields = ['depth', 'u', 'v', 'c', 'head']
const surface = ['previousDepth', 'front', 'shear', 'curl']
function fixture(n, seed) {
  const pool = { model: {} }
  const data = (Type) => Type.from({ length: n }, (_, i) => (++seed + i) / 7)
  for (const key of fields) pool.model[key] = data(Float64Array)
  for (const key of surface) pool[key] = data(Float32Array)
  return pool
}

test('fixed-pool request borrows the reply-only head space, including a longer wave schedule', () => {
  const n = 7
  for (const phases of [2, n, 3 * n]) {
    const phase = Float64Array.from({ length: phases }, (_, i) => i - 0.5)
    const main = fixture(n, 0), worker = fixture(n, 1000)
    const stale = worker.model.head.slice()
    const packet = new ArrayBuffer(poolPacketSize(n, phase.byteLength))
    const start = poolInput(main, packet, true)
    assert.equal(start, 48 * n)
    assert.equal(packet.byteLength, start + Math.max(8 * n, phase.byteLength))
    new Float64Array(packet, start, phases).set(phase)

    assert.equal(poolInput(worker, packet, false), start)
    for (const key of fields.filter(key => key !== 'head')) assert.deepEqual(worker.model[key], main.model[key])
    for (const key of surface) assert.deepEqual(worker[key], main[key])
    assert.deepEqual(worker.model.head, stale)
    assert.deepEqual(new Float64Array(packet, start, phases), phase)

    // The actual integrator replaces every head before using it. In the
    // reply, the last head must survive even a shorter or longer input tail.
    worker.model.head.fill(-99.5)
    assert.equal(poolResult(worker, packet, true), 56 * n)
    poolResult(main, packet, false)
    assert.deepEqual(main, worker)
  }
})
