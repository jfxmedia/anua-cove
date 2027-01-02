import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { PerspectiveCamera, Scene, Vector3 } from 'three'
import { detailClusters } from '../src/detail-clusters.js'
import { land } from '../src/coast.js'
import { fallsView } from '../src/jungle-creek.js'
import { mossShoots } from '../src/moss-shoots.js'
import { viewVolume } from '../src/visibility.js'

test('portrait Falls keeps both moss silhouettes, then adds leaves at Rock Foam', async (t) => {
  const bytes = await readFile('public/assets/moss-roots.bin')
  const moss = mossShoots(new Scene(), {}, async () => new Response(bytes))
  t.after(() => moss.dispose())
  // Renderer portrait lens and Walker relocation height at 50% internal scale.
  const aspect = 1079 / 1953
  const camera = new PerspectiveCamera(Math.min(91, 64 / aspect ** .47), aspect, .035, 200)
  const point = new Vector3()
  async function inspect([x, z, yaw, pitch]) {
    camera.position.set(x, land(x, z) + 1.62, z)
    camera.rotation.set(pitch, yaw, 0, 'YXZ')
    camera.updateMatrixWorld()
    const view = viewVolume(camera)
    moss.update(camera, view, 977)
    if (moss.ready) {
      await moss.ready
      moss.update(camera, view, 977)
    }
    // Selection allows tips to cross the frame. Ignore roots outside
    // the actual image, and don't count stems just starting their fade.
    function count(mesh, minPixels) {
      const { root, faceSeed } = mesh.geometry.attributes
      const forms = [0, 0]
      for (let i = 0; i < mesh.geometry.instanceCount; i++) {
        point.fromBufferAttribute(root, i)
        if (!view.containsPoint(point)) continue
        const depth = -point.applyMatrix4(camera.matrixWorldInverse).z
        const pixels = root.getW(i) * 977 * .5 * camera.projectionMatrix.elements[5] / depth
        if (pixels > minPixels) forms[Number(faceSeed.getW(i) >= 256)]++
      }
      return forms
    }
    return { stems: count(moss.stems, 3.3), leaves: count(moss.leaves, 13) }
  }
  const approach = await inspect(fallsView)
  assert(approach.stems.every(n => n > 25), 'both growth forms should survive across the pool')
  assert.deepEqual(approach.leaves, [0, 0])
  assert(moss.stems.geometry.instanceCount < 850, 'keep the distant tier sparse')
  const close = await inspect([12.7, 22, -Math.PI / 2, -.73])
  assert(close.leaves[0] + close.leaves[1] > 0, 'no in-frame leaves near the lower ledge')
  assert.deepEqual(await inspect(fallsView), approach)
})

test('cluster edges retain projecting tips but not offscreen neighbours', () => {
  const camera = new PerspectiveCamera(90, 1, .035, 200)
  camera.updateMatrixWorld()
  const items = [0, 1.015, 1.2].map(x => ({ point: new Vector3(x, 0, -1), size: .02 }))
  const visit = detailClusters(items, 1.7, 5)
  const drawn = []
  visit(camera, viewVolume(camera), 500, item => drawn.push(item))
  assert.deepEqual(drawn, items.slice(0, 2))
})
