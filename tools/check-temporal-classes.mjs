// Exercise the production compute shader on controlled inputs. Even a long
// beach walk may miss a 2x2 patch of simultaneously eligible drifting foam.
import assert from 'node:assert/strict'
import { reconstructionWGSL } from '../gpu/reconstruction.js'
import { launchGpu } from './browser.mjs'

const browser = await launchGpu()
try {
  const page = await browser.newPage()
  const origin = 'http://127.0.0.1:' + (process.env.PORT || 3000)
  assert.equal(new URL(origin).hostname, '127.0.0.1')
  await page.goto(origin + '/credits.txt')
  const result = await page.evaluate(async code => {
    const device = await (await navigator.gpu.requestAdapter()).requestDevice()
    device.pushErrorScope('validation')
    const { queue } = device
    const U = GPUTextureUsage, B = GPUBufferUsage
    const pipeline = await device.createComputePipelineAsync({
      layout: 'auto', compute: { module: device.createShaderModule({ code }) },
    })
    const texture = (format, output = false, usage = U.COPY_DST) => device.createTexture({
      format, size: output ? [13, 9] : [9, 7], usage: usage | U.TEXTURE_BINDING,
    })
    const depth = texture('depth32float', false, U.RENDER_ATTACHMENT)
    const command = device.createCommandEncoder()
    command.beginRenderPass({ colorAttachments: [], depthStencilAttachment: {
      view: depth.createView(), depthClearValue: .5, depthLoadOp: 'clear', depthStoreOp: 'store',
    } }).end()
    queue.submit([command.finish()])
    const uniform = device.createBuffer({ size: 304, usage: B.UNIFORM | B.COPY_DST })
    const data = new Float32Array(76)
    for (let i = 0; i < 64; i += 16)
      for (let j = 0; j < 16; j += 5) data[i + j] = 1
    // At depth .5 the view distance is one, matching the identity projection.
    data.set([2/3, 2, 1, 1, .35/9, -.46/7, 0, 0, 1, 1, 0, 0], 64)
    const flags = texture('r8uint'), sea = texture('r8uint')
    const source = texture('rgba8unorm'), scene = texture('rgba8unorm')
    const history = [0, 1].map(() => [
      texture('rgba8unorm', true, U.STORAGE_BINDING | U.COPY_SRC),
      texture('r32uint', false, U.STORAGE_BINDING | U.COPY_SRC),
    ])
    const read = device.createBuffer({ size: 256 * 16, usage: B.COPY_DST | B.MAP_READ })
    const put = (target, bytes) => queue.writeTexture({ texture: target }, bytes,
      { bytesPerRow: bytes.length / 7 }, [9, 7])
    put(flags, new Uint8Array(63).fill(1))
    let index = 0
    async function frame(alpha, stencil = 6, advanced = 1) {
      const pixels = new Uint8Array(63 * 4).fill(122)
      for (let i = 0; i < 63; ++i) pixels[4*i+3] = typeof alpha === 'number' ? alpha : alpha[i]
      put(source, pixels)
      put(sea, new Uint8Array(63).fill(stencil))
      data[73] = advanced
      queue.writeBuffer(uniform, 0, data)
      const [color, meta] = history[index]
      const bindings = [null, depth, flags, source, ...history[1-index], color, meta, scene, depth, sea]
      const cmd = device.createCommandEncoder()
      const pass = cmd.beginComputePass()
      pass.setPipeline(pipeline)
      pass.setBindGroup(0, device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: bindings.map((tex, binding) => ({ binding, resource: tex?.createView() ?? { buffer: uniform } })),
      }))
      pass.dispatchWorkgroups(2, 2)
      pass.end()
      cmd.copyTextureToBuffer({ texture: color }, { buffer: read, bytesPerRow: 256 }, [13, 9])
      cmd.copyTextureToBuffer({ texture: meta }, { buffer: read, offset: 9*256, bytesPerRow: 256 }, [9, 7])
      queue.submit([cmd.finish()])
      index = 1-index
      await read.mapAsync(GPUMapMode.READ)
      const buffer = read.getMappedRange()
      const center = new Uint8Array(buffer)[4*256+6*4+3]
      const ids = Array.from({ length: 63 }, (_, i) =>
        new Uint32Array(buffer)[(9+Math.floor(i/9))*64 + i%9] & 15)
      read.unmap()
      return { center, ids }
    }
    const checks = []
    for (const alpha of [239, 240, 113, 113, 226, 226, 255])
      checks.push((await frame(alpha)).center)
    checks.push((await frame(239, 0)).center, (await frame(239, 6, 0)).center)
    const pattern = [239, 255, 226, 113, 0]
    const mixed = await frame(Array.from({ length: 63 }, (_, i) => pattern[i%5]))
    const error = (await device.popErrorScope())?.message
    device.destroy()
    return { checks, mixed, error }
  }, reconstructionWGSL)
  assert.equal(result.error, undefined)
  // 16 marks reused history and 32 marks drift. New surfaces seed cleanly.
  assert.deepEqual(result.checks, [8, 8+16+32, 6, 6+16, 7, 7+16, 4, 4, 4])
  assert.deepEqual(result.mixed.ids, Array.from({ length: 63 }, (_, i) => [8, 0, 7, 6, 1][i%5]))
  console.log('Verified moving foam, water, bed, overlays, Classic and mixed metadata')
} finally {
  await browser.close()
}
