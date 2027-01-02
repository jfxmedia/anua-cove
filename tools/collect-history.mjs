// Offline numeric pilot for tools/check-super-resolution.mjs. No screenshots,
// game saves, player inputs, user IDs or network requests are involved.
import { open } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { historyShader, historySignature, sampleGrid, replayShader, scoreShader, spatialShader, spatialReplay } from './history-shader.mjs'
import { neuralShader } from './neural-history.mjs'
import { summarizeScores } from './history-scores.mjs'

const stonePose = [-4.655, .955, -.425, -.65, -.96]
const paths = [
  // Whole camera paths stay on one side of the split. Each starts cold.
  ['shore', 'train', [-8.7, -3.6, .83, -.2], 12],
  ['understory', 'train', [.38, 28.13, -1.97, .18], 10],
  ['shallows', 'train', [-1.06, -5.6, Math.PI + .24, -.25], 9.7],
  ['palms', 'validation', [-.52, 2.38, -.53, .63], 14],
  ['backwash', 'validation', [-8.1, -4.3, 1.12, -.48], 8.5],
  ['waterfall', 'validation', [10.5, 20.8, -1.862, -.143], 9.5],
  // Fixed close-up includes the eye elevation [x, y, z, yaw, pitch].
  ['stone-foam', 'validation', stonePose, 12],
  ['pool-pan', 'validation', [11.58, -.52, .16, -.82], 16.4],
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
function install({ code, factor, stride, candidates, score, spatial }) {
  const effect = anua.view.reconstruction
  if (!effect?.tracking || effect.profile !== 'advanced') throw Error('Expected Advanced + tracking')
  const { width, height } = anua.renderer.domElement
  const w = width / factor, h = height / factor, iw = width / stride, ih = height / stride
  if (![w, h, iw, ih].every(Number.isInteger))
    throw Error('Frame size must be divisible by both ' + factor + ' and ' + stride)
  const begin = effect.begin, draw = effect.draw
  const buffers = []
  let resources, sample, previous = [0, 0], index = 0, frames = 0
  function setup(device) {
    const B = GPUBufferUsage, T = GPUTextureUsage
    const keep = obj => (buffers.push(obj), obj)
    const texture = (format, size) => [0, 1].map(() => keep(device.createTexture({
      size, format, usage: T.STORAGE_BINDING | T.TEXTURE_BINDING,
    })).createView())
    const bytes = w * h * (score ? 12 : spatial ? 24 : 16) * 4
    const pipeline = code => device.createComputePipeline({
      layout: 'auto', compute: { module: device.createShaderModule({ code }) },
    })
    const buffer = (size, usage) => keep(device.createBuffer({ size, usage }))
    return {
      // Each resolver reads its own previous rounded output. Sharing the
      // baseline history here would conceal accumulating model errors.
      paths: (score ? [code, ...candidates] : [code]).map(shader => ({
        pipeline: pipeline(shader), colors: texture('rgba8unorm', [w, h]), meta: texture('r32uint', [iw, ih]),
      })),
      scorer: score && pipeline(score),
      uniform: buffer(60 * 4, B.UNIFORM | B.COPY_DST),
      records: buffer(bytes, B.STORAGE | B.COPY_SRC | B.COPY_DST),
      read: buffer(bytes * (candidates?.length || 1), B.MAP_READ | B.COPY_DST),
    }
  }
  function replay(device, encoder, data, bindings) {
    resources ??= setup(device)
    const { paths, scorer, uniform, records, read } = resources
    const f = data.slice()
    const jitter = [sample.jitter[0] / iw, sample.jitter[1] / ih]
    // Undo the replay jitter in each current-to-previous clip transform
    // (static, hull and thrown stone). The original draw was unjittered.
    for (let base = 0; base < 48; base += 16)
      for (let row = base; row < base + 4; row++)
        f[12 + row] -= 2 * (f[row] * jitter[0] + f[4 + row] * jitter[1])
    f.set(jitter, 52)
    f.set(previous, 54)
    f[59] = sample.code
    previous = jitter
    if (!frames) f[50] = 0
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
    // Reuse one scorer and read back all comparisons at once.
    if (score) {
      for (let n = 1; n < paths.length; n++) {
        dispatch(scorer, [
          bindings[3].resource, paths[0].colors[index], paths[n].colors[index], { buffer: records },
        ].map((resource, binding) => ({ binding, resource })))
        encoder.copyBufferToBuffer(records, 0, read, (n - 1) * records.size, records.size)
      }
    } else encoder.copyBufferToBuffer(records, 0, read, 0, records.size)
    index = 1 - index
    frames++
  }
  effect.begin = (camera, time, u) => {
    begin(camera, time, u, [0, 0])
    // Quantize displacement in the replay grid's pixels. Scaling after
    // encoding would overestimate slow-wind precision and reject fast waves.
    u.trackFrame.value.x = iw
    u.trackFrame.value.y = ih
  }
  effect.draw = (...args) => draw(...args, replay)
  const histories = []
  function measure(data, reset, n) {
    // Include rejected, uncovered and newly visible pixels on both sides.
    // Report the change in screen-space error between consecutive frames
    // separately. A cut has no predecessor.
    if (reset) histories[n] = new Float32Array(w * h * 6)
    const previousErrors = histories[n]
    const groups = {}
    for (let i = 0; i < data.length; i += 12) {
      const flag = Math.round(data[i + 3] * 255)
      const other = Math.round(data[i + 7] * 255)
      // A different rounded history changes the next frame's color delta.
      // Only the reuse bit may then differ. Material, motion, edges and
      // the first decision after a cut must still agree for weight-only
      // models. Spatial kernels can change RGB starting on the cut itself.
      if (((flag ^ other) & ~16) || (!spatial && frames <= 2 && flag !== other) || data[i + 11] !== 1)
        throw Error('Invalid resolve coverage at frame ' + frames + ': ' + [flag, other, data[i + 11]])
      const tag = flag & 15
      const key = spatial && (flag & 128) && tag !== 8 ? 'foamEdge' :
        ['unknown', 'rigid', 'rigid', 'rigid', 'reactive', 'foliage', 'water', 'bed', 'foam'][tag]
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
        if (!spatial && (reset || !((flag | other) & 16))) throw Error('Correction leaked into rejected history')
        row.changed++
      }
    }
    return groups
  }
  function warmStone([x, y, z, yaw, pitch], hour, start) {
    // Match the PC motion check. Build up the transported film before
    // the cut without feeding any of the warm-up into either history.
    const { player, view } = anua
    player.reset()
    view.reset()
    Object.assign(player, { x, y, z, yaw, pitch, heading: yaw, third: false })
    for (let j = 0; j < Math.round((start - 1.3) * 30); j++) {
      const time = 1.3 + j / 30
      view.swash.update(time, hour, player)
      view.water.step(time, player)
    }
  }
  window.historyPilot = {
    async step({ pose, t, hour, grid, reset, stone }) {
      if (reset) {
        frames = 0
        if (stone) warmStone(pose, hour, t)
        effect.reset()
      }
      sample = grid
      const before = frames
      // anua.frame would replace the fixed eye height with standing height.
      if (stone) anua.view.render(anua.player, t, hour, null)
      else anua.frame(...pose, t, hour)
      await anua.renderer.settle()
      if (frames !== before + 1) throw Error('Expected one resolver dispatch')
      const { read } = resources
      await read.mapAsync(GPUMapMode.READ)
      try {
        const data = new Float32Array(read.getMappedRange())
        if (score) {
          const length = w * h * 12
          return candidates.map((_, n) => measure(data.subarray(n * length, (n + 1) * length), reset, n))
        }
        const rows = []
        if (spatial) {
          // Deterministic uniform sample plus every scarce foam footprint.
          // Held-out comparisons above always use every pixel.
          let seed = frames
          for (let i = 0; i < data.length; i += 24) {
            seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
            if (seed / 2 ** 32 * w * h < 4096 ||
                data[i+3] === 8 || data[i+7] === 8 || data[i+11] === 8 || data[i+15] === 8)
              rows.push(Array.from(data.subarray(i, i + 24)))
          }
          return rows
        }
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
  return { width, height, input: [iw, ih], output: [w, h], samplesPerPixel: factor ** 2 }
}

export function replayGrid(env, evaluating) {
  // Only the original half-scale replay generates temporal training rows.
  // Use integer strides on the high-resolution draw to avoid interpolating
  // depth, motion or classification at the two additional test scales.
  const scale = env.HISTORY_SCALE || '50'
  if (scale === '50') {
    const factor = Number(env.HISTORY_GRID || 2)
    if (![2, 4].includes(factor)) throw Error('Use 2x2 or 4x4 reference samples')
    return { factor, stride: factor * 2 }
  }
  if (!evaluating || env.HISTORY_GRID) throw Error('Alternate scales require a model and a fixed reference grid')
  if (scale === '67') return { factor: 2, stride: 3 }
  if (scale === '75') return { factor: 3, stride: 4 }
  throw Error('Use HISTORY_SCALE 50, 67 or 75')
}

export async function collectHistory(page, file, waterOnly = false, env = process.env, model = null, comparison = null) {
  const url = new URL(page.url())
  if (url.hostname !== '127.0.0.1' || !url.searchParams.has('verify'))
    throw Error('Offline verification page required')
  const spatial = !!env.SPATIAL_RUN
  if (spatial && (comparison || env.HISTORY_MODEL || waterOnly || (model && model.version !== 'spatial-v1')))
    throw Error('Keep spatial and temporal experiments separate')
  const { factor, stride } = replayGrid(env, !!model || !!spatial)
  const frames = Number(env.HISTORY_FRAMES || 5)
  if (!Number.isInteger(frames) || frames < 2 || frames > 100) throw Error('Use 2 to 100 frames')
  const runs = spatial ? [...paths, ...waterPaths,
    ['wash-fit', 'train', [-3.53, .48, -.52, -1.27, -.27], 12],
    // Append validation after the original paths to preserve their clocks.
    ['rapids', 'validation', [165.486, 44.8, -1.14, -.44], 8.2],
    // Same held-out stone after the bright, turbulent sheet has thinned.
    ['stone-late', 'validation', stonePose, 12, 4.7],
  ].filter(([, split]) => split === (model ? 'validation' : 'train')) : waterOnly ? waterPaths : paths
  const selected = env.HISTORY_PATHS?.split(',').map(name => name.trim())
  if (selected?.some(name => !runs.some(([id]) => id === name)))
    throw Error('Choose HISTORY_PATHS from ' + runs.map(([id]) => id).join(','))
  if (env.HISTORY_MODEL && !model) throw Error('Use check-super-resolution.mjs for neural evaluation')
  const models = comparison ? [model, comparison] : [model]
  const shaders = model ? {
    code: spatial ? spatialReplay(factor, stride, false) : replayShader(factor, '', stride),
    candidates: spatial ? [spatialReplay(factor, stride, true)] :
      models.map(m => replayShader(factor, neuralShader(m), stride)),
    score: scoreShader(factor),
  } : { code: spatial ? spatialShader(factor, stride) : historyShader(factor) }
  if (model && selected && !runs.some(([name, split]) => selected.includes(name) && split === 'validation'))
    throw Error('Choose held-out paths for neural evaluation')
  const signature = spatial ? 'cove-spatial-v1' : historySignature()
  const shaderHash = spatial ? createHash('sha256').update(JSON.stringify(shaders)).digest('hex') : undefined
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
    const sizes = await page.evaluate(install, { ...shaders, factor, stride, spatial })
    console.log(model ? 'Offline neural replay' : 'Offline training', sizes)
    let clock = waterOnly ? 9 : 6
    for (const [sequence, split, start, hour, stoneStart = 3.2] of runs) {
      // Preserve the time assigned to each camera even in a targeted run.
      if ((selected && !selected.includes(sequence)) || (model && split !== 'validation')) {
        for (let i = 0; i < frames; i++) clock += .033
        continue
      }
      let count = 0
      const scores = []
      const stone = start.length === 5
      for (let frame = 0; frame < frames; frame++) {
        const t = stone ? stoneStart + frame / 20 : clock
        const pose = start.slice()
        if (sequence === 'pool-pan') {
          // Independent stationary view, followed by a slow turn.
          pose[2] += .0015 * Math.max(0, frame - Math.floor(frames / 2))
        } else if (!stone) {
          pose[0] += .009 * frame
          pose[2] += .003 * frame
        }
        const grid = sampleGrid(frame, factor, stride)
        const samples = await page.evaluate(args => window.historyPilot.step(args),
          { pose, t, hour, grid, reset: frame === 0, stone })
        if (model) scores.push(samples)
        else {
          await output.writeFile(JSON.stringify({ signature, shaderHash, sequence, split, frame, pose, t, hour, grid, sizes, samples }) + '\n')
          count += samples.length
        }
        clock += .033
      }
      if (model) {
        const [report, control] = models.map((_, i) => summarizeScores(scores.map(s => s[i]), sizes.output, spatial))
        await output.writeFile(JSON.stringify({ signature, shaderHash, sequence, sizes, frames, model: model.version, report,
          controlModel: comparison?.version, control }) + '\n')
        console.log('Neural replay', sequence, JSON.stringify(report.all))
        if (stone) {
          // A healthy total can consist almost entirely of stationary rock.
          console.log('Exposed foam', report.foam?.pixels ?? 0, 'pixels,',
            report.foam?.neuralReused ?? 0, 'reused,', report.foamEdge?.pixels ?? 0, 'mixed')
        }
      } else console.log('History samples', sequence, split, count)
    }
  } finally {
    await output.close()
    await page.evaluate(() => window.historyPilot?.close())
  }
}
