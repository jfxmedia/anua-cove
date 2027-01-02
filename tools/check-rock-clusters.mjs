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
    async function checkGather(focal) {
      let output, args, saved = 0, distant = 0
      const end = tree.indices.length + tree.coarse.length
      const lens = camera.projectionMatrix.elements
      const corner = Math.hypot(1,(1+Math.abs(lens[8]))/lens[0],(1+Math.abs(lens[9]))/lens[5])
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
      const visible = []
      let count = 0
      for (let i = 0; i < n; i++) {
        const length = data[n+i]
        if (!length) continue
        visible.push(i)
        const src = data[2*n+i], dst = data[3*n+i], c = tree.clusters[i]
        let wanted
        if (src === c.start) wanted = tree.indices.subarray(c.start, c.start+c.count)
        else if (src < end + tree.distant.length) {
          const far = src >= end
          const cut = far ? c.distant : c.coarse
          const array = far ? tree.distant : tree.coarse
          if (!cut || src !== (far ? end : tree.indices.length) + cut.start)
            throw Error('Incorrect reduced offset for patch ' + i)
          if (far) distant++
          wanted = array.subarray(cut.start,cut.start+cut.count)
          saved += (c.count-length)/3
          // Check the actual cut independently, using all eight camera-space
          // corners instead of the GPU's centre/radius projection.
          const closest = -c.box.clone().applyMatrix4(camera.matrixWorldInverse).max.z
          const pixels = cut.error * focal * (far ? corner/.999 : 1) / closest
          if (closest < (far ? 3.99999 : 1.59999) || pixels > .49001) throw Error('Over-budget patch ' + i)
        } else {
          const slot = (src-end-tree.distant.length)/pageIndices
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
      return { saved, distant, visible, actual: count/3 }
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
        pass?.end()
        selector.feedback(commands)
        device.queue.submit([commands.finish()])
        selector.submitted()
        await selector.pending
      }
      const counts = await checkGather(height * camera.projectionMatrix.elements[5] / 2)
      return { ...selector.stats, ...counts, tiled: reference.select(view, 0).drawRange.count/3 }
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
      // Use the game lens, not the narrower historical probe, for the
      // orientation change. Hold the eye fixed through both projections.
      async function mobile(width, height) {
        camera.aspect = width/height
        camera.fov = camera.aspect < 1 ? Math.min(91,64/camera.aspect**.47) : 64
        camera.updateProjectionMatrix()
        return pose(10.5,1.25,20.8,14.5,1.4,20.3,6,height)
      }
      const portrait = await mobile(540,977)
      const wide = await mobile(977,540)
      const still = await mobile(977,540)
      const restore = await mobile(540,977)
      // Sub-threshold movement and projection jitter must invalidate
      // GPU work even when the slower feedback loop needs no new sample.
      camera.projectionMatrix.elements[8] += .001
      const jitter = await pose(10.5,1.25,20.8,14.5,1.4,20.3,1)
      const shifted = await pose(10.501,1.25,20.8,14.501,1.4,20.3,1)
      camera.updateProjectionMatrix()
      const far = await pose(0,1,22,14.5,1.4,22,6)
      geometry.setDrawRange(0, 36000)
      if (selector.prepare(camera, null, 977, () => { throw Error('Expected tile fallback') }))
        throw Error('Incorrect distant selector')
      const error = await device.popErrorScope()
      if (error) throw Error(error.message)
      return { pool, cold, near, away, right, back, settled, crest, small, full, portrait, wide, still, restore, jitter, shifted, far }
    } finally {
      selector.dispose()
      device.destroy()
    }
  })
  const { pool, cold, near, away, right, back, settled, crest, small, full, portrait, wide, still, restore, jitter, shifted, far } = result
  console.log('Spring rock clusters', pool.triangles, 'pool,', near.triangles, 'close,',
    back.uploaded-right.uploaded, 'return uploads,', crest.evicted, 'crest evictions,',
    far.actual, 'distant vs', far.tiled, 'tiled')
  assert(pool.hidden > 0 && pool.triangles > 0 && pool.triangles < pool.tiled)
  assert(cold.triangles > 0 && near.refined > 0 && near.triangles > cold.triangles && near.triangles < near.tiled)
  assert.equal(away.outside, away.clusters)
  assert.equal(away.triangles, 0)
  assert(pool.simplified > 200)
  assert(right.uploaded > near.uploaded && right.refined > 0)
  assert.equal(right.evicted, 0)
  assert.equal(back.uploaded, right.uploaded)
  assert.equal(back.refined, near.refined)
  const stable = ({ selections, reused, ...rest }) => rest
  assert.deepEqual(stable(settled), stable(back))
  assert.deepEqual(stable(wide), stable(still))
  assert.equal(still.selections, wide.selections)
  assert.equal(still.reused, wide.reused+6)
  assert(restore.selections > still.selections && wide.selections > portrait.selections)
  assert(far.distant > 0 && far.actual < far.tiled && far.saved > 7700)
  // Hysteresis can retain a different resolution, but never change coverage.
  assert.deepEqual(restore.visible, portrait.visible)
  assert(wide.visible.length > portrait.visible.length)

  assert.equal(jitter.selections, restore.selections+1)
  assert.equal(shifted.selections, jitter.selections+1)
  for (const p of [portrait,wide,restore]) {
    assert(p.actual > 0 && p.actual === p.triangles && p.actual < p.tiled)
    assert(p.saved > 0)
  }
  assert(crest.evicted > 0 && crest.refined > 0 && crest.refined <= 48)
  assert(small.simplified > full.simplified && small.triangles < full.triangles)
  assert.equal(back.triangles, near.triangles)
}
