import { transferWorker } from './shore-worker.js'

const blockBytes = 32 * 1024, maxSpans = 16 * 1024
// One reusable byte block plus two u32 words per local destination.
export const surveyScratchBytes = blockBytes + 8 * maxSpans

// Self-contained blob entry. The worker owns a private, one-page copy of
// the solver. Consecutive jobs retain history there. Resynchronise after
// a seek, a missed reply, a local update or a visit to the outer shoreline.
export function surveyThread() {
  self.onmessage = ({ data: init }) => {
    const { module, w, size, count, sites, coefficients, train, phaseSize, spans, boundary, offset: inputOffset } = init
    const api = new WebAssembly.Instance(module).exports
    let end = api.__heap_base.value
    function reserve(bytes) {
      const p = end
      end += Math.ceil(bytes / 8) * 8
      return p
    }
    const site = reserve(sites.byteLength)
    const coeff = reserve(coefficients.byteLength)
    const fixed = reserve(count * 8 * 8)
    const sequence = reserve(train.byteLength)
    const clock = reserve(8 * phaseSize)
    const state = reserve(56 * count)
    const active = reserve(size)
    const changed = reserve(48 * 4)
    // Eight history channels, next foam, data + front, current, signal,
    // six pairs of wetness floats and six RG8 layers.
    const ptr = Array.from({ length: 13 }, () => reserve(4 * size))
    ptr.push(reserve(48 * size), reserve(12 * size))
    const foam = reserve(4 * size)
    api.memory.grow(Math.max(0, Math.ceil((end - api.memory.buffer.byteLength) / 65536)))
    const buffer = api.memory.buffer
    // The ongoing job only needs the resident weights. Holding init or
    // sites in its closure would retain the whole staging packet.
    const weights = new Float64Array(buffer, site, sites.length)
    weights.set(sites)
    new Float32Array(buffer, coeff, coefficients.length).set(coefficients)
    // The fixed survey never moves. Keep the same time-invariant wave
    // terms as the basin inlets, but retain the seven-value cell stride.
    api.prepareWaveStatic(count, coeff, fixed)
    new Uint8Array(buffer, sequence, train.length).set(train)
    new Uint8Array(buffer, active, size).set(init.active)
    const frame = new Float64Array(buffer, clock, phaseSize)
    const cells = new Float64Array(buffer, state, 7 * count)
    const boxes = new Int32Array(buffer, changed, 48)
    const dose = new Float32Array(buffer, ptr[13], size * 12)
    // Unsurveyed cells in the solver foam field stay zero (offshore
    // deposits live in a separate map). Stage the incoming runs in the
    // output scratch: swash() writes every surveyed cell before return.
    const old = new Uint8Array(buffer, foam, 4 * size)
    const packed = new Uint8Array(buffer, ptr[8], 4 * count)
    const incoming = spans.filter(([id]) => id === 8)
    const start = incoming[0]?.[3] ?? 0
    const foamRuns = incoming.map(([, offset, n, at]) => ({
      offset, part: packed.subarray(at - start, at - start + n),
    }))
    const runs = spans.map(([id, offset, n, at]) => ({
      id, at, view: new Uint8Array(buffer, ptr[id] + offset, n),
    }))
    self.onmessage = ({ data: { packet, phase, args, edits } }) => {
      const bytes = new Uint8Array(packet.buffer)
      frame.set(phase)
      packed.set(new Uint8Array(packet.buffer, start, packed.length))
      for (const { offset, part } of foamRuns) old.set(part, offset)
      if (edits) {
        for (let j = 0; j < edits.length; j += 3) {
          dose[edits[j]] = edits[j + 1]
          dose[edits[j] + 1] = edits[j + 2]
        }
      } else {
        for (const { id, at, view } of runs)
          if (id !== 8) view.set(new Uint8Array(packet.buffer, at, view.length))
      }
      api.wavesCached(count, coeff, sequence, clock, state, 7, fixed)
      const input = new Float64Array(packet.buffer, inputOffset, boundary.length * 5)
      let j = 0
      for (const i of boundary) {
        const k = 7 * i
        cells[k] += (input[j++] - cells[k]) * weights[9 * i + 7]
        for (let a = 3; a < 7; a++) cells[k + a] = input[j++]
      }
      boxes.fill(0)
      api.swash(count, w, size, size, site, state, ...ptr.slice(0, 8),
        foam, ptr[8], ptr[9], ptr[11], ptr[12], active, ptr[13], ptr[14], changed, ...args)
      for (const { at, view } of runs) bytes.set(view, at)
      packet.set(boxes, packet.length - boxes.length)
      self.postMessage(packet, [packet.buffer])
    }
    self.postMessage(null)
  }
}

