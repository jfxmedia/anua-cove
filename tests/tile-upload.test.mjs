import assert from 'node:assert/strict'
import test from 'node:test'
import { tileBatches } from '../gpu/tiles.js'

test('tile uploads preserve dispatch offsets through submission, reuse, growth and overflow', (t) => {
  for (const key of ['GPUBufferUsage', 'GPUShaderStage']) {
    if (globalThis[key]) continue
    globalThis[key] = { STORAGE: 1, INDEX: 2, COPY_DST: 4, COMPUTE: 8 }
    t.after(() => delete globalThis[key])
  }
  const writes = [], dispatches = []
  const tiles = tileBatches({
    limits: { minStorageBufferOffsetAlignment: 256 },
    createBindGroupLayout({ entries }) {
      assert.deepEqual(entries.map(e => e.buffer.hasDynamicOffset), [true, false, false])
    },
    createPipelineLayout() {}, createComputePipeline() {}, createShaderModule() {},
    createBuffer({ size }) {
      return { data: new Uint32Array(size / 4), destroy() { this.dead = true } }
    },
    createBindGroup({ entries }) { return entries.map(e => e.resource) },
    queue: {
      writeBuffer(buffer, offset, data, start, size) {
        assert.equal(offset, 0)
        if (size !== undefined) writes.push(buffer)
        buffer.data.set(data.subarray(start, size))
      },
    },
  })
  const pass = {
    setPipeline() {},
    setBindGroup(i, [table, , visible], offsets, start, count) {
      const offset = offsets[start]
      assert.equal(count, 1)
      assert.equal(offset % 256, 0)
      assert(offset + table.size <= table.buffer.data.byteLength)
      dispatches.push({ table: table.buffer, offset, visible: visible.buffer })
    },
    dispatchWorkgroups(n) { dispatches.at(-1).groups = n },
  }
  function mesh(start, slots = 2) {
    const array = new Uint16Array(6000)
    const starts = new Int32Array(slots)
    starts.set([start * 2, 9000])
    return {
      isBatchedMesh: true, _multiDrawCount: 2,
      _multiDrawStarts: starts, _multiDrawCounts: [1026, 33],
      geometry: { index: { array, count: array.length }, drawRange: { count: 1059 }, addEventListener() {} },
    }
  }
  const a = mesh(3), b = mesh(6), c = mesh(9, 17000)
  const run = (...meshes) => tiles.compact(meshes, () => pass)
  run(a)
  run(b)
  assert.equal(writes.length, 0)
  run(c)
  tiles.upload()
  assert.equal(writes.length, 2)
  assert.deepEqual(dispatches.map(d => d.offset), [0, 256, 0])
  for (const [i, { table, offset, groups }] of dispatches.entries()) {
    assert.equal(table, writes[i === 2 ? 0 : 1])
    const spans = []
    for (let j = 0; j < groups; j++) {
      const k = offset / 4 + 2 * j
      const src = table.data[k], dst = table.data[k + 1]
      spans.push([src & 0x7ffffff, dst & 0x7ffffff, 1 + (src >>> 27) + ((dst >>> 27) << 5)])
    }
    const first = 3 * (i + 1)
    assert.deepEqual(spans, [[first, 1518, 1024], [first + 1024, 2542, 2], [4500, 2544, 33]])
  }
  run(a, b, c)
  tiles.upload()
  assert.equal(writes.length, 2)
  assert.equal(dispatches.length, 3)
  a._multiDrawCounts[0] = 4200
  a.geometry.drawRange.count = 4233
  run(a)
  tiles.upload()
  assert.equal(writes.length, 3)
  assert.equal(dispatches[0].visible.dead, true)
  assert.notEqual(dispatches[0].visible, dispatches[3].visible)
  assert.equal(dispatches[3].offset, 0)
  assert.equal(dispatches[3].groups, 6)

  // A moving shadow can use the original long runs without disturbing
  // the compacted camera buffer. Revisit the camera with no new upload.
  const bed = mesh(3)
  bed.geometry.index.array = new Uint16Array(24000)
  bed.geometry.index.count = 24000
  bed.material = { defines: { FLEX: 1, GRASS: 1 } }
  const camera = () => {
    bed.material.defines.SUN_PASS = 0
    bed._multiDrawStarts[1] = 9000
    bed._multiDrawCounts[0] = 1026
    bed.geometry.drawRange.count = 1059
    run(bed)
    tiles.upload()
  }
  camera()
  const visible = dispatches.at(-1).visible
  const before = writes.length
  bed.material.defines.SUN_PASS = 1
  bed._multiDrawStarts[1] = 30000
  bed._multiDrawCounts[0] = 13002
  bed.geometry.drawRange.count = 13035
  run(bed)
  tiles.upload()
  const draws = []
  let index
  const render = {
    setIndexBuffer(buffer) { index = buffer },
    drawIndexed(...args) { draws.push(args) },
  }
  assert.equal(tiles.draw(render, bed, 13035), 2)
  assert.notEqual(index, visible)
  assert.deepEqual(draws, [[13002, 1, 3], [33, 1, 15000]])
  camera()
  assert.equal(tiles.draw(render, bed, 1059), 1)
  assert.equal(index, visible)
  assert.equal(writes.length, before)
  assert.equal(visible.dead, undefined)
})
