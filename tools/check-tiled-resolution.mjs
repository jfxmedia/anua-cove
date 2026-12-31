// Loopback numerical comparison. Each production shader feeds its own
// rounded output and packed depth/class history into the following frame.
import assert from 'node:assert/strict'
import { reconstructionWGSL, reconstructionSource, reconstructionJitter, reconstructionPhases } from '../gpu/reconstruction.js'
import { launchGpu } from './browser.mjs'

const cases = []
for (const [ow, oh] of [[48, 36], [37, 25]]) for (const scale of [50, 67, 75, 100]) {
  const w = Math.round(ow * scale / 100), h = Math.round(oh * scale / 100)
  for (const profile of ['advanced', 'classic', 'linear', 'neural']) {
    if (profile === 'neural' && scale === 100) continue // Native AA keeps the standard filter.
    const phases = reconstructionPhases(w, ow, profile)
    const jitter = Array.from({ length: phases }, (_, i) => reconstructionJitter(i, phases))
    // Aligned texel centers, quarter steps and both sides of the tile seam.
    jitter.push([0, 0], [.25, -.25], [.49999, -.49999], [-.49999, .49999])
    for (const tracking of [true, false]) cases.push({ ow, oh, w, h, profile, tracking, jitter })
  }
}

const zoom = process.env.RESOLVE_ZOOM === '1'
const zoomBaseline = process.env.RESOLVE_ZOOM_BASELINE === '1'
assert(!(zoom && zoomBaseline))
// Recreate the exact pre-zoom history coordinates. On ordinary frames the
// new uniform and select must not change even one history color/meta byte.
function oldZoom(code) {
  const control = code.replace('let zooming=f.policy.z<1.;','')
    .replace('select(s,uv+f.jitter.xy,zooming)*2.-1.','s*2.-1.')
    .replace('var prevUV=','let prevUV=')
    .replace('if(zooming){prevUV=.5+.5*old.xy/max(old.w,1e-8)+deltaPx/r;}','')
  assert(!control.includes('zooming') && control !== code)
  return control
}
const neural = reconstructionSource(false, true)
const sources = zoomBaseline ? [reconstructionWGSL, oldZoom(reconstructionWGSL), neural, oldZoom(neural)] :
  [reconstructionWGSL, reconstructionSource(true), neural, reconstructionSource(true, true)]
assert.equal(new Set(sources).size, 4, 'Expected direct and tiled versions of both spatial filters')

// Model the current-frame color loads at a phone-sized output. The first
// and last taps span a virtual tile including clamped border duplicates.
// These are shader calls, not cache misses, byte traffic or GPU timings.
function loads(dim, size, jitter) {
  const f = Math.fround, shift = f(jitter / dim)
  const base = at => Math.floor(f(f(f(f((at + .5) / size) + shift) * dim) - .5))
  let total = 0
  for (let i = 0; i < size; i += 8) total += base(Math.min(i + 7, size - 1)) + 2 - base(i)
  return total
}

