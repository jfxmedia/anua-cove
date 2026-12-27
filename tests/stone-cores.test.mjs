import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { Matrix4, Ray, Triangle, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { stoneCore } from '../src/occlusion.js'

async function verify(id) {
  const bytes = await readFile('public/assets/' + id + '.glb')
  const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '')
  const g = scene.children[0].geometry
  // Match geometry.assets, including the two separate Float32 transforms.
  g.computeBoundingBox()
  const center = g.boundingBox.getCenter(new Vector3())
  const size = g.boundingBox.getSize(new Vector3())
  const k = 1 / Math.max(size.x, size.z)
  g.translate(-center.x, -g.boundingBox.min.y, -center.z).scale(k, k, k)
  g.computeBoundingBox()
  g.boundingBox.getCenter(center)

  // Weld UV seams by exact position. Some edges have multiple opposing pairs.
  const p = g.attributes.position
  const vertices = Array.from({ length: p.count }, (_, i) => new Vector3().fromBufferAttribute(p, i))
  const keys = vertices.map(v => v.toArray().join(','))
  const edges = new Map()
  const rays = [[1, 0.371, 0.143], [-0.227, 1, 0.583], [0.431, -0.179, 1]]
    .map(d => new Ray(center, new Vector3(...d).normalize()))
  const hits = rays.map(() => 0)
  const triangle = new Triangle(), point = new Vector3()
  const index = g.index.array
  let clearance = Infinity
  for (let i = 0; i < index.length; i += 3) {
    for (let j = 0; j < 3; j++) {
      const a = keys[index[i + j]], b = keys[index[i + (j + 1) % 3]]
      const edge = a < b ? a + ' ' + b : b + ' ' + a
      edges.set(edge, (edges.get(edge) || 0) + (a < b ? 1 : -1))
    }
    triangle.setFromPointsAndIndices(vertices, index[i], index[i + 1], index[i + 2])
    assert(triangle.getArea() > 0, id + ' degenerate triangle')
    clearance = Math.min(clearance, triangle.closestPointToPoint(center, point).distanceTo(center))
    const { a, b, c } = triangle
    for (let j = 0; j < rays.length; j++) {
      if (!rays[j].intersectTriangle(a, b, c, false, point)) continue
      const { x, y, z } = triangle.getBarycoord(point, point)
      assert(Math.min(x, y, z) > 1e-8, id + ' ambiguous ray through an edge')
      hits[j]++
    }
  }
  assert([...edges.values()].every(balance => balance === 0), id + ' open or misoriented mesh')
  assert(hits.every(count => count % 2 === 1), id + ' box center outside mesh')
  const scale = 10
  const matrix = new Matrix4().makeScale(scale, scale, scale)
  const core = stoneCore(id, g.boundingBox.clone().applyMatrix4(matrix), matrix)
  assert(clearance * scale > core.radius + 0.04, id + ' inner sphere reaches a triangle')
}

test('all stone cores fit inside the closed high and low scans', async () => {
  for (const id of ['tor', 'shard', 'granite', 'reef']) {
    await verify(id)
    await verify(id + '-lo')
  }
})
