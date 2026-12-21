// Keep exactly one GPU output buffer per mesh. The sorted runs selected by
// residentTiles can shift as a camera moves or we switch to a shadow view.
// Slide firstIndex to keep matching runs in place, then gather just the gaps.
const chunk = 1024
export function tilePlan(mesh) {
  const { array } = mesh.geometry.index
  const starts = mesh._multiDrawStarts,
    counts = mesh._multiDrawCounts
  const previous = new Uint32Array(starts.length * 3) // source, end, destination
  const anchors = new Int32Array(starts.length)
  const table = new Uint32Array((starts.length + Math.ceil(array.length / chunk)) * 3)
  let used = 0

  function update(capacity = array.length, fresh = false) {
    // Reallocation invalidates every previous destination, even if the
    // selected runs and their best offsets happen to be identical.
    if (fresh) used = 0
    const runs = mesh._multiDrawCount
    const space = capacity - mesh.geometry.drawRange.count
    // Center a cold fill, leaving room for growth in either direction.
    let first = Math.floor(space / 6) * 3
    let prev = 0,
      output = 0,
      best = 0,
      streak = 0
    for (let i = 0; i < runs; i++) {
      const start = starts[i] / array.BYTES_PER_ELEMENT
      const count = counts[i]
      while (prev < used && previous[prev + 1] <= start) prev += 3
      let anchor = -1
      if (prev < used && previous[prev] <= start && start + count <= previous[prev + 1]) {
        const base = previous[prev + 2] + (start - previous[prev]) - output
        if (base >= 0 && base <= space) anchor = base
      }
      anchors[i] = anchor
      // Choose the longest consecutive group with the same required offset.
      streak = i && anchors[i - 1] === anchor ? streak + count : count
      if (anchor >= 0 && streak > best) {
        best = streak
        first = anchor
      }
      output += count
    }

    let dst = first,
      n = 0
    used = 0
    for (let i = 0; i < runs; i++) {
      const start = starts[i] / array.BYTES_PER_ELEMENT
      const count = counts[i]
      previous[used++] = start
      previous[used++] = start + count
      previous[used++] = dst
      // Only a proven match can skip work. Forget any older suffix on shrink.
      if (anchors[i] !== first) {
        for (let j = 0; j < count; j += chunk) {
          table[n++] = start + j
          table[n++] = dst + j
          table[n++] = Math.min(chunk, count - j)
        }
      }
      dst += count
    }
    return { first, groups: n / 3 }
  }
  return { table, update }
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
    const { table, update } = tilePlan(mesh)
    const storage = (size, use) => device.createBuffer({ size, usage: GPUBufferUsage.STORAGE | use })
    const spans = storage(table.byteLength, GPUBufferUsage.COPY_DST)
    spans.label = 'Tile spans'
    const indices = storage(index.count * 4, GPUBufferUsage.COPY_DST | GPUBufferUsage.INDEX)
    // A single span (including the warm-up draw) uses the source
    // directly. Only allocate a gathering buffer when a pass needs it.
    const record = { table, spans, indices, capacity: 0, first: 0 }
    record.update = () => {
      const count = mesh.geometry.drawRange.count
      const grow = count > record.capacity
      if (grow) {
        const capacity = Math.min(index.count, Math.max(4096, 2 ** Math.ceil(Math.log2(count))))
        const visible = storage(capacity * 4, GPUBufferUsage.INDEX)
        const group = device.createBindGroup({
          layout: pipeline.getBindGroupLayout(0),
          entries: [spans, indices, visible].map((buffer, binding) => ({ binding, resource: { buffer } })),
        })
        record.visible?.destroy()
        Object.assign(record, { capacity, visible, group })
      }
      return update(record.capacity, grow)
    }
    const data = index.array instanceof Uint32Array ? index.array : new Uint32Array(index.array)
    device.queue.writeBuffer(indices, 0, data)
    cache.set(mesh, record)
    mesh.geometry.addEventListener('dispose', function dispose() {
      this.removeEventListener('dispose', dispose)
      spans.destroy()
      indices.destroy()
      record.visible?.destroy()
      cache.delete(mesh)
    })
    return record
  }
  function compact(draws, begin) {
    let pass
    for (const mesh of draws) {
      if (!mesh.isBatchedMesh) continue
      const record = cache.get(mesh) ?? allocate(mesh)
      if (mesh._multiDrawCount < 2) continue
      const { first, groups } = record.update()
      record.first = first
      if (!groups) continue
      device.queue.writeBuffer(record.spans, 0, record.table, 0, 3 * groups)
      if (!pass) {
        pass = begin()
        pass.setPipeline(pipeline)
      }
      pass.setBindGroup(0, record.group)
      pass.dispatchWorkgroups(groups)
    }
  }
  function draw(pass, mesh, count) {
    const record = cache.get(mesh)
    if (mesh._multiDrawCount > 1) {
      pass.setIndexBuffer(record.visible, 'uint32')
      pass.drawIndexed(count, 1, record.first)
    } else if (mesh._multiDrawCount === 1) {
      pass.setIndexBuffer(record.indices, 'uint32')
      const start = mesh._multiDrawStarts[0] / mesh.geometry.index.array.BYTES_PER_ELEMENT
      pass.drawIndexed(mesh._multiDrawCounts[0], 1, start)
    }
  }
  return { compact, draw }
}
