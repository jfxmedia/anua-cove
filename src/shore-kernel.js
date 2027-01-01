import { surveyScratchBytes, surveyWorker } from './survey-worker.js'
import { poolWorker } from './pool-worker.js'
import { bindIntegration, modelKeys } from './shallow-water.js'
import { coastWorker } from './shore-worker.js'
import { bankCapacity, parcelStride } from './foam-bank.js'
import { binary } from './shore-binary.js'
import { waveTrain, waveClock, waveStride, waveFrameLength } from './surf.js'
import { clamp, smooth } from './coast.js'

// Fixed basin links stay valid for the life of this kernel; the roaming
// grid has a separate moving mapping. Cache the spring's interpolation
// stencil as well as its indices, rather than deriving it on each dispatch.
export function fixedBoundary(pool, stream, cells, state) {
  const table = [], indices = [], stencil = []
  const { waterline, shear, model: { u, v, c } } = pool
  for (let id = 0; id < cells.length; id++) {
    const cell = cells[id]
    if (cell.basin !== pool || !cell.blend) continue
    indices.push(id)
    table.push(id * 7, cell.poolIndex, cell.blend)
    if (stream) {
      // Exactly Spring.sample's clamped, cell-centred coordinates.
      const a = clamp((cell.x - pool.bounds.left) / pool.dx - 0.5, 0, pool.w - 1.0001)
      const b = clamp((cell.z - pool.bounds.south) / pool.dx - 0.5, 0, pool.h - 1.0001)
      stencil.push((a | 0) + pool.w * (b | 0), a - (a | 0), b - (b | 0))
    }
  }
  const sites = new Float64Array(table), samples = new Float64Array(stencil), w = pool.w
  function gather(input, offset) {
    // Transport swaps the spring's foam buffers, so resolve this reference
    // at the start of every gather. All other field views are permanent.
    const foam = stream ? pool.foam : c
    for (let j = 0; j < sites.length; j += 3) {
      const k = sites[j], at = sites[j + 1]
      let h = waterline[at]
      if (stream) {
        const i = samples[j], x = samples[j + 1], z = samples[j + 2], row = i + w
        h = (1 - z) * (waterline[i] + (waterline[i + 1] - waterline[i]) * x) +
          z * (waterline[row] + (waterline[row + 1] - waterline[row]) * x)
      }
      if (input) {
        input[offset++] = h
        input[offset++] = shear[at]
        input[offset++] = u[at]
        input[offset++] = v[at]
        input[offset++] = foam[at]
      } else {
        state[k] += (h - state[k]) * sites[j + 2]
        state[k + 3] = shear[at]
        state[k + 4] = u[at]
        state[k + 5] = v[at]
        state[k + 6] = foam[at]
      }
    }
    return offset
  }
  return { gather, indices: new Uint32Array(indices) }
}

