// Keep the previous schedules available for matched device comparisons.
export function shoreSchedule(handheld, cores, override) {
  if (!(cores >= 4) || override === '0') return 'local'
  if (override === '1') return 'parallel'
  if (override === '2') return 'deferred'
  return 'pipeline'
}

// A swash cell reads only its own previous state and the previous foam
// field. Solve open water concurrently with the inlet basins. Keep cells
// touching a rock or a live basin on the thread that owns its current
// boundary. Both halves run the same native equations at the same time.
export function shorePartition(cells, count, active) {
  const local = [],
    remote = []
  let start = 0
  for (let j = 0; j < count; ) {
    const first = j
    while (
      j < count &&
      !cells[j].blend &&
      !active[cells[j].i] &&
      (j === first || cells[j].i === cells[j - 1].i + 1)
    )
      j++
    if (j - first >= 12) {
      if (first > start) local.push({ start, count: first - start })
      remote.push({ start: first, i: cells[first].i, count: j - first })
      start = j
    }
    if (first === j) j++
  }
  if (start < count) local.push({ start, count: count - start })
  return { local, remote }
}

// This function is also the complete source of the offline blob worker.
// Keep its dependencies explicit, including the compiled Wasm module.
export function shoreThread() {
  self.onmessage = ({ data: init }) => {
    const { module, w, size, sites, coefficients, train, signal, data, spans, count, frameSize } = init
    const { localCount } = init
    const api = new WebAssembly.Instance(module).exports
    let end = api.__heap_base.value
    function reserve(bytes) {
      const p = end
      end += Math.ceil(bytes / 8) * 8
      return p
    }
    const site = reserve(sites.byteLength),
      coeff = reserve(coefficients.byteLength)
    const sequence = reserve(train.byteLength),
      clock = reserve(8 * frameSize)
    const state = reserve(56 * count)
    const forcing = reserve(init.forcing.byteLength)
    const output = reserve(24 * localCount)
    // Eight scalar inputs, next foam, both shore layers, velocity and
    // contact signal. All channels have a four-byte stride per cell.
    const base = reserve(13 * size * 4),
      foam = reserve(size * 4),
      empty = reserve(size)
    api.memory.grow(Math.max(0, Math.ceil((end - api.memory.buffer.byteLength) / 65536)))
    const buffer = api.memory.buffer
    new Float64Array(buffer, site, sites.length).set(sites)
    new Float32Array(buffer, coeff, coefficients.length).set(coefficients)
    new Uint8Array(buffer, sequence, train.length).set(train)
    new Float32Array(buffer, forcing, init.forcing.length).set(init.forcing)
    const incident = new Uint32Array(buffer, output, 6 * localCount)
    const frame = new Float64Array(buffer, clock, frameSize)
    const fields = Array.from(
      { length: 13 },
      (_, i) => new Uint32Array(buffer, base + i * size * 4, size),
    )
    const ptr = fields.map((f) => f.byteOffset)
    new Uint8Array(buffer, ptr[9], size * 4).set(data)
    new Uint8Array(buffer, ptr[12], size * 4).set(signal)
    const old = new Uint32Array(buffer, foam, size)
    const runs = spans.map(({ i, count: n }) => fields.map((f) => f.subarray(i, i + n)))
    self.onmessage = ({ data: { packet, phase, args } }) => {
      frame.set(phase)
      old.set(packet.subarray(13 * count, 13 * count + size))
      let at = 0
      for (const run of runs) {
        const n = run[0].length
        for (let k = 0; k < 8; k++) run[k].set(packet.subarray(at + k * n, at + (k + 1) * n))
        at += n * 13
      }
      api.waves(count, coeff, sequence, clock, state, 7)
      // No contact sites in this list. Previous foam is read-only and
      // the page edge is the same advection boundary as in the main solve.
      api.swash(
        count,
        w,
        size,
        size,
        site,
        state,
        ...ptr.slice(0, 8),
        foam,
        ptr[8],
        ptr[9],
        ptr[11],
        ptr[12],
        empty,
        0,
        0,
        0,
        ...args,
        0,
        0,
        0,
      )
      at = 0
      for (const run of runs)
        for (const channel of run) {
          packet.set(channel, at)
          at += channel.length
        }
      // Incident height, rate and swell depend only on the current clock.
      // Return these doubles in the old foam scratch space. Basin coupling
      // and contact still use the current main-thread results.
      api.waves(localCount, forcing, sequence, clock, output, 3)
      packet.set(incident, at + (at % 2))
      self.postMessage(packet, [packet.buffer])
    }
    self.postMessage(null)
  }
}

