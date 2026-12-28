import { strict as assert } from 'node:assert'
import test from 'node:test'
import { translate } from 'naga-wasm'
import * as T from 'three'
import { geometryBuffers } from '../gpu/buffers.js'
import { forestShader } from '../gpu/forest.js'
import { instanceBatches } from '../gpu/instances.js'
import { sceneryVisibility } from '../src/visibility.js'
import { walkProfile, walkSummary } from '../src/telemetry.js'

const limits = {
  maxComputeInvocationsPerWorkgroup: 256, maxComputeWorkgroupSizeX: 256,
  maxComputeWorkgroupStorageSize: 16384,
  maxStorageBuffersPerShaderStage: 8, maxStorageBufferBindingSize: 1 << 24,
  maxComputeWorkgroupsPerDimension: 65535, minStorageBufferOffsetAlignment: 256,
}
function crowns(count = 259) {
  const mesh = new T.InstancedMesh(new T.BoxGeometry(),
    new T.ShaderMaterial({ defines: { FOLIAGE: 1, COMPOUND: 1, RANGE_FADE: 1 } }), count)
  mesh.name = 'leaves-growth-1'
  mesh.userData.foliageRange = 66
  mesh.layers.enable(3)
  for (let i = 0; i < count; i++) {
    mesh.setMatrixAt(i, new T.Matrix4().makeTranslation(0, 0, i % 3 ? -5 : 5))
    mesh.setColorAt(i, new T.Color(i, 0, 0))
  }
  return mesh
}

test('indirect leaf selection validates and stays opt-in, with a bounded mask per lane', () => {
  assert.ok(translate({ from: 'wgsl', to: 'spirv', source: forestShader }).length)
  for (const [opt, max, count, variant, expected] of [
    [false, 256, 259, '', false], [true, 128, 259, '', false],
    [true, 256, 259, 'storage', false], [true, 256, 259, 'memory', false],
    [true, 256, 255, '', false], [true, 256, 8192, '', true], [true, 256, 8193, '', false],
    [true, 256, 259, 'hinged', false], [true, 256, 259, 'mirror', false],
  ]) {
    const mesh = crowns(count)
    if (variant === 'hinged') mesh.material.defines.SOFT = 1
    if (variant === 'mirror') mesh.layers.enable(2)
    const granted = { ...limits, maxComputeWorkgroupSizeX: max }
    if (variant === 'storage') granted.maxStorageBuffersPerShaderStage = 4
    if (variant === 'memory') granted.maxComputeWorkgroupStorageSize = 1024
    const batches = instanceBatches({ limits: granted }, opt)
    const visibility = sceneryVisibility(mesh, new T.Vector3(0, 1, 0), true, batches)
    assert.equal(batches.gpuFoliage, expected)
    visibility.dispose()
    assert.equal(batches.gpuFoliage, false)
  }
})