// One fixed memory per loaded coast. Texture images, spray and the solver all
// use the same typed views. No copying the full survey across the JS/Wasm
// boundary each frame. Compile once and fall back to JS on restricted pages.
let module
export function shoreKernel(s) {
  if (!s.cells.length || !s.flow.map || !s.cells[0].wave) return null
  const cells = s.cells,
    contact = s.contact
  const shoreKeys = [
    'film',
    'wet',
    'velocityX',
    'velocityZ',
    'previousHeight',
    'runup',
    'drain',
    'surge',
    'foam',
    'nextFoam',
    'data',
    'currentFrames',
  ]
  const surveyKeys = ['signal', 'active', 'dose', 'bytes', 'changed']
  const basins = [s.pool, s.sand, s.spring]
  if (s.roaming) basins.push(s.roaming)
  const models = basins.map((b) => b.model)
  const tables = []
  function reserve(target, key, Type, length) {
    tables.push({ target, key, Type, length })
  }
  function plan(target, keys) {
    for (const key of keys) reserve(target, key, target[key].constructor, target[key].length)
  }
  plan(s, shoreKeys)
  plan(contact, surveyKeys)
  for (const m of models) plan(m, modelKeys)
  const surfaces = basins.filter((b) => b !== s.spring)
  plan(s.spring, ['bytes', 'waterline', 'start', 'foam', 'nextFoam'])
  for (const b of surfaces) {
    plan(b, ['bytes', 'waterline', 'shear', 'front', 'solid'])
    plan(b.bank, ['head'])
    if (b.porous) {
      plan(b, ['crest', 'rise', 'breaking'])
      plan(b.drift, ['film', 'slip'])
      plan(b.roller, ['air', 'u', 'v'])
      plan(b.drift.fields, [0, 1, 2, 3])
      plan(b.drift.next, [0, 1, 2, 3])
    }
  }
  const bands = { train: waveTrain() }
  if (!bands.train) return null
  plan(bands, ['train'])
  // Scratch lives above __heap_base in a fresh, zero-filled instance. Reserve
  // it directly instead of allocating empty JS arrays and copying them in.
  reserve(bands, 'frame', Float64Array, waveFrameLength)
  const batches = [s, ...basins].map((owner) => {
    const list = owner === s ? s.cells : owner.mouth || owner.open
    const capacity = owner === s.roaming ? owner.model.n : list.length
    const batch = { owner, list }
    reserve(batch, 'coeff', Float32Array, capacity * waveStride)
    if (owner !== s) {
      reserve(batch, 'output', Float64Array, capacity * 3)
      // Inlet shape and bed terms are constant until the next survey.
      reserve(batch, 'fixed', Float64Array, capacity * 8)
    }
    return batch
  })
  let api, base, parcelOffset, pathOffset, surveyOffset
  try {
    module ??= new WebAssembly.Module(Uint8Array.from(atob(binary), (x) => x.charCodeAt(0)))
    api = new WebAssembly.Instance(module).exports
    base = api.__heap_base.value
    let end = base + cells.length * 16 * 8
    for (const entry of tables) {
      entry.offset = end
      end += (entry.length * entry.Type.BYTES_PER_ELEMENT + 7) & ~7
    }
    // All basins advance synchronously, so they can share one scratch buffer.
    parcelOffset = end
    end += bankCapacity * parcelStride * Float64Array.BYTES_PER_ELEMENT
    // The fixed beach can upload both paths as one packed strip. Keep
    // it valid through later parcel work and a moving-window update.
    pathOffset = end
    end += 8 * s.sand.model.n
    // Do not grow live Wasm memory when a worker starts: that would
    // detach the texture and solver views shared with the renderer.
    surveyOffset = end
    if (s.pages === 2) end += surveyScratchBytes
    api.memory.grow(Math.max(0, Math.ceil((end - api.memory.buffer.byteLength) / 65536)))
  } catch {
    return null
  }
  const buffer = api.memory.buffer
  const data = new Float64Array(buffer, parcelOffset, bankCapacity * parcelStride)
  const ids = new Int32Array(buffer, parcelOffset, data.length * 2)
  const site = new Float64Array(buffer, base, cells.length * 9)
  const state = new Float64Array(buffer, base + site.byteLength, cells.length * 7)
  const q = s.flow.map.image.data
  for (let id = 0; id < cells.length; id++) {
    const { i, y, fx, fz, blend, basin } = cells[id]
    const j = 4 * i,
      prox = 1 - smooth(0, 1.15, q[j + 2] / 127.5)
    const k = id * 9
    site[k] = i
    site[k + 1] = y
    site[k + 2] = fx
    site[k + 3] = fz
    site[k + 4] = prox
    site[k + 5] = prox ? (q[j] - 128) / 127 : 0
    site[k + 6] = prox ? (q[j + 1] - 128) / 127 : 0
    site[k + 7] = blend || 0
    site[k + 8] = basin === s.spring ? 1 : 0
  }
  for (const { target, key, Type, length, offset } of tables) {
    const a = new Type(buffer, offset, length)
    if (target[key]) a.set(target[key])
    target[key] = a
  }
  // Don't keep the loading plan on the live step closure.
  tables.length = 0
  s.front = s.data.subarray(4 * s.w * s.h)
  s.map.image.data = s.data
  s.current = s.currentFrames.subarray(0, 4 * s.w * s.h)
  s.currentMap.image.data = s.currentFrames
  contact.forcing.image.data = contact.signal
  contact.wet.image.data = contact.bytes
  for (const m of models) bindIntegration(m, api)

  const spring = s.spring
  const { bed, depth, c } = spring.model
  const streamFields = [spring.bytes, spring.waterline, spring.start, bed, depth, c].map((a) => a.byteOffset)
  // Transport exchanges the two foam fields after every 40 Hz step.
  spring.surface = () => api.springSurface(spring.w, spring.model.n, ...streamFields, spring.foam.byteOffset)
  for (const b of surfaces) {
    b.texture.image.data = b.bytes
    const { bank, solid } = b
    bank.pairs = {
      data, ids,
      run: (count, dt) =>
        api.foamPairs(parcelOffset, count, bank.head.byteOffset, bank.pitch, solid.byteOffset, b.w, solid.length, dt),
    }
    const { depth, c, u, v } = b.model
    if (b.porous) {
      const { drift, roller } = b
      const fixed = [depth, u, v, drift.slip, roller.air, roller.u, roller.v].map((a) => a.byteOffset)
      // The two field sets trade places after every step, including on a moving grid.
      const first = drift.fields
      const a = first.map((f) => f.byteOffset), z = drift.next.map((f) => f.byteOffset)
      drift.shape = (fields, depth, w, dx, passes, reverse) =>
        api.shapePaths(w, depth.length, dx, depth.byteOffset, ...(fields === first ? a : z), passes, reverse)
      // The roaming paths lie side by side in the atlas. Their staging
      // rows still borrow the parcel scratch space for this call only.
      const strip = b === s.sand ? new Uint8Array(buffer, pathOffset, 8 * depth.length) : undefined
      if (strip || 8 * depth.length <= data.byteLength) {
        const output = strip ? pathOffset : parcelOffset
        const rows = Array.from({ length: 2 * b.h }, (_, i) =>
          new Uint8Array(buffer, output + 4 * i * b.w, 4 * b.w))
        drift.packPaths = (target, start, pitch, stride) => {
          api.packPaths(b.w, b.h, output, depth.byteOffset, u.byteOffset, v.byteOffset,
            solid.byteOffset, ...(drift.next === first ? a : z))
          for (let i = 0; i < b.h; i++, start += pitch) {
            target.set(rows[i], start)
            target.set(rows[i + b.h], start + stride)
          }
          return strip
        }
      }
      drift.transport = () => drift.fields === first
        ? api.transport(b.w, depth.length, b.dt, b.dx, ...fixed, ...a, ...z)
        : api.transport(b.w, depth.length, b.dt, b.dx, ...fixed, ...z, ...a)
    }
    const fields = [b.bytes, b.waterline, depth, c, b.shear, b.front, u, v]
    // A null film selects the rock pool, which only fills the first strip.
    const beach = b.porous ? [b.solid, b.drift.film, b.roller.air, b.crest, b.rise, b.breaking] : []
    const pointers = [...fields, ...beach].map((a) => a.byteOffset)
    if (!b.porous) pointers.push(0, 0, 0, 0, 0, 0)
    b.packSurface = () => api.packSurface(b.w, b.h, ...pointers)
  }
  const mobile = new Map()
  const sector = id => s.advected[cells[id].i]
  for (const { owner, list, coeff, output, fixed } of batches) {
    for (let j = 0; j < list.length; j++) {
      const cell = list[j]
      const params = cell.wave || cell.coeff
      if (owner === s && cell.blend === 1) coeff[j * waveStride + 11] = -1
      else {
        const start = j * waveStride
        coeff.set(params, start)
        // Only immutable slots contain a permanent complete copy. The
        // moving inlet can change order, and fully coupled spray probes
        // above still need their original waves, not the skip marker.
        if (owner === s || owner === s.spring) cell.wave = coeff.subarray(start, start + waveStride)
        else if (owner !== s.roaming) cell.coeff = coeff.subarray(start, start + waveStride)
      }
    }
    if (owner === s.roaming) {
      // Only the inlet and the coastal cells inside this window move.
      // Reset the weights of departed cells before mapping the new ones.
      owner.linkSites = (ids) => {
        for (const linked of mobile.values()) for (const id of linked) site[9 * id + 7] = 0
        mobile.clear()
        // Each survey range owns one sector. Partition links here so a
        // wave tick visits each active link just once across both pages.
        for (const id of ids) {
          site[9 * id + 7] = cells[id].blend
          const key = sector(id)
          if (!mobile.has(key)) mobile.set(key, [])
          mobile.get(key).push(id)
        }
        for (let j = 0; j < list.length; j++) coeff.set(list[j].coeff, j * waveStride)
        api.prepareWaveStatic(list.length, coeff.byteOffset, fixed.byteOffset)
      }
    }
    const destination = output || state
    if (fixed) api.prepareWaveStatic(list.length, coeff.byteOffset, fixed.byteOffset)
    const sample = (count, start, stride, offset) => {
      const from = coeff.byteOffset + start * waveStride * Float32Array.BYTES_PER_ELEMENT
      const to = destination.byteOffset + offset
      if (fixed) api.wavesCached(count, from, bands.train.byteOffset, bands.frame.byteOffset,
        to, stride, fixed.byteOffset + start * 8 * Float64Array.BYTES_PER_ELEMENT)
      else api.waves(count, from, bands.train.byteOffset, bands.frame.byteOffset, to, stride)
    }
    // The beach derives momentum from the admitted depth. Reuse its
    // scratch output and keep the three-channel sampler for other callers.
    if (owner.porous) {
      owner.bulkHeights = (t) => {
        waveClock(t, bands.frame)
        sample(list.length, 0, 1, 0)
        return destination
      }
    }
    owner.bulkWaves = (t, start = 0, count = list.length) => {
      waveClock(t, bands.frame)
      sample(count, start, owner === s ? 7 : 3, start * (owner === s ? 56 : 24))
      return destination
    }
  }
  // The mapping between the three local grids and the coast never moves.
  const connections = [s.pool, s.sand, s.spring].map((pool) => fixedBoundary(pool, pool === s.spring, cells, state))
  s.enableBasins = (factory) => {
    const inlet = batches.find(({ owner }) => owner === s.pool)
    s.basins ??= poolWorker(s.pool, factory, module, inlet.coeff, bands.train)
  }
  s.enableWorker = (schedule) => {
    if (s.parallel || typeof Worker === 'undefined') return
    const factory = schedule === 'pipeline' ? surveyWorker : coastWorker
    const worker = factory(
      s,
      module,
      site,
      batches[0].coeff,
      waveStride,
      bands.train,
      waveFrameLength,
      connections,
      s.pages === 2 ? { api, surveyOffset } : null,
    )
    if (!worker) return
    const phase = new Float64Array(waveFrameLength)
    s.parallel = {
      count: worker.count,
      pipeline: worker.pipeline,
      invalidate: worker.invalidate,
      stop: worker.stop,
      start(t, args) {
        waveClock(t, phase)
        return worker.start(phase, args)
      },
      apply: (result) => worker.apply(result, state),
      local: worker.local,
    }
  }
  return function step(t, dt, rate, first, decay, drainFilm, surgeDecay, foamDecay, momentum, packet) {
    if (packet) s.parallel.apply(packet)
    else s.parallel?.invalidate?.()
    for (const range of s.sectors.ranges) {
      const { start, count } = range
      const home = !start && s.sectors.cove
      if (packet && home && s.parallel.pipeline) continue
      if (!packet || !home) s.bulkWaves(t, start, count)
      if (home) for (const c of connections) c.gather()
      const linked = mobile.size && count && mobile.get(sector(start))
      if (linked) {
        const pool = s.roaming
        for (const id of linked) {
          const { poolIndex: at, x, z, blend } = cells[id]
          const k = id * 7
          state[k] += (pool.sample(pool.waterline, x, z) - state[k]) * blend
          state[k + 3] = pool.shear[at]
          state[k + 4] = pool.model.u[at]
          state[k + 5] = pool.model.v[at]
          state[k + 6] = pool.model.c[at]
        }
      }
      if (packet && home) {
        for (const r of s.parallel.local) solve(r.start, r.count)
      } else solve(start, count)
    }
    function solve(start, count) {
      api.swash(
        count,
        s.w,
        s.w * s.h,
        s.pageSize,
        site.byteOffset + start * 72,
        state.byteOffset + start * 56,
        s.film.byteOffset,
        s.wet.byteOffset,
        s.velocityX.byteOffset,
        s.velocityZ.byteOffset,
        s.previousHeight.byteOffset,
        s.runup.byteOffset,
        s.drain.byteOffset,
        s.surge.byteOffset,
        s.foam.byteOffset,
        s.nextFoam.byteOffset,
        s.data.byteOffset,
        s.current.byteOffset,
        contact.signal.byteOffset,
        contact.active.byteOffset,
        contact.dose.byteOffset,
        contact.bytes.byteOffset,
        contact.changed.byteOffset,
        dt,
        rate,
        +first,
        decay,
        drainFilm,
        surgeDecay,
        foamDecay,
        momentum,
        contact.retention,
        contact.film,
        contact.runoff,
      )
    }
  }
}
