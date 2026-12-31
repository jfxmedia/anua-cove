// Offline numeric pilot for tools/check-super-resolution.mjs. No screenshots,
// game saves, player inputs, user IDs or network requests are involved.
import { open } from 'node:fs/promises'
import { historyShader, historySignature, sampleGrid, replayShader, scoreShader } from './history-shader.mjs'
import { neuralShader } from './neural-history.mjs'
import { summarizeScores } from './history-scores.mjs'

const paths = [
  // Whole camera paths stay on one side of the split. Each starts cold.
  ['shore', 'train', [-8.7, -3.6, .83, -.2], 12],
  ['understory', 'train', [.38, 28.13, -1.97, .18], 10],
  ['shallows', 'train', [-1.06, -5.6, Math.PI + .24, -.25], 9.7],
  ['palms', 'validation', [-.52, 2.38, -.53, .63], 14],
  ['backwash', 'validation', [-8.1, -4.3, 1.12, -.48], 8.5],
  ['waterfall', 'validation', [10.5, 20.8, -1.862, -.143], 9.5],
]

// A close view over very clear sand can produce almost exclusively bed
// history. Look out to sea over deeper columns for moving-water coverage.
const waterPaths = [
  ['swell', 'train', [-2.3, -8.2, -.12, -.72], 11],
  ['west-current', 'train', [-6.4, -9.3, .33, -.95], 14],
  ['east-current', 'validation', [3.1, -8.7, -.27, -.81], 10],
  ['swell-turn', 'validation', [-4.2, -7.8, -.39, -.54], 13],
]