test('GPU eye draws use compacted offsets, restore unchanged shadow masks and exclude startup', () => {
  globalThis.GPUShaderStage = { COMPUTE: 4 }
  globalThis.GPUBufferUsage = { STORAGE: 1, VERTEX: 2, INDEX: 4, INDIRECT: 8, COPY_DST: 16 }
  const writes = new Map(), allocated = [], dispatches = [], draws = []
  const device = {
    limits, createBindGroupLayout() {}, createPipelineLayout() {}, createBindGroup() {},
    createShaderModule({ code }) { return code },
    createComputePipeline({ compute }) { return { ...compute, getBindGroupLayout() {} } },
    createBuffer(descriptor) {
      const buffer = { ...descriptor, destroy() { this.destroyed = true } }
      allocated.push(buffer)
      return buffer
    },
    queue: {
      writeBuffer(buffer, offset, data, start = 0, count = data.length) {
        assert.ok(offset + count * data.BYTES_PER_ELEMENT <= buffer.size)
        writes.set(buffer.label, data.slice(start, start + count))
      },
    },
  }
  const pass = {
    setPipeline(p) { this.pipeline = p }, setBindGroup() {}, end() {},
    dispatchWorkgroups(n) { dispatches.push([this.pipeline.module === forestShader, n]) },
    setIndexBuffer() {}, setVertexBuffer() {},
    drawIndexed(count, instances) { draws.push([count, instances]) },
    drawIndexedIndirect(buffer, offset) {
      assert.equal(buffer.usage & GPUBufferUsage.INDIRECT, GPUBufferUsage.INDIRECT)
      assert.ok(offset + 20 <= buffer.size)
      draws.push([buffer.label, offset])
    },
  }
  const world = new T.Group(), a = crowns(259), b = crowns(291)
  world.add(a, b)
  const gpu = geometryBuffers(device, true)
  const visibility = sceneryVisibility(world, new T.Vector3(0, 1, 0), true, gpu.batches)
  const eye = new T.PerspectiveCamera(70, 1, 0.1, 100)
  const sun = new T.OrthographicCamera(-20, 20, 20, -20, 0.4, 79)
  function render(meshes) {
    dispatches.length = draws.length = 0
    writes.clear()
    gpu.compact({ beginComputePass: () => pass }, meshes)
    const stats = { calls: 0, triangles: 0, gpuFoliageDraws: 0 }
    for (const mesh of meshes) gpu.draw(pass, mesh, [gpu.batches.get(mesh)], stats)
    assert.equal(stats.calls, meshes.length)
    return stats
  }
  visibility.cameras(eye, eye, false, null, new T.Vector3(2, 1, 3))
  visibility.prepareAll(0)
  assert.equal(render([a, b]).gpuFoliageDraws, 0)
  visibility.prepare(sun, 3)
  const shadows = render([a, b])
  const masks = writes.get('Instance masks')
  assert.ok(shadows.triangles && masks.length)
  assert.deepEqual(render([a, b]), shadows)
  assert.equal(dispatches.length, 0)
  visibility.prepare(eye, 0)
  assert.deepEqual(render([b, a]), { calls: 2, triangles: 0, gpuFoliageDraws: 2 })
  assert.deepEqual(draws, [['Forest draws', 0], ['Forest draws', 20]])
  assert.deepEqual(dispatches, [[true, 2]])
  const views = writes.get('Forest views'), words = new Uint32Array(views.buffer)
  assert.deepEqual([...views.slice(24, 27)], [2, 1, 3])
  assert.ok(views[27] > 66 ** 2)
  assert.deepEqual([...words.slice(28, 32)], [259, 259, 291, 36])
  assert.deepEqual([...words.slice(60, 64)], [0, 0, 259, 36])
  const bounds = writes.get('Forest wind bounds')
  assert.ok(bounds[0] < -0.58 && bounds[4] > 0.58)
  // A hidden batch cannot retain its previous command offset.
  render([a])
  assert.deepEqual(draws, [['Forest draws', 0]])
  visibility.prepare(sun, 3)
  assert.deepEqual(render([a, b]), shadows)
  assert.deepEqual(writes.get('Instance masks'), masks)
  a.geometry.setDrawRange(0, 3)
  visibility.prepare(eye, 0)
  assert.equal(render([a, b]).gpuFoliageDraws, 1)
  assert.deepEqual(draws, [[3, 172], ['Forest draws', 0]])
  visibility.dispose()
  for (const buffer of allocated.filter(x => x.label?.startsWith('Forest'))) assert.ok(buffer.destroyed)
})

test('walk summaries label unavailable GPU leaf triangle counts only for indirect runs', () => {
  const sample = { at: 1, shoreMs: 0, triangles: 14, draws: 4 }
  function summary(gpuFoliageDraws) {
    const sections = walkProfile([16], [{ ...sample, gpuFoliageDraws }])
    return walkSummary({ sections, frames: 1, fps: 62.5, mean: 16, p95: 16 })
  }
  assert.doesNotMatch(summary(0), /GPU foliage/)
  assert.match(summary(3), /Triangle counts exclude those leaves/)
})
