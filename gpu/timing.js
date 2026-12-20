// Pass timestamps are optional. Sample sparsely during B or Auto, never map in the
// render loop synchronously, and skip a sample while its predecessor is busy.
const limit = 256
export function timestamps(device) {
  let active
  function writes(detail) {
    if (!active) return
    const i = active.labels.length * 2
    if (i >= limit) {
      active.overflow = true
      return
    }
    active.labels.push({ label: active.label, detail })
    return { querySet: active.queries, beginningOfPassWriteIndex: i, endOfPassWriteIndex: i + 1 }
  }
  function begin() {
    if (!device.features.has('timestamp-query')) return null
    const queries = device.createQuerySet({ type: 'timestamp', count: limit })
    const result = device.createBuffer({
      size: limit * 8,
      usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC,
    })
    const staging = device.createBuffer({
      size: limit * 8,
      usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
    })
    let pending = false,
      disposed = false,
      next = 0.15,
      index = 0
    function collect(record, values) {
      const { labels, overflow } = record
      const n = labels.length * 2
      if (!n || overflow) return
      const commands = device.createCommandEncoder()
      commands.resolveQuerySet(queries, 0, n, result, 0)
      commands.copyBufferToBuffer(result, 0, staging, 0, n * 8)
      device.queue.submit([commands.finish()])
      pending = true
      staging
        .mapAsync(GPUMapMode.READ, 0, n * 8)
        .then(() => {
          if (disposed) return
          const times = new BigUint64Array(staging.getMappedRange(0, n * 8))
          const totals = {}
          let total = 0
          for (const [i, { label, detail }] of labels.entries()) {
            const ns = times[i * 2 + 1] - times[i * 2]
            if (ns < 0n) return
            const ms = Number(ns) / 1e6
            total += ms
            totals[label] = (totals[label] || 0) + ms
            // Reuse the same timestamp pair for a breakdown within a pass.
            if (detail) totals[detail] = (totals[detail] || 0) + ms
          }
          Object.assign(values, totals)
          record.totalMs = total
        })
        .catch(() => {})
        .finally(() => {
          if (!disposed) staging.unmap()
          pending = false
        })
    }
    return {
      sample(at) {
        if (disposed || pending || active || at < next) return null
        next = at + 0.21 + ((++index * 0.073) % 0.14)
        const values = {},
          record = { queries, labels: [] }
        return {
          values,
          get totalMs() {
            return record.totalMs
          },
          mark(label) {
            if (disposed) return
            if (label) {
              record.label = label
              active = record
            } else {
              active = null
              collect(record, values)
            }
          },
        }
      },
      dispose() {
        disposed = true
        if (active?.queries === queries) active = null
        queries.destroy()
        result.destroy()
        staging.destroy()
      },
    }
  }
  return { begin, writes }
}
