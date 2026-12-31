import assert from 'node:assert/strict'
import test from 'node:test'
import { cascadeSkin } from '../src/cascade-skin.js'
import { cascadeFlow, rate } from '../src/cascade.js'
import { falls } from '../src/jungle-creek.js'

test('waterfall uploads retain the live index span across culling and spray changes', () => {
  const flow = cascadeFlow(), { geometry, update } = cascadeSkin()
  const { drawRange, index } = geometry
  flow.advance(73, () => falls.y, () => {})
  const time = (flow.tick + .37) / rate
  update(time, flow, true)
  const count = drawRange.count
  assert(count > 0 && count < index.count && count % 6 === 0)
  assert.deepEqual(index.updateRanges, [{ start: 0, count }])
  const original = index.array.slice(0, count)
  const vertices = geometry.attributes.position.updateRanges[0].count / 3
  const used = new Set(original)
  assert(used.size > .9 * vertices, 'dry chart regions should not be uploaded')
  for (const id of used) assert(id < vertices)
  // A culled draw has not consumed the first upload yet.
  update(time, flow, false)
  assert(drawRange.count < count)
  assert.deepEqual(index.updateRanges, [{ start: 0, count }])
  index.clearUpdateRanges()
  update(time, flow, false)
  assert.deepEqual(index.updateRanges, [{ start: 0, count: drawRange.count }])
  update(time, flow, true)
  assert.deepEqual(index.updateRanges, [{ start: 0, count }])
  assert.deepEqual(index.array.subarray(0, drawRange.count), original)
})
