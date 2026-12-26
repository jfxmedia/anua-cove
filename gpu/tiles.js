// Keep exactly one GPU output buffer per mesh. The sorted runs selected by
// residentTiles can shift as a camera moves or we switch to a shadow view.
// Slide firstIndex to keep matching runs in place, then gather just the gaps.
const chunk = 1024

function gather(table, n, start, dst, count) {
  for (let j = 0; j < count; j += chunk) {
    table[n++] = start + j
    table[n++] = dst + j
    table[n++] = Math.min(chunk, count - j)
  }
  return n
}

export function tilePlan(mesh) {
  const { array } = mesh.geometry.index
  const starts = mesh._multiDrawStarts,
    counts = mesh._multiDrawCounts
  const previous = new Uint32Array(starts.length * 3) // source, end, destination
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
    // Stage one candidate per run at the end of the existing span table.
    // The first i runs emit at most i + ceil(array.length / chunk) spans,
    // so writing from the front never reaches an unread candidate.
    const pending = table.length - 3 * runs
    let prev = 0,
      output = 0,
      best = 0,
      streak = 0,
      last = -1
    for (let i = 0; i < runs; i++) {
      const start = starts[i] / array.BYTES_PER_ELEMENT
      const count = counts[i]
      const end = start + count
      while (prev < used && previous[prev + 1] <= start) prev += 3
      // A turn may extend, shrink or merge visible runs. Retain the
      // largest resident intersection that fits the new draw.
      const slot = pending + i * 3
      let longest = 0,
        anchor = -1
      for (let k = prev; k < used && previous[k] < end; k += 3) {
        const base = previous[k + 2] + (start - previous[k]) - output
        if (base < 0 || base > space) continue
        const left = Math.max(0, previous[k] - start)
        const right = Math.max(0, end - previous[k + 1])
        const overlap = count - left - right
        if (overlap <= longest) continue
        // Splitting a run must never cost an extra table entry.
        if (
          left && right &&
          Math.ceil(left / chunk) + Math.ceil(right / chunk) > Math.ceil(count / chunk)
        ) continue
        longest = overlap
        anchor = base
        table[slot + 1] = left
        table[slot + 2] = count - right
      }
      table[slot] = anchor + 1 // zero means no reusable intersection
      // Slide the draw to keep the longest streak sharing one offset.
      streak = anchor === last ? streak + longest : longest
      last = anchor
      if (streak > best) {
        best = streak
        first = anchor
      }
      output += count
    }

    used = 0
    let dst = first,
      n = 0
    for (let i = 0; i < runs; i++) {
      const start = starts[i] / array.BYTES_PER_ELEMENT
      const count = counts[i]
      previous[used++] = start
      previous[used++] = start + count
      previous[used++] = dst
      // A resident interval is safe only at its original destination.
      const slot = pending + i * 3
      if (table[slot] === first + 1) {
        const left = table[slot + 1],
          resume = table[slot + 2]
        if (left) n = gather(table, n, start, dst, left)
        if (resume < count) n = gather(table, n, start + resume, dst + resume, count - resume)
      } else n = gather(table, n, start, dst, count)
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
