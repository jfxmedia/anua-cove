// Visibility selects exact runs of pre-clustered triangles for each camera.
// Send only those runs to the GPU. Split long spans for load balancing and
// keep original triangle order so depth ties behave like the WebGL draws.
const chunk = 1024
export function describeTiles(mesh, table) {
  const bytes = mesh.geometry.index.array.BYTES_PER_ELEMENT
  let output = 0,
    n = 0,
    dirty = false
  for (let i = 0; i < mesh._multiDrawCount; i++) {
    const start = mesh._multiDrawStarts[i] / bytes
    const count = mesh._multiDrawCounts[i]
    for (let j = 0; j < count; j += chunk) {
      const take = Math.min(chunk, count - j)
      if (table[n] !== start + j || table[n + 1] !== output || table[n + 2] !== take) dirty = true
      table[n++] = start + j
      table[n++] = output
      table[n++] = take
      output += take
    }
  }
  return { dirty, groups: n / 3, count: output }
}

export function tileBatches(device) {
  const cache = new WeakMap()
  const pipeline = device.createComputePipeline({
    layout: 'auto',
    compute: {
      module: device.createShaderModule({
        code: `
    struct Span { src:u32, dst:u32, length:u32 }
    @group(0) @binding(0) var<storage,read> spans:array<Span>;
    @group(0) @binding(1) var<storage,read> indices:array<u32>;
    @group(0) @binding(2) var<storage,read_write> visible:array<u32>;
    @compute @workgroup_size(128)
    fn main(@builtin(workgroup_id) id:vec3u, @builtin(local_invocation_index) lane:u32){
      let span=spans[id.x];
      for(var k=lane;k<span.length;k+=128u){
        visible[span.dst+k]=indices[span.src+k];
      }
    }`,
      }),
    },
  })
  function allocate(mesh) {
    const index = mesh.geometry.index
    const groups = mesh._multiDrawStarts.length + Math.ceil(index.count / chunk)
    const table = new Uint32Array(groups * 3)
    const storage = (size, use) => device.createBuffer({ size, usage: GPUBufferUsage.STORAGE | use })
    const spans = storage(table.byteLength, GPUBufferUsage.COPY_DST)
    const indices = storage(index.count * 4, GPUBufferUsage.COPY_DST | GPUBufferUsage.INDEX)
    const visible = storage(index.count * 4, GPUBufferUsage.INDEX)
    const group = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [spans, indices, visible].map((buffer, binding) => ({ binding, resource: { buffer } })),
    })
    const data = index.array instanceof Uint32Array ? index.array : new Uint32Array(index.array)
    device.queue.writeBuffer(indices, 0, data)
    const record = { table, spans, indices, visible, group }
    cache.set(mesh, record)
    mesh.geometry.addEventListener('dispose', function dispose() {
      this.removeEventListener('dispose', dispose)
      for (const b of [spans, indices, visible]) b.destroy()
      cache.delete(mesh)
    })
    return record
  }
  function compact(commands, draws, timer) {
    let pass
    for (const mesh of draws) {
      if (!mesh.isBatchedMesh) continue
      const record = cache.get(mesh) ?? allocate(mesh)
      if (mesh._multiDrawCount < 2) continue
      const { dirty, groups } = describeTiles(mesh, record.table)
      // Shrinking to an existing prefix needs no work. After any other
      // change clear the first unused record to invalidate an older suffix.
      if (!dirty) continue
      record.table[3 * groups + 2] = 0
      device.queue.writeBuffer(record.spans, 0, record.table, 0, 3 * groups)
      if (!pass) {
        pass = commands.beginComputePass({ timestampWrites: timer?.() })
        pass.setPipeline(pipeline)
      }
      pass.setBindGroup(0, record.group)
      pass.dispatchWorkgroups(groups)
    }
    pass?.end()
  }
  function draw(pass, mesh, count) {
    const record = cache.get(mesh)
    if (mesh._multiDrawCount > 1) {
      pass.setIndexBuffer(record.visible, 'uint32')
      pass.drawIndexed(count)
    } else if (mesh._multiDrawCount === 1) {
      pass.setIndexBuffer(record.indices, 'uint32')
      const start = mesh._multiDrawStarts[0] / mesh.geometry.index.array.BYTES_PER_ELEMENT
      pass.drawIndexed(mesh._multiDrawCounts[0], 1, start)
    }
  }
  return { compact, draw }
}
