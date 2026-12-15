import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { rockShape } from '../src/rock-shape.js'

test('vertical and horizontal probes agree with rotated and stretched rock scans', async () => {
  const loader = new GLTFLoader()
  const ray = new T.Raycaster()
  for (const id of ['tor', 'granite', 'shard', 'reef'].flatMap((name) => [name, name + '-lo'])) {
    const bytes = await readFile('public/assets/' + id + '.glb')
    const { scene } = await loader.parseAsync(Uint8Array.from(bytes).buffer, '')
    const g = scene.children[0].geometry
    g.computeBoundingBox()
    const center = g.boundingBox.getCenter(new T.Vector3())
    const box = g.boundingBox.getSize(new T.Vector3())
    const scale = 1 / Math.max(box.x, box.z)
    g.translate(-center.x, -g.boundingBox.min.y, -center.z).scale(scale, scale, scale)
    const mesh = new T.Mesh(g, new T.MeshBasicMaterial({ side: T.DoubleSide }))
    for (const [x, y, z, size, angle, ys] of [
      [3, -0.43, -1.7, 2.6, -1.23, 0.74],
      [-9, 3.2, 5.33, 4.18, 0.643, 1.5],
    ]) {
      mesh.position.set(x, y, z)
      mesh.scale.set(size, size * ys, size)
      mesh.rotation.y = angle
      mesh.updateMatrixWorld(true)
      const shape = rockShape(g, x, y, z, size, angle, ys)
      const bounds = new T.Box3().setFromObject(mesh)
      assert(
        bounds.min.distanceTo(shape.bounds.min) < 1e-6 && bounds.max.distanceTo(shape.bounds.max) < 1e-6,
      )
      let hits = 0
      for (let i = 0; i < 15; i++) {
        const dx = Math.cos(i * 2.13),
          dz = Math.sin(i * 2.13)
        const X = x + dx * i * 0.044 * size,
          Z = z + dz * i * 0.044 * size
        ray.ray.origin.set(X, bounds.max.y + 1, Z)
        ray.ray.direction.set(0, -1, 0)
        const top = ray.intersectObject(mesh, false)[0]?.point.y
        const sampled = shape.height(X, Z)
        assert(top == null ? sampled === -Infinity : Math.abs(top - sampled) < 1e-6, id + ' top ' + i)

        const Y = y + ((i + 0.5) / 15) * (bounds.max.y - y)
        const u = x - dx * size,
          v = z - dz * size
        ray.ray.origin.set(u, Y, v)
        ray.ray.direction.set(dx, 0, dz)
        const hit = ray.intersectObject(mesh, false)[0]?.distance
        const d = shape.face(u, v, dx, dz, Y)
        assert(hit == null ? d === Infinity : Math.abs(d - hit) < 1e-6, id + ' face ' + i)
        if (hit != null) {
          hits++
          assert.equal(shape.face(u, v, dx, dz, Y, d - 0.001), Infinity)
        }
      }
      assert(hits > 6)
    }
  }
})

test('parallel rays, inside starts, shared edges and out-of-range probes', () => {
  const shape = rockShape(new T.BoxGeometry(2, 2, 2), 0, 1, 0, 1, 0)
  assert.equal(shape.height(0, 0), 2)
  assert.equal(shape.height(1, 1), 2)
  assert.equal(shape.height(0, 1.01), -Infinity)
  assert.equal(shape.face(-3, 0, 1, 0, 1), 2)
  assert.equal(shape.face(0, 0, 0, 1, 1), 1)
  assert.equal(shape.face(2, 0, 0, 1, 1), Infinity)
  assert.equal(shape.face(0, 2, 0, -1, 2.1), Infinity)
})
