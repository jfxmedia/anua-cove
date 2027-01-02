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
  // Pack changed tables in submission order. Bind just one table per
  // dispatch, with the offset aligned to the adapter's storage limit.
  const layout = device.createBindGroupLayout({
    entries: ['read-only-storage', 'read-only-storage', 'storage'].map((type, binding) => ({
      binding, visibility: GPUShaderStage.COMPUTE, buffer: { type, hasDynamicOffset: binding === 0 },
    })),
  })
  const pipeline = device.createComputePipeline({
    layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }),
    compute: {
      module: device.createShaderModule({
        code: `
    struct Span { src:u32, dst:u32 }
    @group(0) @binding(0) var<storage,read> spans:array<Span>;
    @group(0) @binding(1) var<storage,read> indices:array<u32>;
    @group(0) @binding(2) var<storage,read_write> visible:array<u32>;
    @compute @workgroup_size(128)
    fn main(@builtin(workgroup_id) id:vec3u, @builtin(local_invocation_index) lane:u32){
      let span=spans[id.x];
      let length=1u+((span.src>>27u)|((span.dst>>27u)<<5u));
      let src=span.src&0x7ffffffu;
      let dst=span.dst&0x7ffffffu;
      for(var k=lane;k<length;k+=128u){
        visible[dst+k]=indices[src+k];
      }
    }`,
      }),
    },
  })
  const alignment = device.limits.minStorageBufferOffsetAlignment / 4
  const offset = new Uint32Array(1)
  const tableData = new Uint32Array(32768)
  const shared = device.createBuffer({
    label: 'Tile spans', size: tableData.byteLength,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  })
  let used = 0
  // Like the dynamic uniforms, do not recycle offsets between views
  // recorded in the same command buffer. Only submit() resets the cursor.
  function upload() {
    if (used) device.queue.writeBuffer(shared, 0, tableData, 0, used)
    used = 0
  }
  function allocate(mesh) {
    const index = mesh.geometry.index
    const { table, update } = tilePlan(mesh)
    const words = table.length / 3 * 2
    if (index.count > 2 ** 27) throw Error('Tile mesh exceeds packed index range')
    const storage = (size, use) => device.createBuffer({ size, usage: GPUBufferUsage.STORAGE | use })
    const indices = storage(index.count * 4, GPUBufferUsage.COPY_DST | GPUBufferUsage.INDEX)
    // A single span (including the warm-up draw) uses the source
    // directly. Only allocate a gathering buffer when a pass needs it.
    const record = { indices, capacity: 0, first: 0 }
    const bind = (buffer) => device.createBindGroup({
      layout,
      entries: [
        { binding: 0, resource: { buffer, size: words * 4 } },
        { binding: 1, resource: { buffer: indices } },
        { binding: 2, resource: { buffer: record.visible } },
      ],
    })
    record.update = () => {
      const count = mesh.geometry.drawRange.count
      const grow = count > record.capacity
      if (grow) {
        record.capacity = Math.min(index.count, Math.max(4096, 2 ** Math.ceil(Math.log2(count))))
        record.visible?.destroy()
        record.visible = storage(record.capacity * 4, GPUBufferUsage.INDEX)
        record.group = record.fallback = null
      }
      return update(record.capacity, grow)
    }
    record.stage = (groups) => {
      const start = Math.ceil(used / alignment) * alignment
      // Check the entire binding even though this draw uses only its prefix.
      const fits = start + words <= tableData.length
      const out = fits ? tableData : table
      let next = fits ? start : 0
      // Store the ten bits of length - 1 in the high bits of the two
      // offsets. An overflow table can be packed in place from the front.
      for (let i = 0; i < 3 * groups; i += 3) {
        const length = table[i + 2] - 1
        out[next++] = table[i] | (length << 27)
        out[next++] = table[i + 1] | ((length >>> 5) << 27)
      }
      if (fits) {
        offset[0] = start * 4
        used = next
        return (record.group ??= bind(shared))
      }
      offset[0] = 0
      record.spans ??= storage(words * 4, GPUBufferUsage.COPY_DST)
      device.queue.writeBuffer(record.spans, 0, table, 0, next)
      return (record.fallback ??= bind(record.spans))
    }
    const data = index.array instanceof Uint32Array ? index.array : new Uint32Array(index.array)
    device.queue.writeBuffer(indices, 0, data)
    cache.set(mesh, record)
    mesh.geometry.addEventListener('dispose', function dispose() {
      this.removeEventListener('dispose', dispose)
      record.spans?.destroy()
      indices.destroy()
      record.visible?.destroy()
      cache.delete(mesh)
    })
    return record
  }
  function compact(draws, begin, skip) {
    let pass
    for (const mesh of draws) {
      if (mesh === skip || !mesh.isBatchedMesh) continue
      const record = cache.get(mesh) ?? allocate(mesh)
      const runs = mesh._multiDrawCount
      if (runs < 2) continue
      // Large blade beds alternate between a few long sun ranges and a
      // more fragmented eye selection. Drawing the sun ranges in place
      // preserves the previous camera output for the next gather.
      const flags = mesh.material?.defines
      record.direct = flags?.SUN_PASS && flags.FLEX && (flags.GRASS || flags.BLADE || flags.STALK) &&
        runs <= 12 && mesh.geometry.drawRange.count >= 12288 * (runs - 1)
      if (record.direct) continue
      const { first, groups } = record.update()
      record.first = first
      if (!groups) continue
      const group = record.stage(groups)
      if (!pass) {
        pass = begin()
        pass.setPipeline(pipeline)
      }
      pass.setBindGroup(0, group, offset, 0, 1)
      pass.dispatchWorkgroups(groups)
    }
  }
  function draw(pass, mesh, count) {
    const record = cache.get(mesh)
    const runs = mesh._multiDrawCount
    if (runs > 1 && !record.direct) {
      pass.setIndexBuffer(record.visible, 'uint32')
      pass.drawIndexed(count, 1, record.first)
      return 1
    }
    const bytes = mesh.geometry.index.array.BYTES_PER_ELEMENT
    if (runs) pass.setIndexBuffer(record.indices, 'uint32')
    for (let i = 0; i < runs; i++)
      pass.drawIndexed(mesh._multiDrawCounts[i], 1, mesh._multiDrawStarts[i] / bytes)
    return runs
  }
  return { compact, draw, upload }
}
