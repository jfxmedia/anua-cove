// Only active during the measured walk. Time non-overlapping render passes
// on a sparse sequence of frames. Read a batch only after its last query
// completes, never wait for the GPU or read pixels to force completion.
export function gpuTiming(gl) {
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2')
  if (!ext || !gl.getQuery(ext.TIME_ELAPSED_EXT, ext.QUERY_COUNTER_BITS_EXT)) return null
  const queries = []
  let pending = null,
    next = 0.15,
    index = 0
  gl.getParameter(ext.GPU_DISJOINT_EXT)

  function collect() {
    if (!pending) return
    const { labels, values } = pending
    for (let i = labels.length - 1; i >= 0; --i) {
      if (!gl.getQueryParameter(queries[i], gl.QUERY_RESULT_AVAILABLE)) return
    }
    // A disjoint clock invalidates the whole group. Keep its timings absent.
    const ms = labels.map((_, i) => gl.getQueryParameter(queries[i], gl.QUERY_RESULT) / 1e6)
    if (!gl.getParameter(ext.GPU_DISJOINT_EXT) && ms.every(Number.isFinite)) {
      for (let i = 0; i < labels.length; i++) values[labels[i]] = ms[i]
    }
    pending = null
  }

  return {
    sample(at) {
      if (at < next) return null
      // Vary spacing to avoid locking to the simulation and mirror cadences.
      next = at + 0.21 + ((++index * 0.073) % 0.14)
      collect()
      if (pending || gl.isContextLost()) return null
      let failed = false
      const labels = [],
        values = {}
      function mark(label) {
        if (failed) return
        if (labels.length) gl.endQuery(ext.TIME_ELAPSED_EXT)
        if (!label) {
          if (labels.length) pending = { labels, values }
          return
        }
        const query = (queries[labels.length] ??= gl.createQuery())
        if (!query) {
          failed = true
          return
        }
        labels.push(label)
        gl.beginQuery(ext.TIME_ELAPSED_EXT, query)
      }
      return { mark, values }
    },
    dispose() {
      if (!gl.isContextLost()) collect()
      for (const query of queries) if (query) gl.deleteQuery(query)
      pending = null
      queries.length = 0
    },
  }
}
