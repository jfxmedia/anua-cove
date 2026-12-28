import { forestCulling } from './forest.js'

// One immutable source for static scenery. Moving objects and effects keep
// their ordinary attribute streams. A record is four matrix columns, linear
// RGB and the first contact blade, even if this pass uses only the matrix.
export const instanceStride = 80

const gather = `
struct Instance { transform:mat4x4f, tintBlade:vec4f }
struct Block { src:u32, dst:u32, mask:u32 }
@group(0) @binding(0) var<storage,read> blocks:array<Block>;
@group(0) @binding(1) var<storage,read> source:array<Instance>;
@group(0) @binding(2) var<storage,read_write> visible:array<Instance>;

@compute @workgroup_size(32)
fn main(@builtin(workgroup_id) id:vec3u, @builtin(local_invocation_index) lane:u32){
  let block=blocks[id.x];
  let bit=1u<<lane;
  if((block.mask & bit)!=0u){
    // Count earlier survivors. Atomic append could reorder overlapping leaves.
    let rank=countOneBits(block.mask & (bit-1u));
    visible[block.dst+rank]=source[block.src+lane];
  }
}`

// Each pair is the number of preceding survivors and a 32-bit visibility
// mask. Compare with the last submitted draw, even if a camera was skipped.
export function changedBlocks(batch, table, next) {
  const { base, selection, previous } = batch
  for (let i = 0; i < selection.length; i += 2) {
    const dst = selection[i],
      mask = selection[i + 1]
    if (previous[i] === dst && previous[i + 1] === mask) continue
    previous[i] = dst
    previous[i + 1] = mask
    if (!mask) continue
    table[next++] = base + (i / 2) * 32
    table[next++] = base + dst
    table[next++] = mask
  }
  return next
}

export function instanceBatches(device, gpuFoliage = false) {
  const forest = gpuFoliage ? forestCulling(device) : null
  const batches = new Map()
  let count = 0,
    words = 0,
    gpu
  function register(mesh) {
    const n = Math.ceil(mesh.count / 32)
    // Leave any late or oversized batches on the normal attribute path.
    if (
      gpu ||
      !n ||
      (count + mesh.count) * instanceStride > device.limits.maxStorageBufferBindingSize ||
      words + n > device.limits.maxComputeWorkgroupsPerDimension
    ) return
    const selection = new Uint32Array(n * 2)
    batches.set(mesh, {
      base: count,
      selection,
      previous: new Uint32Array(n * 2),
      size: mesh.count,
    })
    words += n
    count += mesh.count
    return selection
  }

  function allocate() {
    const table = new Uint32Array(words * 3)
    const data = new Float32Array(count * 20)
    for (const [mesh, { base, size }] of batches) {
      const transform = mesh.instanceMatrix.array,
        tint = mesh.instanceColor.array,
        hinge = mesh.geometry.attributes.firstBlade?.array
      for (let i = 0; i < size; i++) {
        const j = (base + i) * 20
        data.set(transform.subarray(i * 16, i * 16 + 16), j)
        data.set(tint.subarray(i * 3, i * 3 + 3), j + 16)
        data[j + 19] = hinge?.[i] ?? 0
      }
    }
    const storage = (label, size, use) =>
      device.createBuffer({ label, size, usage: GPUBufferUsage.STORAGE | use })
    const blocks = storage('Instance masks', table.byteLength, GPUBufferUsage.COPY_DST)
    const source = storage('Static instances', data.byteLength, GPUBufferUsage.COPY_DST)
    const visible = storage('Visible instances', data.byteLength, GPUBufferUsage.VERTEX)
    device.queue.writeBuffer(source, 0, data)
    const pipeline = device.createComputePipeline({
      layout: 'auto',
      compute: { module: device.createShaderModule({ code: gather }) },
    })
    const group = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [blocks, source, visible].map((buffer, binding) => ({ binding, resource: { buffer } })),
    })
    return { blocks, source, visible, table, pipeline, group }
  }

  function compact(draws, begin) {
    if (!count) return
    gpu ??= allocate()
    let next = 0
    for (const mesh of draws) {
      const batch = batches.get(mesh)
      if (!batch) continue
      if (batch.forest?.planes) {
        forest.enqueue(batch, mesh, gpu)
        continue
      }
      // An indirect eye draw may have rewritten any prefix of this batch.
      // Restore all surviving CPU-selected instances on the next sun pass,
      // even when the shadow mask itself has not changed since last frame.
      if (batch.forest?.draws) {
        batch.previous.fill(0)
        batch.forest.draws = null
      }
      next = changedBlocks(batch, gpu.table, next)
    }
    forest?.dispatch(begin)
    if (!next) return
    device.queue.writeBuffer(gpu.blocks, 0, gpu.table, 0, next)
    const pass = begin()
    pass.setPipeline(gpu.pipeline)
    pass.setBindGroup(0, gpu.group)
    pass.dispatchWorkgroups(next / 3)
  }

  function dispose() {
    forest?.dispose()
    batches.clear()
    count = words = 0
    if (!gpu) return
    for (const buffer of [gpu.blocks, gpu.source, gpu.visible]) buffer.destroy()
    gpu = null
  }

  return {
    register,
    registerForest: forest?.register,
    get gpuFoliage() { return !!forest?.enabled },
    compact,
    dispose,
    get: (mesh) => batches.get(mesh),
    bind: (pass, slot, batch) => pass.setVertexBuffer(slot, gpu.visible, batch.base * instanceStride),
  }
}