const browser = await launchGpu()
try {
  const page = await browser.newPage()
  const origin = 'http://127.0.0.1:' + (process.env.PORT || 3000)
  assert.equal(new URL(origin).hostname, '127.0.0.1')
  await page.goto(origin + '/credits.txt')
  const result = await page.evaluate(async ({ sources, cases, zoom }) => {
    const device = await (await navigator.gpu.requestAdapter()).requestDevice()
    device.pushErrorScope('validation')
    const { queue } = device, U = GPUTextureUsage, B = GPUBufferUsage
    const variants = await Promise.all(sources.map(code => device.createComputePipelineAsync({
      layout: 'auto', compute: { module: device.createShaderModule({ code }) },
    })))
    const uniform = device.createBuffer({ size: 240, usage: B.UNIFORM | B.COPY_DST })
    const data = new Float32Array(60)
    for (let i = 0; i < 48; i += 16) for (let j = 0; j < 16; j += 5) data[i+j] = 1
    let frames = 0, neuralFrames = 0, pixels = 0, classes = 0, partial = 0, moved = 0
    let zoomFrames = 0, uncovered = 0, zoomReuse = 0
    const zoomMoved = Array(9).fill(0)
    for (const { ow, oh, w, h, profile, tracking, jitter } of cases) {
      const pipelines = profile === 'neural' ? variants.slice(2) : variants.slice(0, 2)
      const texture = (format, usage = U.COPY_DST, size = [w, h]) =>
        device.createTexture({ format, size, usage: usage | U.TEXTURE_BINDING })
      const depth = texture('depth32float', U.RENDER_ATTACHMENT)
      const seaDepth = texture('depth32float', U.RENDER_ATTACHMENT)
      const clear = device.createCommandEncoder()
      for (const t of [depth, seaDepth]) clear.beginRenderPass({
        colorAttachments: [], depthStencilAttachment: {
          view: t.createView(), depthClearValue: t === depth ? .5 : .505,
          depthLoadOp: 'clear', depthStoreOp: 'store',
        },
      }).end()
      queue.submit([clear.finish()])
      const flags = texture('r8uint'), sea = texture('r8uint')
      const source = texture('rgba8unorm'), scene = texture('rgba8unorm')
      const usage = U.STORAGE_BINDING | U.COPY_SRC
      const history = pipelines.map(() => [0, 1].map(() =>
        [texture('rgba8unorm', usage, [ow, oh]), texture('r32uint', usage)]))
      const rows = oh + h
      const read = device.createBuffer({ size: 2 * rows * 256, usage: B.MAP_READ | B.COPY_DST })
      const put = (texture, bytes) => queue.writeTexture({ texture }, bytes,
        { bytesPerRow: bytes.length / h }, [w, h])
      const tags = new Uint8Array(w*h), stencil = new Uint8Array(w*h)
      const pixelsIn = new Uint8Array(w*h*4), leaves = new Uint8Array(w*h*4)
      let reused = 0
      for (const [frame, [jx, jy]] of jitter.entries()) {
        // Five patches across. Include mixed leaf edges, moving foam, water
        // over a hull, invalid foliage motion and spray over a valid sea code.
        for (let i = 0; i < w*h; i++) {
          const x = i % w, y = Math.floor(i / w)
          const k = Math.floor(x*5/w) + 5*Math.floor(y*3/h)
          tags[i] = [1, tracking ? 5 : 4, 1,1,1, 2,3,0,1,1, 2,1,1,1,1][k]
          stencil[i] = k === 9 ? 0 : 6
          leaves[4*i+3] = [216,249,219,241,255][(x+y) % 5]
          const a = [0,0,114,226,240, 0,0,0,255,239, 226,225,227,251,252][k]
          const edge = (i + frame) % 23 === 0
          pixelsIn.set([32 + (x*3 + frame)%100, edge ? 255 : 80+y, 185-(x+y)%31, edge ? 0 : a], 4*i)
        }
        put(flags, tags)
        put(sea, stencil)
        put(source, pixelsIn)
        put(scene, leaves)
        const [px, py] = jitter[frame-1] ?? [0, 0]
        const ratio = zoom && frame > 0 ? [1.065,.94,1,1.04][frame % 4] : 1
        const zooming = ratio !== 1
        if (zoom) for (let base = 0; base < 48; base += 16) {
          data[base] = data[base+5] = ratio
          data[base+12] = -2*jx/w*ratio + (base ? .012 : 0)
          data[base+13] = -2*jy/h*ratio + (base === 32 ? -.015 : 0)
        }
        if (zooming) zoomFrames++
        data.set([2/3, 2, zooming ? .5 : +!!frame, 1, jx/w, jy/h, px/w, py/h,
          +tracking, +(profile !== 'classic'), +(profile === 'linear'), 0], 48)
        queue.writeBuffer(uniform, 0, data)
        const cmd = device.createCommandEncoder()
        for (const [lane, pipeline] of pipelines.entries()) {
          const [color, meta] = history[lane][frame % 2]
          const inputs = [null, depth, flags, source, ...history[lane][1-frame%2], color, meta, scene, seaDepth, sea]
          const pass = cmd.beginComputePass()
          pass.setPipeline(pipeline)
          pass.setBindGroup(0, device.createBindGroup({
            layout: pipeline.getBindGroupLayout(0),
            entries: inputs.map((t, binding) => ({ binding, resource: t?.createView() ?? { buffer: uniform } })),
          }))
          pass.dispatchWorkgroups(Math.ceil(ow/8), Math.ceil(oh/8))
          pass.end()
          const offset = lane * rows * 256
          cmd.copyTextureToBuffer({ texture: color }, { buffer: read, offset, bytesPerRow: 256 }, [ow, oh])
          cmd.copyTextureToBuffer({ texture: meta }, { buffer: read, offset: offset + oh*256, bytesPerRow: 256 }, [w, h])
        }
        queue.submit([cmd.finish()])
        await read.mapAsync(GPUMapMode.READ)
        const words = new Uint32Array(read.getMappedRange())
        const label = [w, h, ow, oh, profile, tracking, frame].join('/')
        for (let y = 0; y < rows; y++) for (let x = 0; x < (y < oh ? ow : w); x++) {
          const i = y*64+x, a = words[i], b = words[i + rows*64]
          if (a !== b) throw Error(label + ' ' + (y < oh ? 'RGBA' : 'metadata') +
            ' mismatch at ' + [x, y < oh ? y : y-oh] + ' ' + [a,b])
          if (y >= oh) continue
          if (!(a & 255)) throw Error(label + ' missing color')
          const code = a >>> 24
          classes |= 1 << (code & 15)
          if (code & 16) reused++
          if (code & 32) moved++
          if (code & 64) partial++
          if (zooming) {
            const tag = code & 15
            if (code & 16) {
              zoomReuse++
              if (code & 32) zoomMoved[tag]++
            }
            // A rigid sand/bed ray newly revealed by zoom-out has no
            // previous color at all. Surface drift can change that bound;
            // only enforce it on the two static classes.
            const prior = [(x+.5)/ow,(y+.5)/oh].map(v => .5+(v-.5)*ratio)
            if ((tag === 1 || tag === 7) && prior.some(v => v < 0 || v >= 1)) {
              if (code & 16) throw Error(label + ' reused newly uncovered zoom-out edge')
              uncovered++
            }
          }
        }
        if (!(words[oh*64] & 15)) throw Error(label + ' missing metadata')
        if (!frame && reused) throw Error(label + ' reused a cold frame')
        read.unmap()
        frames++
        if (profile === 'neural') neuralFrames++
        pixels += ow*oh
      }
      if (!reused) throw Error('Never reused history in ' + [w,h,profile,tracking])
      for (const t of [flags, sea, source, scene, depth, seaDepth, ...history.flat(2), read]) t.destroy()
    }
    const error = (await device.popErrorScope())?.message
    device.destroy()
    return { frames, neuralFrames, pixels, classes, partial, moved, error, zoomFrames, uncovered, zoomReuse, zoomMoved }
  }, { sources, cases, zoom })
  assert.equal(result.error, undefined)
  assert.equal(result.classes, 0x1ff)
  assert(result.partial > 0 && result.moved > 0)
  assert(result.neuralFrames > 0)
  if (zoom) {
    assert(result.zoomFrames > 0 && result.uncovered > 0 && result.zoomReuse > 0)
    assert(result.zoomMoved[5] > 0 && result.zoomMoved[6] > 0)
    console.log('Zoom feedback matched; newly uncovered edges rejected', result)
  } else console.log(zoomBaseline ? 'Ordinary color and metadata matched pre-zoom math for' :
    'Tiled color and metadata matched for', result.frames, 'frames including',
    result.neuralFrames, 'neural frames and', result.pixels, 'total output pixels')
  const ow = 1079, oh = 1953
  for (const scale of [50, 67, 75, 100]) {
    const w = Math.round(ow*scale/100), h = Math.round(oh*scale/100)
    const phases = reconstructionPhases(w, ow, 'advanced')
    let total = 0
    for (let i = 0; i < phases; i++) {
      const [x, y] = reconstructionJitter(i, phases)
      total += loads(w, ow, x) * loads(h, oh, y)
    }
    console.log('Modeled source loads/frame', { w, h, ow, oh, direct: 4*ow*oh, tiled: Math.round(total/phases) })
  }
} finally {
  await browser.close()
}
