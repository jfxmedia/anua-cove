// Only incident forcing is forecast. Water depth, velocities, parcels, player
// impulses and the survey remain authoritative in their existing clock order.
// The compiled sampler and immutable inlet tables are identical to the main
// thread's. No shared memory, GPU readback or worker deadline is required.
export function inletThread() {
  self.onmessage = ({ data: { module, train, coefficients, counts, phaseSize } }) => {
    const api = new WebAssembly.Instance(module).exports
    let end = api.__heap_base.value
    function reserve(n) {
      const p = end
      end += Math.ceil(n / 8) * 8
      return p
    }
    const seq = reserve(train.byteLength), clock = reserve(8 * phaseSize)
    const sites = coefficients.map((c, i) => ({
      coeff: reserve(c.byteLength), fixed: reserve(8 * counts[i] * 8), count: counts[i], width: i ? 1 : 3,
    }))
    const words = 3 * counts[0] + counts[1]
    const result = reserve(8 * words)
    api.memory.grow(Math.max(0, Math.ceil((end - api.memory.buffer.byteLength) / 65536)))
    const buffer = api.memory.buffer
    new Uint8Array(buffer, seq, train.length).set(train)
    for (let i = 0; i < sites.length; i++) {
      const { coeff, fixed, count } = sites[i]
      new Float32Array(buffer, coeff, coefficients[i].length).set(coefficients[i])
      api.prepareWaveStatic(count, coeff, fixed)
    }
    const phase = new Float64Array(buffer, clock, phaseSize), out = new Float64Array(buffer, result, words)
    self.onmessage = ({ data: { phases, packet } }) => {
      const start = performance.now()
      for (let i = 0, row = 0; i < phases.length; i += phaseSize, row += words) {
        phase.set(phases.subarray(i, i + phaseSize))
        let at = result
        for (const { count, width, coeff, fixed } of sites) {
          api.wavesCached(count, coeff, seq, clock, at, width, fixed)
          at += count * width * 8
        }
        packet.set(out, row)
      }
      self.postMessage({ packet, computeMs: performance.now() - start }, [packet.buffer])
    }
    self.postMessage(null)
  }
}

export function startInletForecast({ module, train, coefficients, counts, phaseSize, phaseAt, dt }) {
  if (typeof Worker === 'undefined' || !(dt > 0) || !counts.every(n => n > 0)) return
  const steps = 12, words = 3 * counts[0] + counts[1]
  // Hard ceiling: three bounded, transferable blocks plus small clock data.
  if (steps * words * 8 > 1024 * 1024) return
  const stats = { poolHits: 0, sandHits: 0, misses: 0, changedPhase: 0, jobs: 0, replies: 0, workerElapsedMs: 0, wastedRows: 0, retiredRows: 0, circuitOpen: false, bytesPerBlock: steps * words * 8 }
  const live = new Float64Array(phaseSize)
  let coldBlocks = 0
  let worker, url, ready = false, stopped = false, pending, old, last, recycle
  const stop = () => {
    stopped = true
    worker?.terminate()
    pending = old = last = recycle = undefined
  }
  try {
    url = URL.createObjectURL(new Blob(['(', inletThread.toString(), ')()'], { type: 'text/javascript' }))
    worker = new Worker(url)
    worker.onerror = worker.onmessageerror = stop
    worker.onmessage = ({ data }) => {
      if (stopped) return
      if (!data) { ready = true; return }
      if (!pending || data.packet.length !== steps * words) { stop(); return }
      stats.workerElapsedMs += data.computeMs
      if (old) {
        stats.retiredRows += 2 * steps
        stats.wastedRows += 2 * steps - old.used
        coldBlocks = old.used < steps / 2 ? coldBlocks + 1 : 0
        // One slow turn or cold start shouldn't condemn the experiment;
        // persistent low useful work must not consume another core forever.
        if (coldBlocks >= 4) { stats.circuitOpen = true; stop(); return }
      }
      recycle = old?.data
      old = last
      last = { ...pending, data: data.packet, masks: [0, 0], used: 0 }
      pending = undefined
      stats.replies++
    }
    worker.postMessage({ module, train: train.slice(), coefficients: coefficients.map(c => c.slice()), counts, phaseSize })
  } catch {
    stop()
    return
  } finally {
    if (url) URL.revokeObjectURL(url)
  }
  const request = (first) => {
    const phases = new Float64Array(phaseSize * steps)
    let t = first
    for (let i = 0; i < steps; i++, t += dt) phaseAt(t, phases.subarray(i * phaseSize, (i + 1) * phaseSize))
    const packet = recycle ?? new Float64Array(words * steps)
    recycle = undefined
    pending = { phases, first, next: t, sentAt: performance.now() }
    try {
      worker.postMessage({ phases, packet }, [packet.buffer])
      stats.jobs++
    } catch { stop() }
  }
  const find = (block, t) => {
    if (!block) return -1
    const i = Math.round((t - block.first) / dt)
    // Exact equality, not a fuzzy fixed-step match: a seek or long-gap
    // reanchor can move the grid phase even by one floating point bit.
    return i >= 0 && i < steps && block.phases[i * phaseSize] === t ? i : -1
  }
  function read(group, t) {
    if (pending && performance.now() - pending.sentAt > 2000) { stats.circuitOpen = true; stop() }
    if (stopped || !ready) { stats.misses++; return }
    let block = last, i = find(last, t)
    if (i < 0) { block = old; i = find(old, t) }
    // Do not advance any gameplay state. The predicted times reproduce the
    // solver's repeated additions, not multiplication by an integer index.
    if (!pending && ((!last || i < 0) || (block === last && i >= steps / 2)))
      request(block && i >= 0 ? last.next : t + dt)
    if (i < 0) { stats.misses++; return }
    phaseAt(t, live)
    const p = i * phaseSize
    for (let k = 0; k < phaseSize; k++) if (!Object.is(live[k], block.phases[p + k])) {
      // A user can launch/clear a wave while the worker is running.
      stats.misses++
      stats.changedPhase++
      return
    }
    if (!(block.masks[group] & (1 << i))) {
      block.masks[group] |= 1 << i
      block.used++
    }
    const start = i * words
    if (group === 0) { stats.poolHits++; return block.data.subarray(start, start + 3 * counts[0]) }
    stats.sandHits++
    return block.data.subarray(start + 3 * counts[0], start + words)
  }
  return { read, stats, stop }
}