// This function runs only in an isolated local verification page. Render one
// unjittered high-resolution frame and derive both sides of each pair on GPU.
// Keep the replay history separate from the real Native AA pass.
function install({ code, factor, candidate, score }) {
  const effect = anua.view.reconstruction
  if (!effect?.tracking || effect.profile !== 'advanced') throw Error('Expected Advanced + tracking')
  const { width, height } = anua.renderer.domElement
  const w = width / factor, h = height / factor, stride = factor * 2
  if (width % stride || height % stride) throw Error('Frame size must be divisible by ' + stride)
  const begin = effect.begin, draw = effect.draw
  const buffers = []
  let resources, sample, previous = [0, 0], index = 0, frames = 0
  function setup(device) {
    const B = GPUBufferUsage, T = GPUTextureUsage
    const keep = obj => (buffers.push(obj), obj)
    const texture = (format, divisor) => [0, 1].map(() => keep(device.createTexture({
      size: [w / divisor, h / divisor], format, usage: T.STORAGE_BINDING | T.TEXTURE_BINDING,
    })).createView())
    const bytes = w * h * (score ? 12 : 16) * 4
    const pipeline = code => device.createComputePipeline({
      layout: 'auto', compute: { module: device.createShaderModule({ code }) },
    })
    const buffer = (size, usage) => keep(device.createBuffer({ size, usage }))
    return {
      // Each resolver reads its own previous rounded output. Sharing the
      // baseline history here would conceal accumulating model errors.
      paths: (score ? [code, candidate] : [code]).map(shader => ({
        pipeline: pipeline(shader), colors: texture('rgba8unorm', 1), meta: texture('r32uint', 2),
      })),
      scorer: score && pipeline(score),
      uniform: buffer(76 * 4, B.UNIFORM | B.COPY_DST),
      records: buffer(bytes, B.STORAGE | B.COPY_SRC | B.COPY_DST),
      read: buffer(bytes, B.MAP_READ | B.COPY_DST),
    }
  }
  function replay(device, encoder, data, bindings) {
    resources ??= setup(device)
    const { paths, scorer, uniform, records, read } = resources
    const f = data.slice()
    const jitter = [sample.jitter[0] * 2 / w, sample.jitter[1] * 2 / h]
    // Inverse of the jittered projection = inverse nominal * clip translation.
    for (let row = 0; row < 4; row++)
      f[12 + row] -= 2 * (f[row] * jitter[0] + f[4 + row] * jitter[1])
    f.set(jitter, 68)
    f.set(previous, 70)
    f[75] = sample.code
    previous = jitter
    if (!frames) f[66] = 0
    device.queue.writeBuffer(uniform, 0, f)
    function dispatch(pipeline, entries) {
      const pass = encoder.beginComputePass()
      pass.setPipeline(pipeline)
      pass.setBindGroup(0, device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries }))
      pass.dispatchWorkgroups(Math.ceil(w / 8), Math.ceil(h / 8))
      pass.end()
    }
    if (!score) encoder.clearBuffer(records)
    for (const { pipeline, colors, meta } of paths) {
      const entries = bindings.slice()
      entries[0] = { binding: 0, resource: { buffer: uniform } }
      for (const [binding, resource] of [
        [4, colors[1 - index]], [5, meta[1 - index]], [6, colors[index]], [7, meta[index]],
      ]) entries[binding] = { binding, resource }
      if (!score) entries[11] = { binding: 11, resource: { buffer: records } }
      dispatch(pipeline, entries)
    }
    if (score) dispatch(scorer, [
      bindings[3].resource, paths[0].colors[index], paths[1].colors[index], { buffer: records },
    ].map((resource, binding) => ({ binding, resource })))
    encoder.copyBufferToBuffer(records, 0, read, 0, read.size)
    index = 1 - index
    frames++
  }
  effect.begin = (camera, time, u) => {
    begin(camera, time, u, [0, 0])
    // Quantize displacement in the replay grid's pixels. Scaling after
    // encoding would overestimate slow-wind precision and reject fast waves.
    u.trackFrame.value.x = w / 2
    u.trackFrame.value.y = h / 2
  }
  effect.draw = (...args) => draw(...args, replay)
  let previousErrors
  function measure(data, reset) {
    // Include rejected, uncovered and newly visible pixels on both sides.
    // Report the change in screen-space error between consecutive frames
    // separately. A cut has no predecessor.
    if (reset) previousErrors = new Float32Array(w * h * 6)
    const groups = {}
    for (let i = 0; i < data.length; i += 12) {
      const flag = Math.round(data[i + 3] * 255)
      const other = Math.round(data[i + 7] * 255)
      // A different rounded history changes the next frame's color delta.
      // Only the reuse bit may then differ. Material, motion, edges and
      // the first decision after a cut must still agree.
      if (((flag ^ other) & ~16) || (frames <= 2 && flag !== other) || data[i + 11] !== 1)
        throw Error('Invalid resolve coverage at frame ' + frames + ': ' + [flag, other, data[i + 11]])
      const tag = flag & 15
      const key = ['unknown', 'rigid', 'rigid', 'rigid', 'reactive', 'foliage', 'water', 'bed', 'foam'][tag]
      if (!key) throw Error('Unknown reconstruction class')
      const row = groups[key] ??= {
        pixels: 0, reused: 0, neuralReused: 0, decisionsChanged: 0, changed: 0, pairs: 0,
        abs: [0, 0], square: [0, 0], temporal: [0, 0],
      }
      row.pixels++
      if (flag & 16) row.reused++
      if (other & 16) row.neuralReused++
      if (flag !== other) row.decisionsChanged++
      if (!reset) row.pairs++
      let changed = false
      for (let c = 0; c < 3; c++) {
        if (data[i+c] !== data[i+4+c]) changed = true
        for (let j = 0; j < 2; j++) {
          const error = data[i+4*j+c] - data[i+8+c]
          const at = i / 2 + 3*j + c
          row.abs[j] += Math.abs(error)
          row.square[j] += error * error
          if (!reset) row.temporal[j] += Math.abs(error - previousErrors[at])
          previousErrors[at] = error
        }
      }
      if (changed) {
        if (reset || !((flag | other) & 16)) throw Error('Correction leaked into rejected history')
        row.changed++
      }
    }
    return groups
  }
  window.historyPilot = {
    async step({ pose, t, hour, grid, reset }) {
      if (reset) {
        frames = 0
        effect.reset()
      }
      sample = grid
      const before = frames
      anua.frame(...pose, t, hour)
      await anua.renderer.settle()
      if (frames !== before + 1) throw Error('Expected one resolver dispatch')
      const { read } = resources
      await read.mapAsync(GPUMapMode.READ)
      try {
        const data = new Float32Array(read.getMappedRange())
        if (score) return measure(data, reset)
        const rows = []
        for (let i = 0; i < data.length; i += 16) {
          if (data[i + 9] > 0) rows.push(Array.from(data.subarray(i, i + 16)))
        }
        if (reset && rows.length) throw Error('History survived a camera cut')
        return rows
      } finally {
        read.unmap()
      }
    },
    close() {
      effect.begin = begin
      effect.draw = draw
      effect.reset()
      for (const resource of buffers) resource.destroy()
      delete window.historyPilot
    },
  }
  return { width, height, input: [w / 2, h / 2], output: [w, h], samplesPerPixel: factor ** 2 }
}

