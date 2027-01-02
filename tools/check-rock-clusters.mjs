import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'

// Run the production selector without the game's timing or streaming races.
// Only the test waits for feedback. These are geometry counts, not timings.
export async function checkRockClusters(page) {
  const bundle = await build({
    stdin: {
      contents: `export { tufaGeometry } from './src/falls-geology.js'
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
    const selector = springClusters(device, rock, reserved, a => streams.get(a))
    const reference = tileIndex(geometry.clone(), 1.85, b => b, {})
    const camera = new PerspectiveCamera(65, 9/16, .035, 500)
    for (const [attr, extra] of reserved)
      streams.set(attr, device.createBuffer({
        size: (attr.count + extra)*attr.itemSize*4, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.VERTEX,
      }))
    async function pose(x, y, z, tx, ty, tz, frames) {
      camera.position.set(x,y,z)
      camera.lookAt(tx,ty,tz)
      camera.updateMatrixWorld()
      const view = new Frustum().setFromProjectionMatrix(
        new Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
      for (let i = 0; i < frames; i++) {
        const commands = device.createCommandEncoder()
        let pass
        if (!selector.prepare(camera, view, 977, () => (pass = commands.beginComputePass())))
          throw Error((await device.popErrorScope())?.message || 'Missing spring cluster pass')
        pass.end()
        selector.feedback(commands)
        device.queue.submit([commands.finish()])
        selector.submitted()
        await selector.pending
      }
      return { ...selector.stats, tiled: reference.select(view, 0).drawRange.count/3 }
    }
    try {
      await selector.ready
      const pool = await pose(10.5,1.25,20.8,14.5,1.4,22,1)
      const cold = await pose(13.7,1.62,21.4,14.6,1.5,21.5,3)
      const near = await pose(13.7,1.62,21.4,14.6,1.5,21.5,18)
      const away = await pose(10.5,1.25,20.8,0,1,20,3)
      const right = await pose(13.7,1.6,22.8,14.6,1.45,22.7,21)
      const back = await pose(13.7,1.62,21.4,14.6,1.5,21.5,21)
      const error = await device.popErrorScope()
      if (error) throw Error(error.message)
      return { pool, cold, near, away, right, back }
    } finally {
      selector.dispose()
      device.destroy()
    }
  })
  const { pool, cold, near, away, right, back } = result
  console.log('Spring rock clusters', pool, near, right.evicted, 'evictions')
  assert(pool.hidden > 0 && pool.triangles > 0 && pool.triangles < pool.tiled)
  assert(cold.triangles > 0 && near.refined > 0 && near.triangles > cold.triangles && near.triangles < near.tiled)
  assert.equal(away.outside, away.clusters)
  assert.equal(away.triangles, 0)
  assert(right.evicted > 0 && right.refined > 0)
  assert.equal(back.triangles, near.triangles)
}
