import test from 'node:test'
import assert from 'node:assert/strict'
import { Ray, Triangle, Vector3 } from 'three'
import { tufaGeometry } from '../src/falls-geology.js'
import { pageIndices, pageVertices, rockHierarchy, rockPageWriter } from '../src/rock-pages.js'
import { pageCache } from '../gpu/rock-clusters.js'
import { walkProfile, walkSummary } from '../src/telemetry.js'

const strips = []
const { attributes, index } = tufaGeometry(strips)
const source = index.array
const tree = rockHierarchy({ attributes, source, strips })
const p = attributes.position

test('the resident survey preserves every oriented contact triangle and its material attributes', () => {
  function triangles(values) {
    const out = []
    for (let i = 0; i < values.length; i += 3)
      out.push((values[i]*65536 + values[i+1])*65536 + values[i+2])
    return out.sort((a,b) => a-b)
  }
  assert(p.count < 65536)
  assert.deepEqual(triangles(tree.indices), triangles(source))
  const point = new Vector3()
  let cursor = 0
  for (const c of tree.clusters) {
    assert.equal(c.start, cursor)
    assert(c.count && c.count <= 384)
    for (let j = 0; j < c.count; j++)
      assert(c.box.containsPoint(point.fromBufferAttribute(p, tree.indices[cursor++])))
  }
  assert.equal(cursor, source.length)
})

function boundary(indices) {
  const edges = new Set()
  for (let i = 0; i < indices.length; i += 3) {
    for (let j = 0; j < 3; j++) {
      const a = indices[i+j], b = indices[i+(j+1)%3]
      if (!edges.delete(b*65536+a)) {
        assert(!edges.has(a*65536+b))
        edges.add(a*65536+b)
      }
    }
  }
  return edges
}

test('all detail slots retain identical edges, bounded deviations and valid attribute ranges', () => {
  const write = rockPageWriter(tree)
  const saved = source.slice()
  const point = new Vector3()
  let curved = 0, quiet = 0
  for (const c of tree.clusters) {
    if (!c.page) continue
    const { fields, offset, vertices, indices, count } = write(c, 47)
    assert(offset === p.count + 47*pageVertices && vertices <= pageVertices)
    assert(count === c.count + vertices*6 && count <= pageIndices)
    assert(c.error <= .00125)
    if (c.error > .001) curved++
    if (c.error < .0005) quiet++
    const root = tree.indices.subarray(c.start, c.start+c.count)
    const refined = indices.subarray(0,count)
    assert.deepEqual(boundary(root), boundary(refined))
    for (const i of refined) assert(i < p.count || (i >= offset && i < offset+vertices))
    for (const { attribute, data } of fields)
      assert(data.subarray(0,vertices*attribute.itemSize).every(Number.isFinite))
    const values = fields.find(f => f.name === 'position').data
    for (let i = 0; i < vertices; i++) {
      point.fromArray(values,i*3)
      assert(c.box.containsPoint(point))
      const k = (i+c.page.w)*6
      const mid = new Vector3().fromBufferAttribute(p,root[k])
        .lerp(new Vector3().fromBufferAttribute(p,root[k+2]),.5)
      assert(point.distanceTo(mid) <= c.error + .000002)
    }
  }
  assert(curved > 100 && quiet > 10)
  assert.deepEqual(source,saved)
})

test('every blocker is wholly inside its own capped block with room for the strongest relief', () => {
  const tri = new Triangle()
  const origin = new Vector3(), hit = new Vector3()
  const ray = new Ray(origin,new Vector3(-1,0,0))
  const closed = strips.filter(s => s.block)
  assert.equal(tree.cores.length, 3*closed.length)
  for (const [i,{ start, rows, cols }] of closed.entries()) {
    const cap = (cols-2)*3
    for (const { box } of tree.cores.slice(i*3, i*3+3)) {
      const expanded = box.clone().expandByScalar(.0013)
      box.getCenter(origin)
      origin.y += .000007
      origin.z += .000019
      let hits = 0
      for (let j = start-cap; j < start+rows*cols*6+cap; j+=3) {
        tri.a.fromBufferAttribute(p,source[j])
        tri.b.fromBufferAttribute(p,source[j+1])
        tri.c.fromBufferAttribute(p,source[j+2])
        assert(!expanded.intersectsTriangle(tri))
        if (ray.intersectTriangle(tri.a,tri.b,tri.c,false,hit)) hits++
      }
      assert.equal(hits,1)
    }
  }
})

test('bounded feedback cancels stale requests while retaining live pages', () => {
  const cache = pageCache(3)
  const writes = []
  function put(i,slot,old) { writes.push([i,slot,old]) }
  cache.request([1,3,5,7])
  assert.equal(cache.stream(put,1),1)
  assert.deepEqual(writes,[[3,2,undefined]])
  cache.request([5,0,0,4,3])
  assert.equal(cache.stream(put),2)
  assert.deepEqual([...cache.resident.keys()],[3,0,4])
  cache.request([5,2,0,6,0])
  assert.equal(cache.stream(put),1)
  assert.deepEqual(writes.at(-1),[1,0,4])
  cache.request([0,0,0,0,0])
  assert.equal(cache.stream(put),0)
  assert.equal(cache.resident.size,3)
  assert.equal(new Set(cache.resident.values()).size,3)
})

test('walk reports distinguish indirect rocks from directly counted triangles', () => {
  const sections = walkProfile([16], [{ at: 1, shoreMs: 0, triangles: 14, draws: 4, gpuRockDraws: 1 }])
  assert.match(walkSummary({ sections, frames: 1, fps: 62.5, mean: 16, p95: 16 }), /indirect spring rocks/)
})
