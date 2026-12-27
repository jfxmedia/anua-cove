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
      const { labels, overflow, pacing } = record
      const n = labels.length * 2
      if (!n || overflow) return
      const commands = device.createCommandEncoder()
      commands.resolveQuerySet(queries, 0, n, result, 0)
      commands.copyBufferToBuffer(result, 0, staging, 0, n * 8)
      device.queue.submit([commands.finish()])
      const submitted = pacing && performance.now()
      pending = true
      staging
        .mapAsync(GPUMapMode.READ, 0, n * 8)
        .then(() => {
          if (disposed) return
          // Includes queued GPU work and browser delivery of the map promise.
          // This clock cannot measure display presentation or isolate GPU time.
          const deliveryMs = pacing && performance.now() - submitted
          const times = new BigUint64Array(staging.getMappedRange(0, n * 8))
          const totals = {}
          const intervals = pacing ? [] : null
          let total = 0, first = times[0], last = times[1]
          for (const [i, { label, detail }] of labels.entries()) {
            const start = times[i * 2], end = times[i * 2 + 1]
            const ns = end - start
            if (ns < 0n) return
            if (pacing) {
              intervals.push({ start, end, label })
              if (start < first) first = start
              if (end > last) last = end
            }
            const ms = Number(ns) / 1e6
            total += ms
            totals[label] = (totals[label] || 0) + ms
            // Reuse the same timestamp pair for a breakdown within a pass.
            if (detail) totals[detail] = (totals[detail] || 0) + ms
          }
          Object.assign(values, totals)
          record.totalMs = total
          if (pacing) {
            pacing.spanMs = Number(last - first) / 1e6
            pacing.deliveryMs = deliveryMs
            // Merge the actual timestamp intervals. Passes can overlap or
            // arrive out of order. An uncovered interval precedes the next
            // pass, but the timestamps alone cannot explain its cause.
            intervals.sort((a, b) => Number(a.start - b.start))
            const gaps = {}
            let through = first, uncovered = 0n
            for (const { start, end, label } of intervals) {
              if (start > through) {
                const gap = start - through
                uncovered += gap
                gaps[label] = (gaps[label] ?? 0) + Number(gap) / 1e6
              }
              if (end > through) through = end
            }
            pacing.gapMs = Number(uncovered) / 1e6
            pacing.gapsBeforeMs = gaps
          }
        })
        .catch(() => {})
        .finally(() => {
          if (!disposed) staging.unmap()
          pending = false
        })
    }
    return {
      sample(at, measurePacing = false) {
        if (disposed || pending || active || at < next) return null
        next = at + 0.21 + ((++index * 0.073) % 0.14)
        const values = {},
          pacing = measurePacing ? {} : undefined,
          record = { queries, labels: [], pacing }
        return {
          values,
          pacing,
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
