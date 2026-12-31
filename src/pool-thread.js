import { TidePool } from './tide-pool.js'
import { ShallowWater, bindIntegration, modelKeys } from './shallow-water.js'
import { poolInput, poolResult, poolState, unpackInlet } from './pool-state.js'

// Only the fixed rock grid. The spring study, moving sand, particle banks,
// contacts and GPU resources remain with their original owners.
function createSolver({ module, grid, bed, coeff, train, frameSize }) {
  const { w, h, dx } = grid
  const mouth = unpackInlet(grid.mouth)
  const model = new ShallowWater(w, h, dx)
  const pool = Object.assign(Object.create(TidePool.prototype), grid, {
    model, mouth, porous: false, trails: { enabled: false },
  })
  for (const key of ['previousDepth', 'front', 'shear', 'curl']) pool[key] = new Float32Array(model.n)

  const api = new WebAssembly.Instance(module).exports
  const base = api.__heap_base.value
  const cells = modelKeys.length * model.n
  const count = mouth.length
  const doubles = cells + 11 * count + frameSize
  const end = base + doubles * 8 + coeff.byteLength + train.byteLength
  api.memory.grow(Math.max(0, Math.ceil((end - api.memory.buffer.byteLength) / 65536)))
  const heap = api.memory.buffer
  for (const [i, key] of modelKeys.entries())
    model[key] = new Float64Array(heap, base + i * model.n * 8, model.n)
  model.bed.set(bed)
  bindIntegration(model, api)
  const fixed = base + cells * 8
  const output = new Float64Array(heap, fixed + count * 8 * 8, 3 * count)
  const phase = new Float64Array(heap, output.byteOffset + output.byteLength, frameSize)
  const inlet = base + doubles * 8, waves = inlet + coeff.byteLength
  new Float32Array(heap, inlet, coeff.length).set(coeff)
  new Uint8Array(heap, waves, train.length).set(train)
  api.prepareWaveStatic(count, inlet, fixed)
  let frames, cursor
  pool.bulkWaves = (time) => {
    phase.set(frames.subarray(cursor, cursor + frameSize))
    cursor += frameSize
    if (phase[0] !== time) throw Error('Pool inlet clock mismatch')
    api.wavesCached(count, inlet, waves, phase.byteOffset, output.byteOffset, 3, fixed)
    return output
  }
  return ({ packet, state, target, id }) => {
    // Replace the entire previous job's metadata, including optional strike
    // fields, even if the previous reply was discarded during a reset.
    const { modelStats, ...metadata } = state
    Object.assign(pool, metadata)
    model.stats = modelStats
    frames = new Float64Array(packet, poolInput(pool, packet, false))
    cursor = 0
    pool.stepTo(target, 0.2)
    poolResult(pool, packet, true)
    self.postMessage({ id, packet, state: poolState(pool) }, [packet])
  }
}

self.onmessage = ({ data }) => {
  const solve = createSolver(data)
  self.onmessage = ({ data }) => solve(data)
  self.postMessage(null)
}