// Only one packet may be in flight. A timed-out reply returns storage,
// never permission to publish an obsolete snapshot.
export function transferWorker(entry, init, transfer = []) {
  let url
  const makeURL = () =>
    URL.createObjectURL(new Blob(['(', entry.toString(), ')()'], { type: 'text/javascript' }))
  let worker,
    ready = false,
    complete,
    timer,
    packet
  function stop() {
    ready = false
    worker?.terminate()
    clearTimeout(timer)
    complete?.(null)
    complete = null
  }
  try {
    url = makeURL()
    worker = new Worker(url)
    worker.onerror = worker.onmessageerror = stop
    worker.onmessage = ({ data }) => {
      if (!data) {
        ready = true
        return
      }
      clearTimeout(timer)
      // A late packet only returns scratch storage. The fallback already
      // committed that frame and no new transfer can start until now.
      ready = true
      packet = data
      complete?.(packet)
      complete = null
    }
    worker.postMessage(init, transfer)
  } catch {
    stop()
    return
  } finally {
    if (url) URL.revokeObjectURL(url)
  }
  return {
    stop,
    acquire(words) {
      if (!ready || complete) return
      packet ??= new Uint32Array(words)
      return packet
    },
    send(phase, args, edits) {
      return new Promise((resolve) => {
        complete = resolve
        timer = setTimeout(() => {
          ready = false
          complete(null)
          complete = null
        }, 100)
        try {
          worker.postMessage({ packet, phase, args, edits }, [packet.buffer])
        } catch {
          stop()
        }
      })
    },
  }
}

export function coastWorker(s, module, sites, coefficients, stride, train, phaseSize) {
  const { local, remote } = shorePartition(s.cells, s.sectors.firstOuter, s.contact.active)
  const count = remote.reduce((n, r) => n + r.count, 0)
  if (!count) return
  const size = s.pageSize
  const localCount = s.sectors.firstOuter - count
  const offset = 13 * count + (count % 2)
  function pack(source, width, spans = remote, length = count) {
    const out = new source.constructor(length * width)
    let at = 0
    for (const r of spans) {
      out.set(source.subarray(r.start * width, (r.start + r.count) * width), at)
      at += r.count * width
    }
    return out
  }
  const forcing = pack(coefficients, stride, local, localCount)
  const init = {
    module,
    forcing,
    localCount,
    w: s.w,
    size,
    count,
    spans: remote,
    frameSize: phaseSize,
    sites: pack(sites, 9),
    coefficients: pack(coefficients, stride),
    train: train.slice(),
    signal: s.contact.signal.slice(0, 4 * size),
    data: s.data.slice(0, 4 * size),
  }
  // Every packed or sliced field above is exclusively for this worker.
  const transport = transferWorker(shoreThread, init, [
    forcing.buffer, init.sites.buffer, init.coefficients.buffer, init.train.buffer, init.signal.buffer, init.data.buffer,
  ])
  if (!transport) return
  const channels = [
    s.film,
    s.wet,
    s.velocityX,
    s.velocityZ,
    s.previousHeight,
    s.runup,
    s.drain,
    s.surge,
    s.nextFoam,
    s.data,
    s.front,
    s.current,
    s.contact.signal,
  ]
  const runs = remote.map(({ i, count: n }) =>
    channels.map((f) => new Uint32Array(f.buffer, f.byteOffset + i * 4, n)),
  )
  const foam = [s.foam, s.nextFoam].map((f) => new Uint32Array(f.buffer, f.byteOffset, size))
  const original = s.foam
  return {
    stop: transport.stop,
    local,
    count,
    start(phase, args) {
      const packet = transport.acquire(Math.max(13 * count + size, offset + 6 * localCount))
      if (!packet) return
      packet.set(foam[+(s.foam !== original)], 13 * count)
      let at = 0
      for (const run of runs) {
        for (let k = 0; k < 8; k++) packet.set(run[k], at + k * run[k].length)
        at += run[0].length * 13
      }
      return transport.send(phase, args)
    },
    apply(result, state) {
      let at = 0
      const incident = new Float64Array(result.buffer, 4 * offset, 3 * localCount)
      let src = 0
      for (const r of local) {
        for (let i = r.start * 7, end = i + r.count * 7; i < end; i += 7) {
          state[i] = incident[src++]
          state[i + 1] = incident[src++]
          state[i + 2] = incident[src++]
        }
      }
      const next = foam[+(s.nextFoam !== original)]
      for (let j = 0; j < runs.length; j++) {
        const run = runs[j],
          n = run[0].length
        for (let k = 0; k < 13; k++) {
          const part = result.subarray(at, at + n)
          if (k === 8) next.set(part, remote[j].i)
          else run[k].set(part)
          at += n
        }
      }
    },
  }
}
