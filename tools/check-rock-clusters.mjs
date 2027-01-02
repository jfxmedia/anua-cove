import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'

// Run the production selector without the game's timing or streaming races.
// Only the test waits for feedback. These are geometry counts, not timings.
export async function checkRockClusters(page) {
  const bundle = await build({
    stdin: {
      contents: `export { tufaGeometry } from './src/falls-geology.js'
                 export { rockHierarchy, rockPageWriter, pageIndices } from './src/rock-pages.js'
                 export { tileIndex } from './src/visibility.js'
                 export { springClusters } from './gpu/rock-clusters.js'
                 export { PerspectiveCamera, Frustum, Matrix4 } from 'three'`,
      resolveDir: fileURLToPath(new URL('../', import.meta.url)),
    },
    bundle: true, globalName: 'rockProbe', write: false,
  })
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
  const result = await page.evaluate(async () => {
    const { tufaGeometry, tileIndex, springClusters, PerspectiveCamera, Matrix4, Frustum } = window.rockProbe
    const adapter = await navigator.gpu.requestAdapter()
    const device = await adapter.requestDevice()
    device.pushErrorScope('validation')
    const strips = [], geometry = tufaGeometry(strips)
    const mesh = { geometry, material: { depthWrite: true, depthTest: true } }
    const rock = { mesh, attributes: geometry.attributes, strips, source: geometry.index.array }
    const reserved = new Map(), streams = new Map()
    // Only this isolated probe can copy out the gathered index buffer.
    const probe = new Proxy(device, {
      get(target, key) {
        if (key === 'createBuffer') return descriptor => {
          if (descriptor.usage & GPUBufferUsage.INDEX) descriptor.usage |= GPUBufferUsage.COPY_SRC
          return device.createBuffer(descriptor)
        }
        const value = target[key]
        return typeof value === 'function' ? value.bind(target) : value
      },
    })
    const selector = springClusters(probe, rock, reserved, a => streams.get(a))
    const { rockHierarchy, rockPageWriter, pageIndices } = window.rockProbe
    const tree = rockHierarchy(rock), write = rockPageWriter(tree)
    async function checkGather() {
      let output, args
      selector.draw({
        setIndexBuffer(buffer, type) {
          if (type !== 'uint16') throw Error('Unexpected index format')
          output = buffer
        },
        drawIndexedIndirect(buffer) { args = buffer },
      })
      const copy = device.createBuffer({
        size: args.size + output.size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
      })
      const commands = device.createCommandEncoder()
      commands.copyBufferToBuffer(args, 0, copy, 0, args.size)
      commands.copyBufferToBuffer(output, 0, copy, args.size, output.size)
      device.queue.submit([commands.finish()])
      await copy.mapAsync(GPUMapMode.READ)
      const bytes = copy.getMappedRange()
      const draw = new Uint32Array(bytes, 0, args.size/4)
      const actual = new Uint16Array(bytes, args.size)
      const n = tree.clusters.length, data = draw.subarray(draw.length - 4*n)
      let count = 0
      for (let i = 0; i < n; i++) {
        const length = data[n+i]
        if (!length) continue
        const src = data[2*n+i], dst = data[3*n+i], c = tree.clusters[i]
        let wanted
        if (src === c.start) wanted = tree.indices.subarray(c.start, c.start+c.count)
        else if (c.coarse && src === tree.indices.length+c.coarse.start)
          wanted = tree.coarse.subarray(c.coarse.start, c.coarse.start+c.coarse.count)
        else {
          const slot = (src-tree.indices.length-tree.coarse.length)/pageIndices
          if (!Number.isInteger(slot) || slot < 0 || slot >= 96) throw Error('Invalid page slot')
          const fine = write(c,slot)
          wanted = fine.indices.subarray(0,fine.count)
        }
        if (wanted.length !== length || dst+length > draw[0] || dst%2 || length%2)
          throw Error('Bad packed draw span')
        for (let j = 0; j < length; j++)
          if (actual[dst+j] !== wanted[j]) throw Error('Wrong index in patch ' + i)
        count += length
      }
      if (count !== draw[0] || draw[1] !== 1) throw Error('Invalid indirect command')
      copy.unmap()
      copy.destroy()
    }
    const reference = tileIndex(geometry.clone(), 1.85, b => b, {})
    const camera = new PerspectiveCamera(65, 9/16, .035, 500)
    for (const [attr, extra] of reserved)
      streams.set(attr, device.createBuffer({
        size: (attr.count + extra)*attr.itemSize*4, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.VERTEX,
      }))
    async function pose(x, y, z, tx, ty, tz, frames, height = 977) {
      camera.position.set(x,y,z)
      camera.lookAt(tx,ty,tz)
      camera.updateMatrixWorld()
      const view = new Frustum().setFromProjectionMatrix(
        new Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
      for (let i = 0; i < frames; i++) {
        const commands = device.createCommandEncoder()
        let pass
        if (!selector.prepare(camera, view, height, () => (pass = commands.beginComputePass())))
          throw Error((await device.popErrorScope())?.message || 'Missing spring cluster pass')
        pass.end()
        selector.feedback(commands)
        device.queue.submit([commands.finish()])
        selector.submitted()
        await selector.pending
      }
      await checkGather()
      return { ...selector.stats, tiled: reference.select(view, 0).drawRange.count/3 }
    }
    try {
      await selector.ready
      const pool = await pose(10.5,1.25,20.8,14.5,1.4,22,1)
      const cold = await pose(13.7,1.62,21.4,14.6,1.5,21.5,3)
      const near = await pose(13.7,1.62,21.4,14.6,1.5,21.5,18)
      const away = await pose(10.5,1.25,20.8,0,1,20,3)
      const right = await pose(13.7,1.6,22.8,14.6,1.45,22.7,21)
      const back = await pose(13.7,1.62,21.4,14.6,1.5,21.5,4)
      const settled = await pose(13.7,1.62,21.4,14.6,1.5,21.5,8)
      const crest = await pose(14.9,2.76,22.1,14.6,1.5,22.0,21)
      const small = await pose(10.5,1.25,20.8,14.5,1.4,22,6,480)
      const full = await pose(10.5,1.25,20.8,14.5,1.4,22,6,1920)
      const error = await device.popErrorScope()
      if (error) throw Error(error.message)
      return { pool, cold, near, away, right, back, settled, crest, small, full }
    } finally {
      selector.dispose()
      device.destroy()
    }
  })
  const { pool, cold, near, away, right, back, settled, crest, small, full } = result
  console.log('Spring rock clusters', pool.triangles, 'pool,', near.triangles, 'close,',
    back.uploaded-right.uploaded, 'return uploads,', crest.evicted, 'crest evictions')
  assert(pool.hidden > 0 && pool.triangles > 0 && pool.triangles < pool.tiled)
  assert(cold.triangles > 0 && near.refined > 0 && near.triangles > cold.triangles && near.triangles < near.tiled)
  assert.equal(away.outside, away.clusters)
  assert.equal(away.triangles, 0)
  assert(pool.simplified > 200)
  assert(right.uploaded > near.uploaded && right.refined > 0)
  assert.equal(right.evicted, 0)
  assert.equal(back.uploaded, right.uploaded)
  assert.equal(back.refined, near.refined)
  assert.deepEqual(settled, back)
  assert(crest.evicted > 0 && crest.refined > 0 && crest.refined <= 48)
  assert(small.simplified > full.simplified && small.triangles < full.triangles)
  assert.equal(back.triangles, near.triangles)
}