// Build contiguous copy ranges once. Never overwrite gaps between solver
// cells (offshore foam), or the second survey page. The only shared object
// crossing the thread boundary each tick is a recycled transfer buffer.
export function surveyWorker(s, module, site, coeff, stride, train, phaseSize, connections, scratch) {
  const size = s.pageSize
  const count = s.sectors.firstOuter
  const { contact } = s
  const fields = [
    s.film, s.wet, s.velocityX, s.velocityZ, s.previousHeight, s.runup, s.drain, s.surge,
    s.nextFoam, s.data, s.front, s.current, contact.signal, contact.dose, contact.bytes,
  ]
  const spans = [], runs = [], boundary = []
  let at = 0
  function span(id, offset, length, target = offset) {
    const f = fields[id]
    const view = new Uint8Array(f.buffer, f.byteOffset + offset, length)
    spans.push([id, target, length, at])
    runs.push({ id, at, view, offset })
    at += length
  }
  // Coalesce tiny holes in read/write fields. Foam changes independently
  // outside the survey, so copy only exact runs for both foam outputs.
  for (let id = 0; id < 13; id++) {
    const gap = id === 8 || id === 9 ? 0 : 96
    for (let start = 0; start < count;) {
      const i = s.cells[start].i
      let end = start + 1
      while (end < count && s.cells[end].i - s.cells[end - 1].i <= 1 + gap) end++
      span(id, i * 4, (s.cells[end - 1].i + 1 - i) * 4)
      start = end
    }
  }
  // Only surveyed rock cells can be changed by swash(). A splash on
  // any other cell stays on the main thread. Keep small gaps inside a
  // run (the snapshot and splash log preserve their unchanged values).
  const rocks = []
  for (let i = 0; i < size;) {
    if (!contact.active[i] || !s.advected[i]) {
      i++
      continue
    }
    let end = i + 1
    for (let j = end; j < size && j < end + 32; j++)
      if (contact.active[j] && s.advected[j]) end = j + 1
    rocks.push([i, end - i])
    i = end
  }
  // Walk the six layers linearly on both sides of the transfer.
  for (let id = 13; id <= 14; id++) {
    const stride = id === 13 ? 8 : 2
    for (let band = 0; band < 6; band++) for (const [i, n] of rocks) {
      const src = band * size * s.pages + i
      const dst = band * size + i
      span(id, src * stride, n * stride, dst * stride)
    }
  }
  for (const { indices } of connections) for (const id of indices) boundary.push(id)
  // An opening frame may already have linked the moving shoreline.
  // The persistent worker only receives the three fixed basin boundaries.
  // Recreate those weights in its private copy, not the temporary links
  // in the live array. The job after leaving the window must be uncoupled
  // there; the local solver must retain its current roaming weights.
  const sites = site.slice(0, 9 * count)
  for (let j = 7; j < sites.length; j += 9) sites[j] = 0
  for (const id of boundary) sites[9 * id + 7] = site[9 * id + 7]
  const offset = Math.ceil(at / 8) * 8
  // Send only private slices. The local solver still needs the live arrays
  // if the worker stalls or a visit to the outer coast interrupts it.
  const init = {
    module, size, count, w: s.w, phaseSize, offset, spans, boundary: new Uint32Array(boundary),
    active: contact.active.slice(0, size), sites,
    coefficients: coeff.slice(0, stride * count), train: train.slice(),
  }
  const transport = transferWorker(surveyThread, init, [
    init.boundary.buffer, init.active.buffer, sites.buffer, init.coefficients.buffer, init.train.buffer,
  ])
  if (!transport) return
  // Transfer detaches all packet views. Stage one block at a time and
  // scatter its consecutive spans in one Wasm call. Keep the typed-view
  // path for unusual surveys and arrays outside this instance's memory.
  const capacity = runs.reduce((max, run) => Math.max(max, run.view.length), blockBytes)
  const native = scratch && capacity <= blockBytes && runs.length <= maxSpans &&
    s.foam.buffer === scratch.api.memory.buffer && s.foam.buffer.byteLength < 0x80000000 &&
    runs.every(run => run.view.buffer === s.foam.buffer)
  const stage = native ? new Uint8Array(s.foam.buffer, scratch.surveyOffset, capacity) : new Uint8Array(capacity)
  const plan = native ? new Uint32Array(stage.buffer, stage.byteOffset + capacity, 2 * runs.length) : null
  let cursor = 0
  const blocks = []
  for (const run of runs) {
    let block = blocks.at(-1)
    const end = run.at + run.view.length
    if (!block || end - block.start > stage.length) {
      block = { start: run.at, runs: [], address: native ? plan.byteOffset + cursor * 4 : 0 }
      blocks.push(block)
    }
    block.end = end
    if (native) {
      // Only the next-foam base can change between replies. Addresses
      // and sizes come from the local views, never from the worker.
      plan[cursor++] = run.id === 8 ? 0x80000000 + run.offset : run.view.byteOffset
      plan[cursor++] = run.view.length
    } else run.part = stage.subarray(run.at - block.start, end - block.start)
    block.runs.push(run)
  }
  // Both foam buffers swap at commit. Reuse the return slots for the
  // current input instead of also sending a complete page every tick.
  const original = s.foam
  const foamRuns = runs.filter(run => run.id === 8).map(({ at, offset, view }) => ({
    at, a: new Uint8Array(original.buffer, original.byteOffset + offset, view.length), b: view,
  }))
  const inputBytes = boundary.length * 40
  // The reply reuses the tail of the boundary input for dirty bounds.
  // A committed tick is already resident on the worker. Only foam, the
  // basin boundary and rock splashes can change between survey solves.
  const impacts = new Set()
  const words = offset / 4 + Math.max(48, inputBytes / 4)
  return {
    count, stop: transport.stop, pipeline: true,
    invalidate() {
      contact.changedDoses = null
      impacts.clear()
    },
    start(phase, args) {
      const packet = transport.acquire(words)
      if (!packet) return
      const bytes = new Uint8Array(packet.buffer)
      let edits = null
      if (contact.changedDoses && impacts.size < 1024) {
        edits = []
        for (const k of impacts) {
          const i = (k / 2) % (size * s.pages)
          if (i >= size) continue
          const band = Math.floor(k / (2 * size * s.pages))
          edits.push(2 * (band * size + i), contact.dose[k], contact.dose[k + 1])
        }
      } else {
        for (const run of runs) if (run.id !== 8) bytes.set(run.view, run.at)
      }
      this.invalidate()
      const first = s.foam === original
      for (const { at, a, b } of foamRuns) bytes.set(first ? a : b, at)
      const input = new Float64Array(packet.buffer, offset, boundary.length * 5)
      let j = 0
      for (const c of connections) j = c.gather(input, j)
      return transport.send(phase, args, edits)
    },
    apply(packet) {
      contact.changedDoses = impacts
      const next = new Uint8Array(s.nextFoam.buffer, s.nextFoam.byteOffset, 4 * size)
      for (const block of blocks) {
        const bytes = new Uint8Array(packet.buffer, block.start, block.end - block.start)
        // A contiguous span can go straight to its final destination.
        if (block.runs.length === 1) {
          const { id, view, offset } = block.runs[0]
          if (id === 8) next.set(bytes, offset)
          else view.set(bytes)
          continue
        }
        stage.set(bytes)
        if (native) {
          scratch.api.unpackSurvey(stage.byteOffset, block.address, block.runs.length, next.byteOffset)
          continue
        }
        for (const { id, part, view, offset } of block.runs) {
          if (id === 8) next.set(part, offset)
          else view.set(part)
        }
      }
      const base = packet.length - 48
      for (let b = 0; b < 6; b++)
        contact.changed.set(packet.subarray(base + 8 * b, base + 8 * b + 8), b * s.pages * 8)
    },
  }
}
