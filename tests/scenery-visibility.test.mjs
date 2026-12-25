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

test('instance hierarchy retains exact masks, prefixes and fallback compaction on returning views', () => {
  const n = 785, geometry = new T.BoxGeometry(0.5, 0.5, 0.5)
  geometry.computeBoundingBox()
  const material = new T.ShaderMaterial({ defines: {} })
  const resident = new T.InstancedMesh(geometry, material, n)
  const fallback = new T.InstancedMesh(geometry, material, n)
  const world = new T.Group(), transform = new T.Matrix4(), color = new T.Color()
  const source = []
  for (let i = 0; i < n; i++) {
    const chunk = i >>> 8, x = (chunk - 1.5) * 60 + (i % 16) * 0.5
    const z = -40 + ((i >>> 4) & 15) * 0.7
    transform.makeTranslation(x, i % 7 === 0 ? -2 : 2, z)
    source.push(transform.clone())
    for (const mesh of [resident, fallback]) {
      mesh.setMatrixAt(i, transform)
      mesh.setColorAt(i, color.setRGB(i / n, 0.3, 0.6))
      mesh.layers.enable(1)
      mesh.layers.enable(2)
    }
  }
  const masks = new Uint32Array(Math.ceil(n / 32) * 2)
  world.add(resident, fallback)
  const vis = sceneryVisibility(world, new T.Vector3(0, 1, 0), true, {
    register: mesh => mesh === resident ? masks : null,
    dispose() {},
  })
  const eye = new T.PerspectiveCamera(35, 0.65, 0.035, 180)
  const mirror = eye.clone()
  const box = new T.Box3()
  function verify(layer, frustum) {
    const expected = new Uint32Array(masks.length), survivors = []
    for (let i = 0; i < n; i++) {
      const word = (i >>> 5) * 2
      if ((i & 31) === 0) expected[word] = survivors.length
      box.copy(geometry.boundingBox).applyMatrix4(source[i])
      if ((layer === 2 && box.max.y < -0.046) || (frustum && !frustum.intersectsBox(box))) continue
      survivors.push(i)
      expected[word + 1] |= 1 << (i & 31)
    }
    assert.deepEqual(masks, expected)
    assert.equal(resident.count, survivors.length)
    assert.equal(fallback.count, survivors.length)
    assert.equal(resident.visible, survivors.length > 0)
    assert.equal(fallback.visible, survivors.length > 0)
    for (let i=0; i<survivors.length; i++) {
      fallback.getMatrixAt(i, transform)
      assert.deepEqual(transform.elements, Array.from(new Float32Array(source[survivors[i]].elements)))
      fallback.getColorAt(i, color)
      assert.equal(color.r, Math.fround(survivors[i] / n))
    }
  }
  vis.prepareAll(0)
  verify(0, null)
  for (const x of [-90, 90, 200, -30, -90]) {
    eye.position.set(x, 2, 0)
    eye.lookAt(x, 2, -40)
    mirror.position.set(x, -2, 0)
    mirror.lookAt(x, 2, -40)
    eye.updateMatrixWorld()
    mirror.updateMatrixWorld()
    vis.cameras(eye, mirror)
    for (const [camera, layer] of [[eye, 0], [mirror, 2], [eye, 1]]) {
      const f = vis.prepare(camera, layer)
      verify(layer, f)
    }
  }
  vis.prepareAll(2)
  verify(2, null)
  vis.prepareAll(0)
  verify(0, null)
  vis.dispose()
})
