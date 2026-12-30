import assert from 'node:assert/strict'
import test from 'node:test'
import { cascadeWorker, copyCascade } from '../src/cascade-worker.js'
import { cascadeSkin } from '../src/cascade-skin.js'
import { cascadeFlow, rate } from '../src/cascade.js'
import { falls } from '../src/jungle-creek.js'

test('only this frame can consume a waterfall reply, including timeout, recovery and shutdown', async (t) => {
  const flow = cascadeFlow(), reference = cascadeSkin(), { geometry } = cascadeSkin()
  const advance = i => flow.advance(i, () => falls.y, () => {})
  const packets = []
  const thread = {
    terminate() {},
    postMessage(data, transfer) {
      packets.push(structuredClone(data, { transfer }))
    },
  }
  const builder = cascadeWorker(() => thread)
  advance(10)
  assert.equal(builder.start(10 / rate, flow, true), undefined, 'cold worker')
  const original = globalThis.self
  t.after(() => {
    if (original === undefined) delete globalThis.self
    else globalThis.self = original
  })
  globalThis.self = {
    postMessage(data, transfer) {
      thread.onmessage({ data: structuredClone(data, { transfer }) })
    },
  }
  await import('../src/cascade-thread.js')
  const respond = () => self.onmessage({ data: packets.shift() })
  const late = builder.start(10 / rate, flow, true)
  assert(await late.join())
  assert(!late.result)
  advance(11)
  assert.equal(builder.start(11 / rate, flow, true), undefined, 'busy worker')
  respond()
  assert(!late.result)
  for (const i of [12, 13]) {
    advance(i)
    const time = (i + .45) / rate
    const job = builder.start(time, flow, true)
    if (i === 12) respond()
    const result = job.join()
    if (i === 13) respond()
    assert(await result)
    copyCascade(geometry, job.result)
    reference.update(time, flow, true)
    const { vertices, count } = job.result
    assert.equal(count, reference.geometry.drawRange.count)
    assert.equal(geometry.drawRange.count, count)
    assert.equal(vertices, reference.geometry.attributes.position.updateRanges[0].count / 3)
    assert.deepEqual(geometry.index.array.subarray(0, count), reference.geometry.index.array.subarray(0, count))
    for (const [key, a] of Object.entries(geometry.attributes)) {
      const other = reference.geometry.attributes[key]
      // A frame built locally can leave different stale values in unused
      // slots of the sheet. Check every component that can be drawn.
      for (const i of new Set(geometry.index.array.subarray(0, count))) {
        const start = i * a.itemSize
        for (let j = start; j < start + a.itemSize; j++) assert.equal(a.array[j], other.array[j])
      }
      other.clearUpdateRanges()
    }
  }
  const last = builder.start(13 / rate, flow, true)
  const joined = last.join()
  thread.onerror()
  assert(await joined)
  assert(!last.result)
  assert.equal(builder.start(13 / rate, flow, true), undefined)
})
