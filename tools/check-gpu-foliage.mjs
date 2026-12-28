// Compute-only validation. No scene render, server, external assets or
// application readback. Expose COPY_SRC only on this probe's two outputs.
import { readFile } from 'node:fs/promises'
import { launchGpu } from './browser.mjs'

const browser = await launchGpu()
try {
  const page = await browser.newPage()
  const origin = 'http://127.0.0.1'
  await page.route('**/*', async route => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) return route.abort()
    if (url.pathname === '/') return route.fulfill({
      contentType: 'text/html',
      body: '<script type="importmap">{"imports":{"three":"/node_modules/three/build/three.core.js"}}</script>',
    })
    if (!/^\/(?:src|gpu|node_modules\/three\/build)\/[\w.-]+\.js$/.test(url.pathname)) return route.abort()
    return route.fulfill({ contentType: 'text/javascript', body: await readFile('.' + url.pathname) })
  })
  await page.goto(origin)
  const result = await page.evaluate(async () => {
    const T = await import('three')
    const { instanceBatches } = await import('/gpu/instances.js')
    const { sceneryVisibility } = await import('/src/visibility.js')
    const adapter = await navigator.gpu.requestAdapter()
    const device = await adapter.requestDevice()
    device.pushErrorScope('validation')
    const buffers = new Map()
    const probe = {
      limits: device.limits, queue: device.queue,
      createShaderModule: device.createShaderModule.bind(device),
      createComputePipeline: device.createComputePipeline.bind(device),
      createBindGroup: device.createBindGroup.bind(device),
      createBuffer(descriptor) {
        if (['Forest draws', 'Visible instances'].includes(descriptor.label))
          descriptor.usage |= GPUBufferUsage.COPY_SRC
        const b = device.createBuffer(descriptor)
        buffers.set(descriptor.label, b)
        return b
      },
    }
    const sizes = [259, 8192, 4004]
    function scene(enabled) {
      const batches = instanceBatches(probe, enabled)
      const world = new T.Group()
      let id = 0
      for (const n of sizes) {
        const crowns = new T.InstancedMesh(new T.BoxGeometry(), new T.ShaderMaterial({
          defines: { FOLIAGE: 1, RANGE_FADE: 1, COMPOUND: 1 },
        }), n)
        crowns.name = 'leaves-lo'
        crowns.userData.foliageRange = 66
        crowns.layers.enable(3)
        for (let i = 0; i < n; i++) {
          const z = i % 17 === 0 ? -90 : i % 3 === 0 ? 18 : -18
          crowns.setMatrixAt(i, new T.Matrix4().makeTranslation((i % 7) - 3, 0, z))
          crowns.setColorAt(i, new T.Color(++id, 0, 0))
        }
        world.add(crowns)
      }
      const vis = sceneryVisibility(world, new T.Vector3(0, 1, 0), true, batches)
      return { meshes: world.children, vis, batches }
    }
    const cpu = scene(false), gpu = scene(true)
    if (!gpu.batches.gpuFoliage) throw Error('No GPU leaf batches')
    const eye = new T.PerspectiveCamera(70, 1, 0.1, 200)
    const sun = new T.OrthographicCamera(-24, 24, 24, -24, 0.1, 99)
    const counts = []
    for (const view of ['sun', 'back', 'sun', 'front', 'empty', 'back']) {
      // The two identical sun draws bracket an eye pass that overwrites
      // their compacted instance buffer with entirely different IDs.
      eye.lookAt(view === 'empty' ? 1 : 0, 0, view === 'empty' ? 0 : view === 'back' ? 1 : -1)
      eye.updateMatrixWorld()
      const shadow = view === 'sun'
      for (const { vis } of [cpu, gpu]) {
        vis.cameras(eye, eye, false)
        vis.prepare(shadow ? sun : eye, shadow ? 3 : 0)
      }
      const encoder = device.createCommandEncoder()
      const pass = encoder.beginComputePass()
      gpu.batches.compact(gpu.meshes.filter(m => m.visible), () => pass)
      pass.end()
      function copy(name) {
        const source = buffers.get(name)
        const stage = device.createBuffer({
          size: source.size, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
        })
        encoder.copyBufferToBuffer(source, 0, stage, 0, stage.size)
        return stage
      }
      const visible = copy('Visible instances'), draws = !shadow && copy('Forest draws')
      device.queue.submit([encoder.finish()])
      await visible.mapAsync(GPUMapMode.READ)
      if (draws) await draws.mapAsync(GPUMapMode.READ)
      const ids = new Float32Array(visible.getMappedRange())
      const commands = draws && new Uint32Array(draws.getMappedRange())
      let total = 0
      for (const [j, mesh] of cpu.meshes.entries()) {
        const { base, selection, size } = cpu.batches.get(mesh)
        if (commands && commands.slice(5 * j, 5 * j + 5).join() !== [36, mesh.count, 0, 0, 0].join())
          throw Error(view + ' unexpected indirect command ' + commands.slice(5 * j, 5 * j + 5))
        let n = 0
        for (let i = 0; i < size; i++) {
          if (!(selection[(i >>> 5) * 2 + 1] & (1 << (i & 31)))) continue
          if (ids[(base + n++) * 20 + 16] !== base + i + 1) throw Error(view + ' reordered ID ' + i)
        }
        total += n
      }
      if ((total === 0) !== (view === 'empty')) throw Error('Unexpected culling ' + view)
      counts.push([view, total])
      visible.destroy()
      if (draws) draws.destroy()
    }
    const error = await device.popErrorScope()
    if (error) throw Error(error.message)
    gpu.vis.dispose()
    cpu.vis.dispose()
    device.destroy()
    return { adapter: adapter.info.architecture, sizes, counts }
  })
  console.log(JSON.stringify(result))
} finally {
  await browser.close()
}
