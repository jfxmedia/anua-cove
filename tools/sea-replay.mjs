// Offline only. Hold the entire sea draw list, its uniforms and all scene
// textures fixed while changing just the ocean fragment module.
import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createHash } from 'node:crypto'

async function catalogue(root) {
  const dir = join(root, 'gpu')
  const files = (await readdir(dir)).filter(name => /^island-[\da-f]+\.json$/.test(name))
  assert.equal(files.length, 1, 'Expected one built island shader catalogue')
  return JSON.parse(await readFile(join(dir, files[0]), 'utf8'))
}

function ocean({ programs, modules }, separate) {
  const entries = Object.entries(programs).filter(([, p]) =>
    !!p.separateSea === separate &&
    ['rockFlow', 'currentMap', 'mirror'].every(key => p.textures.some(t => t.name === key)))
  assert.equal(entries.length, 1, 'Expected one ocean program per texture layout')
  const [id, { vertex, fragment, daylightVariant, ...layout }] = entries[0]
  const code = modules[fragment]
  return { id, code, daylightVariant, layout, vertex: modules[vertex], hash: createHash('sha256').update(code).digest('hex') }
}

export async function seaPair(reference, candidate, separate) {
  const a = ocean(await catalogue(reference), separate)
  const b = ocean(await catalogue(candidate), separate)
  assert.deepEqual(a.layout, b.layout, 'Different ocean bindings or uniforms')
  assert(a.vertex === b.vertex, 'Different ocean vertex shaders')
  assert.notEqual(a.hash, b.hash, 'Identical ocean fragment shaders')
  return { id: b.id, shaders: [a.hash, b.hash], reference: a.code, referenceDaylight: !!a.daylightVariant }
}

