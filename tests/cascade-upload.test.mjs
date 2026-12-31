import assert from 'node:assert/strict'
import test from 'node:test'
import { maxBeads, showDrop } from '../src/cascade-packet.js'
import { cascadeSkin, columns } from '../src/cascade-skin.js'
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

test('each packed drop keeps 48 facets and three wireframe labels at full spray capacity', () => {
  const { geometry, update } = cascadeSkin()
  const state = { tick: 0, samples: [], film: { channels: [] }, events: [], crowns: [], obstacles: [] }
  for (let i = 1; state.events.length < maxBeads; i++) {
    const t = -.01 - i / 10000, r = .004
    if (showDrop(t, r)) state.events.push({ x: 12, y: 2, z: falls.z, vx: 0, vy: -1, vz: 0, t, r, remaining: .2 })
  }
  update(0, state, false)
  const { index, drawRange, attributes: { position, path } } = geometry
  const start = position.updateRanges[0].count / 3, first = drawRange.count
  position.clearUpdateRanges()
  update(0, state, true)
  const end = position.updateRanges[0].count / 3
  assert.equal(end - start, 36 * maxBeads)
  assert.equal(drawRange.count - first, maxBeads * 48 * 3)
  for (let j = first; j < drawRange.count; j += 3) {
    const labels = new Set()
    for (let k = j; k < j + 3; k++) {
      const i = index.getX(k)
      assert(i >= start && i < end)
      assert.equal(path.getY(i), 4)
      labels.add((i % columns + 3 - Math.floor(i / columns) % 3) % 3)
    }
    assert.equal(labels.size, 3)
  }
})
