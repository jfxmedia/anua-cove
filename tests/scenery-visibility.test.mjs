import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { sceneryVisibility, viewVolume, tileIndex, homeTerrainTile } from '../src/visibility.js'

test('offshore headlands tile without altering triangles or losing a newly visible silhouette', () => {
  // A broad island with many triangles on either side of the camera.
  // HEADLAND has no LOCAL_COLOR attribute and previously drew as one mesh.
  const geometry = new T.PlaneGeometry(192, 72, 160, 80).rotateX(-Math.PI / 2).translate(0, 1, -83)
  const source = geometry.index.array.slice()
  const mesh = new T.Mesh(geometry, new T.ShaderMaterial({ defines: { HEADLAND: 1 } }))
  mesh.layers.enable(2)
  const eye = new T.PerspectiveCamera(40, 0.58, 0.035, 425)
  const mirror = eye.clone()
  const vis = sceneryVisibility(mesh, new T.Vector3(0, 1, 0), true)
  assert.equal(mesh.isBatchedMesh, true)
  const read = () => {
    const draws = new Set()
    for (let i = 0; i < mesh._multiDrawCount; i++) {
      const start = mesh._multiDrawStarts[i] / geometry.index.array.BYTES_PER_ELEMENT
      const end = start + mesh._multiDrawCounts[i]
      for (let j = start; j < end; j += 3) {
        const key = geometry.index.array.subarray(j, j + 3).join(',')
        assert(!draws.has(key), 'triangle emitted twice')
        draws.add(key)
      }
    }
    return draws
  }
  vis.prepareAll(0)
  assert.equal(mesh._multiDrawCount, 1)
  assert.equal(geometry.drawRange.count, source.length)
  const all = read()
  for (let i = 0; i < source.length; i += 3) assert(all.has(source.subarray(i, i + 3).join(',')))
  const pos = geometry.attributes.position
  const p = new T.Vector3(), bounds = new T.Box3()
  let first
  for (const target of [[-80, 1, -90], [80, 1, -90], [-80, 1, -90]]) {
    eye.position.set(0, 2, 0)
    eye.lookAt(...target)
    eye.updateMatrixWorld()
    mirror.position.set(0, -2, 0)
    mirror.lookAt(...target)
    mirror.updateMatrixWorld()
    vis.cameras(eye, mirror)
    for (const [camera, layer] of [[eye, 0], [mirror, 2]]) {
      vis.prepare(camera, layer)
      const drawn = read(), frustum = viewVolume(camera)
      assert(drawn.size > 0 && drawn.size < all.size * 0.45, 'visible spans should reject the unobserved sides')
      // Verify all original triangles whose own bounds could intersect the
      // frustum are present (tile tests are deliberately conservative).
      for (let i = 0; i < source.length; i += 3) {
        bounds.makeEmpty()
        for (let j = i; j < i + 3; j++) bounds.expandByPoint(p.fromBufferAttribute(pos, source[j]))
        if (frustum.intersectsBox(bounds)) assert(drawn.has(source.subarray(i, i + 3).join(',')))
      }
      if (layer === 0 && target[0] < 0) {
        if (first) assert.deepEqual(drawn, first)
        else first = drawn
      }
    }
  }
  vis.prepareAll(0)
  assert.deepEqual(read(), all)
  vis.dispose()
})

test('mixed-density survey tiles conservatively bound triangles at both bin sizes and their seam', () => {
  const geo = new T.PlaneGeometry(80, 60, 240, 180).rotateX(-Math.PI / 2)
  const source = geo.index.array.slice(), pos = geo.attributes.position
  const mesh = new T.Mesh(geo)
  const mixed = tileIndex(geo, 2.6, undefined, mesh, Infinity, null, true, homeTerrainTile)
  const eye = new T.PerspectiveCamera(50, 0.58, 0.035, 100)
  const point = new T.Vector3(), bounds = new T.Box3()
  const read = () => {
    const kept = new Set()
    for (let i=0; i<mesh._multiDrawCount; i++) {
      const first = mesh._multiDrawStarts[i] / geo.index.array.BYTES_PER_ELEMENT
      for (let j=first; j<first+mesh._multiDrawCounts[i]; j+=3)
        kept.add(geo.index.array.subarray(j,j+3).join(','))
    }
    return kept
  }
  for (const position of [[16, 2, 15], [18, 2, -12], [-17, 2, 20], [0, 5, 0]]) {
    eye.position.set(...position)
    eye.lookAt(0, 0, 0)
    eye.updateMatrixWorld()
    const frustum = viewVolume(eye)
    mixed.select(frustum)
    const drawn = read()
    assert(drawn.size > 0 && drawn.size < source.length/3)
    for (let j=0; j<source.length; j+=3) {
      bounds.makeEmpty()
      for (let k=j; k<j+3; k++) bounds.expandByPoint(point.fromBufferAttribute(pos,source[k]))
      if (frustum.intersectsBox(bounds))
        assert(drawn.has(source.subarray(j,j+3).join(',')), 'triangle straddles the bin seam')
    }
  }
  mixed.select(null)
  assert.equal(geo.drawRange.count,source.length)
  assert.equal(read().size,source.length/3)
})