// Playwright injects this function before the first pipeline is created.
export function recordSea() {
  const pipelines = new WeakMap(), textures = new WeakMap()
  const pipeline = GPUDevice.prototype.createRenderPipeline
  GPUDevice.prototype.createRenderPipeline = function (descriptor) {
    const result = pipeline.call(this, descriptor)
    pipelines.set(result, { device: this, descriptor })
    return result
  }
  const asyncPipeline = GPUDevice.prototype.createRenderPipelineAsync
  if (asyncPipeline) GPUDevice.prototype.createRenderPipelineAsync = async function (descriptor) {
    const result = await asyncPipeline.call(this, descriptor)
    pipelines.set(result, { device: this, descriptor })
    return result
  }
  const view = GPUTexture.prototype.createView
  GPUTexture.prototype.createView = function (...args) {
    const result = view.apply(this, args)
    textures.set(result, this)
    return result
  }
  window.setupSeaReplay = ({ id, reference, referenceDaylight }) => {
    const renderer = anua.renderer, render = renderer.render
    const proto = GPUCommandEncoder.prototype, begin = proto.beginRenderPass
    const originals = new WeakMap()
    let frame, active
    renderer.render = function (...args) {
      if (args[2] !== 'seaRaster') return render.apply(this, args)
      frame = active = null
      proto.beginRenderPass = function (desc) {
        const pass = begin.call(this, desc)
        const draws = []
        const record = new Proxy(pass, {
          get(target, key) {
            if (key === 'end') return target.end.bind(target)
            return (...values) => {
              // The renderer overwrites the dynamic uniform offset on every draw.
              draws.push([key, values.map(v => ArrayBuffer.isView(v) ? v.slice() : v)])
              if (key === 'setPipeline' && values[0].label === id) {
                if (active && active !== values[0]) throw Error('Multiple ocean pipelines in replay')
                active = values[0]
                frame = { desc, draws }
              }
              return target[key](...values)
            }
          },
        })
        return record
      }
      try { return render.apply(this, args) } finally { proto.beginRenderPass = begin }
    }

    window.replaySea = async () => {
      if (!frame) throw Error('Ocean pipeline missing in sea raster')
      const { desc, draws } = frame
      frame = null
      const { device, descriptor } = pipelines.get(active)
      if (!device.features.has('timestamp-query')) throw Error('Sea replay needs timestamp-query')
      const color = desc.colorAttachments[0]
      const { width, height, format } = textures.get(color.view)
      if (format !== 'rgba8unorm' || color.resolveTarget || desc.colorAttachments.length !== 1 ||
          color.loadOp !== 'clear' || color.storeOp !== 'store' || desc.depthStencilAttachment?.depthLoadOp !== 'clear')
        throw Error('Expected the cleared, single-sample RGBA8 sea composite')
      let original = originals.get(active)
      if (!original) {
        const module = device.createShaderModule({ code: reference })
        // Older reference modules have no daylight override. For newer
        // references compare the same settings in both pipelines.
        const constants = referenceDaylight ? descriptor.fragment.constants : undefined
        original = device.createRenderPipeline({ ...descriptor, fragment: { ...descriptor.fragment, module, constants } })
        originals.set(active, original)
      }
      const target = device.createTexture({ size: [width, height], format,
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC | GPUTextureUsage.TEXTURE_BINDING })
      const queries = device.createQuerySet({ type: 'timestamp', count: 2 })
      const times = device.createBuffer({ size: 16, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC })
      const pitch = Math.ceil(width / 64) * 256
      const read = device.createBuffer({ size: 256 + pitch * height, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ })
      const output = target.createView()
      async function replay(shader, pixels, oceanOnly = false) {
        const encoder = device.createCommandEncoder()
        const pass = encoder.beginRenderPass({
          colorAttachments: [{ ...color, view: output, clearValue: oceanOnly ? [0, 0, 0, 0] : color.clearValue }],
          depthStencilAttachment: desc.depthStencilAttachment,
          timestampWrites: { querySet: queries, beginningOfPassWriteIndex: 0, endOfPassWriteIndex: 1 },
        })
        let draw = !oceanOnly
        for (const [key, args] of draws) {
          if (key === 'setPipeline') {
            draw = !oceanOnly || args[0] === active
            if (draw) pass.setPipeline(args[0] === active ? shader : args[0])
          } else if (draw) pass[key](...args)
        }
        pass.end()
        encoder.resolveQuerySet(queries, 0, 2, times, 0)
        encoder.copyBufferToBuffer(times, 0, read, 0, 16)
        if (pixels) encoder.copyTextureToBuffer({ texture: target }, { buffer: read, offset: 256, bytesPerRow: pitch }, [width, height])
        device.queue.submit([encoder.finish()])
        await read.mapAsync(GPUMapMode.READ, 0, pixels ? read.size : 16)
        const bytes = read.getMappedRange(0, pixels ? read.size : 16)
        const t = new BigUint64Array(bytes, 0, 2)
        const ms = Number(t[1] - t[0]) / 1e6
        const data = pixels && new Uint32Array(bytes, 256).slice()
        read.unmap()
        return pixels ? data : ms
      }
      device.pushErrorScope('validation')
      try {
        // Warm both shaders outside the timed pairs. Isolate ocean coverage
        // before the opaque background and transparent effects fill the image.
        const a = await replay(original, true), b = await replay(active, true)
        const water = await replay(active, true, true)
        let changed = 0, visible = 0
        for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
          const i = y * pitch / 4 + x
          if (a[i] !== b[i]) changed++
          if (water[i] >>> 24) visible++
        }
        const pairsMs = []
        for (let i = 0; i < 4; i++) {
          const pair = []
          for (const slot of i % 2 ? [1, 0] : [0, 1]) pair[slot] = await replay(slot ? active : original, false)
          pairsMs.push(pair)
        }
        if (!visible || pairsMs.flat().some(ms => !(ms > 0))) throw Error('Missing sea coverage or timestamps')
        return { width, height, visible, changed, pairsMs, daylight: !!descriptor.fragment.constants?.[1] }
      } finally {
        for (const resource of [read, target, times, queries]) resource.destroy()
        const error = await device.popErrorScope()
        if (error) throw Error(error.message)
      }
    }
  }
}
