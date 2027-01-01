import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { prepareRock, rockShape } from '../src/rock-shape.js'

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

// The previous per-triangle Ray path is the numerical oracle. The
// specialization must keep its result, not simply be close enough to
// look correct, because foot contacts also choose subsequent routes.
function legacyProbes(geometry) {
  if (!geometry.boundingBox) geometry.computeBoundingBox()
  const p = geometry.attributes.position, index = geometry.index?.array
  const { min, max } = geometry.boundingBox
  const xyz = p.isInterleavedBufferAttribute || p.normalized ? new Float32Array(p.count * 3) : p.array
  const a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3(), hit = new T.Vector3()
  if (xyz !== p.array) for (let i = 0; i < p.count; i++) a.fromBufferAttribute(p, i).toArray(xyz, 3 * i)
  const ray = new T.Ray()
  function cast(x, y, z, dx, dy, dz) {
    ray.origin.set(x, y, z)
    ray.direction.set(dx, dy, dz)
    let nearest = Infinity
    for (let i = 0; i < (index?.length ?? p.count); i += 3) {
      a.fromArray(xyz, 3 * (index ? index[i] : i))
      b.fromArray(xyz, 3 * (index ? index[i + 1] : i + 1))
      c.fromArray(xyz, 3 * (index ? index[i + 2] : i + 2))
      if (!dy) {
        const sa = (a.x - x) * dz - (a.z - z) * dx
        const sb = (b.x - x) * dz - (b.z - z) * dx
        if (sa * sb > 0 && sa * ((c.x - x) * dz - (c.z - z) * dx) > 0) continue
      }
      if (ray.intersectTriangle(a, b, c, false, hit))
        nearest = Math.min(nearest, hit.sub(ray.origin).dot(ray.direction))
    }
    return nearest
  }
  return {
    height(x, z) {
      if (x < min.x || x > max.x || z < min.z || z > max.z) return -Infinity
      return max.y + 1 - cast(x, max.y + 1, z, 0, -1, 0)
    },
    face(x, z, dx, dz, y) { return cast(x, y, z, dx, 0, dz) },
  }
}

test('axis-specialized probes equal the old watertight rays bit for bit', async () => {
  const box = new T.BoxGeometry(1.4, 1.2, 1.3).rotateY(0.43).rotateX(-0.22)
  const pos = box.attributes.position
  const interleaved = new Float32Array(pos.count * 4)
  const normalized = new Int16Array(pos.count * 3)
  for (let i = 0; i < pos.count; i++) {
    interleaved.set([pos.getX(i), pos.getY(i), pos.getZ(i)], i * 4)
    normalized.set([pos.getX(i), pos.getY(i), pos.getZ(i)].map(v => Math.round(v / 2 * 32767)), i * 3)
  }
  const packed = new T.BufferGeometry().setIndex(box.index.clone())
    .setAttribute('position', new T.InterleavedBufferAttribute(new T.InterleavedBuffer(interleaved, 4), 3, 0))
  const short = new T.BufferGeometry().setIndex(box.index.clone())
    .setAttribute('position', new T.BufferAttribute(normalized, 3, true))
  const bytes = await readFile('public/assets/granite-lo.glb')
  const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '')
  const scan = scene.children[0].geometry
  for (const g of [box, box.toNonIndexed(), packed, short, scan]) {
    const exact = prepareRock(g), old = legacyProbes(g)
    const { min, max } = g.boundingBox
    const points = []
    const p = g.attributes.position
    for (let i = 0; i < p.count; i += Math.max(1, Math.ceil(p.count / 32))) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i)
      points.push([x, y, z], [x + 1e-9, y, z], [x, y, z - 1e-9])
    }
    for (let i = 0; i < 48; i++) {
      const t = (i + 0.5) / 48
      points.push([min.x + (max.x - min.x) * t, min.y + (max.y - min.y) * t,
        min.z + (max.z - min.z) * ((i * 19 % 48 + 0.5) / 48)])
    }
    for (const [x, y, z] of points) {
      assert.equal(exact.height(x, z), old.height(x, z))
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [0, 0], [0.6, 0.8], [-0.8, 0.6], [-0.6, -0.8], [0.8, -0.6]])
        assert.equal(exact.face(x, z, dx, dz, y), old.face(x, z, dx, dz, y))
    }
  }
})