export async function collectHistory(page, file, waterOnly = false, env = process.env, model = null) {
  const url = new URL(page.url())
  if (url.hostname !== '127.0.0.1' || !url.searchParams.has('verify'))
    throw Error('Offline verification page required')
  const factor = Number(env.HISTORY_GRID || 2)
  const frames = Number(env.HISTORY_FRAMES || 5)
  if (!Number.isInteger(frames) || frames < 2 || frames > 100) throw Error('Use 2 to 100 frames')
  const runs = waterOnly ? waterPaths : paths
  const selected = env.HISTORY_PATHS?.split(',').map(name => name.trim())
  if (selected?.some(name => !runs.some(([id]) => id === name)))
    throw Error('Choose HISTORY_PATHS from ' + runs.map(([id]) => id).join(','))
  if (env.HISTORY_MODEL && !model) throw Error('Use check-super-resolution.mjs for neural evaluation')
  const shaders = model ? {
    code: replayShader(factor), candidate: replayShader(factor, neuralShader(model)), score: scoreShader(factor),
  } : { code: historyShader(factor) }
  if (model && selected && !runs.some(([name, split]) => selected.includes(name) && split === 'validation'))
    throw Error('Choose held-out paths for neural evaluation')
  const signature = historySignature()
  const output = await open(file, 'wx', 0o600)
  try {
    await page.evaluate(() => {
      anua.stop()
      for (const [id, enabled] of Object.entries({
        waterSurface: true, waterParticleEffects: true, waterParticles: false, waterMesh: false,
      })) {
        const input = document.getElementById(id)
        if (input.checked !== enabled) input.click()
      }
      const mode = document.getElementById('superResolution')
      mode.value = 'aa'
      mode.dispatchEvent(new Event('change', { bubbles: true }))
    })
    const sizes = await page.evaluate(install, { ...shaders, factor })
    console.log(model ? 'Offline neural replay' : 'Offline training', sizes)
    let t = waterOnly ? 9 : 6
    for (const [sequence, split, start, hour] of runs) {
      // Preserve the time assigned to each camera even in a targeted run.
      if ((selected && !selected.includes(sequence)) || (model && split !== 'validation')) {
        for (let i = 0; i < frames; i++) t += .033
        continue
      }
      let count = 0
      const scores = []
      for (let frame = 0; frame < frames; frame++) {
        const pose = start.slice()
        pose[0] += .009 * frame
        pose[2] += .003 * frame
        const grid = sampleGrid(frame, factor)
        const samples = await page.evaluate(args => window.historyPilot.step(args),
          { pose, t, hour, grid, reset: frame === 0 })
        if (model) scores.push(samples)
        else {
          await output.writeFile(JSON.stringify({ signature, sequence, split, frame, pose, t, hour, grid, sizes, samples }) + '\n')
          count += samples.length
        }
        t += .033
      }
      if (model) {
        const report = summarizeScores(scores, sizes.output)
        await output.writeFile(JSON.stringify({ signature, sequence, sizes, frames, report }) + '\n')
        console.log('Neural replay', sequence, JSON.stringify(report.all))
      } else console.log('History samples', sequence, split, count)
    }
  } finally {
    await output.close()
    await page.evaluate(() => window.historyPilot?.close())
  }
}
