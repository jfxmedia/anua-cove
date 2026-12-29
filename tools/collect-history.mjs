// Offline numeric pilot for tools/check-super-resolution.mjs. No screenshots,
// game saves, player inputs, user IDs or network requests are involved.
import { open } from 'node:fs/promises'
import { historyShader, historySignature, sampleGrid } from './history-shader.mjs'

const paths = [
  // Whole camera paths stay on one side of the split. Each starts cold.
  ['shore', 'train', [-8.7, -3.6, .83, -.2], 12],
  ['understory', 'train', [.38, 28.13, -1.97, .18], 10],
  ['shallows', 'train', [-1.06, -5.6, Math.PI + .24, -.25], 9.7],
  ['palms', 'validation', [-.52, 2.38, -.53, .63], 14],
  ['backwash', 'validation', [-8.1, -4.3, 1.12, -.48], 8.5],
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
function install({ code, factor }) {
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
    const bytes = w * h * 16 * 4
    const pipeline = device.createComputePipeline({
      layout: 'auto', compute: { module: device.createShaderModule({ code }) },
    })
    const buffer = (size, usage) => keep(device.createBuffer({ size, usage }))
    return {
      pipeline, colors: texture('rgba8unorm', 1), meta: texture('r32uint', 2),
      uniform: buffer(76 * 4, B.UNIFORM | B.COPY_DST),
      records: buffer(bytes, B.STORAGE | B.COPY_SRC | B.COPY_DST),
      read: buffer(bytes, B.MAP_READ | B.COPY_DST),
    }
  }
  function replay(device, encoder, data, bindings) {
    resources ??= setup(device)
    const { pipeline, colors, meta, uniform, records, read } = resources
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
    const entries = bindings.slice()
    entries[0] = { binding: 0, resource: { buffer: uniform } }
    for (const [binding, resource] of [
      [4, colors[1 - index]], [5, meta[1 - index]], [6, colors[index]], [7, meta[index]],
      [11, { buffer: records }],
    ]) entries[binding] = { binding, resource }
    encoder.clearBuffer(records)
    const pass = encoder.beginComputePass()
    pass.setPipeline(pipeline)
    pass.setBindGroup(0, device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries }))
    pass.dispatchWorkgroups(Math.ceil(w / 8), Math.ceil(h / 8))
    pass.end()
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

export async function collectHistory(page, file, waterOnly = false, env = process.env) {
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
  const code = historyShader(factor)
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
    const sizes = await page.evaluate(install, { code, factor })
    console.log('Offline training', sizes)
    let t = waterOnly ? 9 : 6
    for (const [sequence, split, start, hour] of runs) {
      // Preserve the time assigned to each camera even in a targeted run.
      if (selected && !selected.includes(sequence)) {
        for (let i = 0; i < frames; i++) t += .033
        continue
      }
      let count = 0
      for (let frame = 0; frame < frames; frame++) {
        const pose = start.slice()
        pose[0] += .009 * frame
        pose[2] += .003 * frame
        const grid = sampleGrid(frame, factor)
        const samples = await page.evaluate(args => window.historyPilot.step(args),
          { pose, t, hour, grid, reset: frame === 0 })
        await output.writeFile(JSON.stringify({ signature, sequence, split, frame, pose, t, hour, grid, sizes, samples }) + '\n')
        count += samples.length
        t += .033
      }
      console.log('History samples', sequence, split, count)
    }
  } finally {
    await output.close()
    await page.evaluate(() => window.historyPilot?.close())
  }
}
