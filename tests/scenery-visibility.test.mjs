import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { sceneryVisibility, viewVolume, tileIndex, homeTerrainTile } from '../src/visibility.js'

test('scenery box tests match Three at the eye, reflection and inset sun boundaries', () => {
  const vis = sceneryVisibility(new T.Scene(), new T.Vector3(0, 1, 0))
  const eye = new T.PerspectiveCamera(73, 0.55, 0.035, 425)
  const mirror = eye.clone(), sun = new T.OrthographicCamera(-20, 20, 20, -20, 0.4, 79)
  eye.position.set(510, 14, -8)
  mirror.position.set(510, -14, -8)
  sun.position.set(490, 41, 10)
  for (const camera of [eye, mirror, sun]) {
    camera.lookAt(498, 2, -34)
    camera.updateMatrixWorld()
  }
  vis.cameras(eye, mirror)
  for (const [camera, layer] of [[eye, 0], [mirror, 2], [sun, 1], [sun, 3]]) {
    const view = vis.prepare(camera, layer, 1.75)
    const expected = viewVolume(camera)
    if (layer === 3) for (let i = 0; i < 4; i++) expected.planes[i].constant -= 1.75
    const centre = new T.Vector3(0, 0, -12).applyMatrix4(camera.matrixWorld)
    const size = new T.Vector3(2, 4, 1)
    for (const plane of expected.planes) {
      const edge = plane.projectPoint(centre, new T.Vector3())
      for (const delta of [-1e-8, 0, 1e-8]) {
        const p = edge.clone().addScaledVector(plane.normal, delta)
        const box = new T.Box3(p.clone(), p.clone())
        assert.equal(view.intersectsBox(box), expected.intersectsBox(box))
        box.setFromCenterAndSize(p, size)
        assert.equal(view.intersectsBox(box), expected.intersectsBox(box))
      }
    }
  }
  vis.dispose()
})

test('anchored foliage keeps tangent boxes at the reflection and main range limits', () => {
  const g = new T.BoxGeometry(2, 2, 2)
  g.computeBoundingBox()
  const anchor = new T.Vector3(-4, 1, -18)
  const offsets = [[0, 0], [7, 0], [7.001, 0], [-7, 9], [-7, 9.001], [-11, 0], [0, -11]]
  const plants = new T.InstancedMesh(g, new T.ShaderMaterial({ name: 'fern', defines: { RANGE_FADE: 1 } }), offsets.length)
  plants.userData.foliageRange = 10
  plants.layers.enable(2)
  const boxes = offsets.map(([x, z], i) => {
    const matrix = new T.Matrix4().makeTranslation(anchor.x + x, anchor.y, anchor.z + z)
    plants.setMatrixAt(i, matrix)
    plants.setColorAt(i, new T.Color())
    plants.getMatrixAt(i, matrix)
    return g.boundingBox.clone().applyMatrix4(matrix)
  })
  const mask = new Uint32Array(2)
  const vis = sceneryVisibility(plants, new T.Vector3(0, 1, 0), true, {
    register: () => mask, dispose() {},
  })
  const camera = new T.OrthographicCamera(-20, 20, 20, -20, 0.1, 40)
  for (const reduced of [true, false, true]) {
    vis.cameras(camera, camera, true, null, anchor, reduced)
    for (const layer of [2, 0]) {
      vis.prepare(camera, layer)
      const sphere = new T.Sphere(anchor, reduced && layer === 2 ? 6 : 10)
      boxes.forEach((box, i) => assert.equal(!!(mask[1] & (1 << i)), sphere.intersectsBox(box)))
    }
  }
  vis.dispose()
})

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

test('palm spans preserve gusting tips, mirror-only crowns and offscreen shadow casters', () => {
  const geometry = new T.BufferGeometry(), positions = [], breeze = []
  // Eight bands in the same XZ bin. Only the last corner of band 1
  // can enter the eye in a gust, and the reflected lens sees band 2.
  const triangles = 256
  for (const y of [0, 0.83, 3, 5, 7, 9, 11, 13]) {
    for (let i = 0; i < triangles; i++) {
      positions.push(0, y + 0.1, -6, 0.1, y + 0.1, -6, 0, y, -6)
      breeze.push(0, 0, i === triangles - 1 ? 1.16 : 0)
    }
  }
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('breeze', new T.Float32BufferAttribute(breeze, 1))
  const source = Array.from({ length: breeze.length }, (_, i) => i)
  geometry.setIndex(source)
  const defines = { LOCAL_COLOR: 1, FOLIAGE: 1, FROND: 1 }
  const palm = new T.Mesh(geometry, new T.ShaderMaterial({ defines }))
  palm.layers.enable(2)
  palm.layers.enable(3)
  const eye = new T.OrthographicCamera(-1, 1, 0.5, -0.5, 0.1, 20)
  const mirror = eye.clone(), sun = new T.OrthographicCamera(-20, 20, 20, -20, 0.1, 30)
  mirror.position.y = 3
  mirror.updateMatrixWorld()
  const light = new T.Vector3(1, 0, 0)
  const vis = sceneryVisibility(palm, light, true)
  const band = triangles * 3
  function check(first, bands) {
    assert.equal(palm._multiDrawCount, 1)
    assert.equal(palm._multiDrawStarts[0], first * band * geometry.index.array.BYTES_PER_ELEMENT)
    assert.equal(palm._multiDrawCounts[0], bands * band)
  }
  vis.cameras(eye, mirror)
  vis.prepare(eye, 0)
  check(0, 2)
  vis.prepare(mirror, 2)
  check(2, 1)
  vis.prepare(sun, 3)
  check(0, 3)
  vis.cameras(eye, mirror, false)
  vis.prepare(sun, 3)
  check(0, 2)
  light.set(0, 1, 0)
  vis.prepare(sun, 3)
  check(0, 8)
  vis.prepareAll(0)
  check(0, 8)
  assert.deepEqual(Array.from(geometry.index.array), source)
  vis.dispose()
})

test('the edge of a banana leaf survives its strongest flutter and a remote hinge sweep', () => {
  const geometry = new T.PlaneGeometry(0.08, 0.08, 24, 24).translate(1.15, 0, -6)
  const n = geometry.attributes.position.count
  const hinges = new Float32Array(4 * n)
  for (let i = 0; i < n; i++) hinges.set([3.5, 0, -6, 1], 4 * i)
  geometry.setAttribute('hinge', new T.BufferAttribute(hinges, 4))
  geometry.setAttribute('breeze', new T.BufferAttribute(new Float32Array(n).fill(1.74), 1))
  const defines = { LOCAL_COLOR: 1, FOLIAGE: 1, FLEX: 1, MUSA: 1 }
  const plant = new T.Mesh(geometry, new T.ShaderMaterial({ defines }))
  const eye = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 20)
  const vis = sceneryVisibility(plant, new T.Vector3(0, 1, 0), true)
  function draw(x, active) {
    eye.position.x = x
    eye.updateMatrixWorld()
    vis.cameras(eye, eye, false, active)
    vis.prepare(eye, 0)
    return plant.visible
  }
  assert(draw(0))
  assert(!draw(-0.04))
  assert(draw(-0.04, new Set([{ pivot: new T.Vector3(3.5, 0, -6) }])))
  assert(!draw(-0.04))
  vis.dispose()
})

test('a rotated plant drops empty corners but keeps its contact arc and original ID', () => {
  const geometry = new T.BoxGeometry(0.1, 0.5, 3).rotateY(Math.PI / 4)
  const defines = { FOLIAGE: 1, SOFT: 1, RANGE_FADE: 1 }
  const plants = new T.InstancedMesh(geometry, new T.ShaderMaterial({ defines }), 2)
  const pivot = new T.Vector3(1.45, 0, -6)
  for (let i = 0; i < 2; i++) {
    const transform = new T.Matrix4().makeRotationY(-Math.PI / 4)
    transform.setPosition(i ? 0 : pivot.x, 0, -6)
    plants.setMatrixAt(i, transform)
    plants.setColorAt(i, new T.Color())
  }
  const source = plants.instanceMatrix.array.slice()
  const mask = new Uint32Array(2)
  const eye = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 20)
  const vis = sceneryVisibility(plants, new T.Vector3(0, 1, 0), true, {
    register: () => mask,
    dispose() {},
  })
  function draw(active) {
    vis.cameras(eye, eye, false, active)
    vis.prepare(eye, 0)
    return mask[1]
  }
  assert.equal(draw(), 0b10)
  assert.equal(draw(new Set([{ pivot }])), 0b11)
  assert.equal(draw(), 0b10)
  eye.position.x = 0.5
  eye.updateMatrixWorld()
  assert.equal(draw(), 0b11)
  assert.deepEqual(plants.instanceMatrix.array, source)
  vis.dispose()
})

test('tilted, stretched trees retain every instance reaching the lens', () => {
  const geometry = new T.ConeGeometry(1.3, 6, 9)
  const camera = new T.OrthographicCamera(-1, 1, 2, -2, 0.1, 15)
  const p = geometry.attributes.position, point = new T.Vector3(), transform = new T.Matrix4()
  for (const defines of [{ WOOD: 1 }, { FOLIAGE: 1, COMPOUND: 1 }]) {
    const trees = new T.InstancedMesh(geometry, new T.ShaderMaterial({ defines }), 64)
    const mask = new Uint32Array(4)
    for (let i = 0; i < trees.count; i++) {
      transform.makeRotationFromEuler(new T.Euler(0.18, i * 0.29, -0.41))
      transform.scale(new T.Vector3(0.45, 1.6, 1.25)).setPosition(i * 0.4 - 12, 0, -6)
      trees.setMatrixAt(i, transform)
      trees.setColorAt(i, new T.Color())
    }
    const vis = sceneryVisibility(trees, new T.Vector3(0, 1, 0), true, {
      register: () => mask,
      dispose() {},
    })
    for (const x of [-10, 1, 9, -10]) {
      camera.position.x = x
      camera.updateMatrixWorld()
      vis.cameras(camera, camera, false)
      const view = vis.prepare(camera, 0)
      assert(trees.count > 0 && trees.count < 64)
      for (let i = 0; i < 64; i++) {
        if (mask[2 * (i >>> 5) + 1] & (1 << (i & 31))) continue
        trees.getMatrixAt(i, transform)
        for (let j = 0; j < p.count; j++)
          assert(!view.containsPoint(point.fromBufferAttribute(p, j).applyMatrix4(transform)))
      }
    }
    vis.dispose()
  }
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
      vis.prepare(camera, layer)
      verify(layer, viewVolume(camera))
    }
  }
  vis.prepareAll(2)
  verify(2, null)
  vis.prepareAll(0)
  verify(0, null)
  vis.dispose()
})

test('spatial forest masks keep original IDs across distant buckets, shadow sweeps and returning views', () => {
  const n = 791, geometry = new T.BoxGeometry(4, 13, 4)
  const material = new T.ShaderMaterial({ defines: { FOLIAGE: 1, RANGE_FADE: 1 } })
  const spatial = new T.InstancedMesh(geometry, material, n)
  const reference = new T.InstancedMesh(geometry, material, n)
  spatial.name = 'leaves-growth-1'
  const world = new T.Group(), transform = new T.Matrix4(), color = new T.Color()
  for (let i = 0; i < n; i++) {
    // Interleave distant cells, including negative coordinates and a partial word.
    transform.makeTranslation(((i * 37) % 331) - 170, 3 + i % 17, ((i * 23) % 309) - 180)
    for (const mesh of [spatial, reference]) {
      mesh.setMatrixAt(i, transform)
      mesh.setColorAt(i, color.setRGB(i / n, 0.3, 0.6))
      mesh.layers.enable(1)
      mesh.layers.enable(3)
      mesh.userData.foliageRange = 66
    }
  }
  world.add(spatial, reference)
  const masks = [new Uint32Array(Math.ceil(n / 32) * 2), new Uint32Array(Math.ceil(n / 32) * 2)]
  const vis = sceneryVisibility(world, new T.Vector3(0.3, 0.9, -0.2).normalize(), true, {
    register: mesh => masks[mesh === spatial ? 0 : 1], dispose() {},
  })
  const eye = new T.PerspectiveCamera(60, 0.58, 0.035, 425)
  const sun = new T.OrthographicCamera(-20, 20, 20, -20, 0.4, 79)
  const verify = () => {
    assert.deepEqual(masks[0], masks[1]); assert.equal(spatial.count, reference.count)
    assert.equal(spatial.visible, reference.visible)
  }
  vis.prepareAll(0); verify(); assert.equal(spatial.count, n)
  for (const [x, z] of [[-72, -108], [72, 108], [999, 999], [0, 0], [-72, -108]]) {
    eye.position.set(x, 4, z); eye.lookAt(x+12, 5, z-40); eye.updateMatrixWorld()
    sun.position.set(x+10, 39, z-8); sun.lookAt(x, 2, z); sun.updateMatrixWorld()
    vis.cameras(eye, eye, true)
    vis.prepare(eye, 0); verify()
    vis.prepare(sun, 1); verify()
    vis.prepare(sun, 3, 1.75); verify()
  }
  vis.prepareAll(3); verify(); assert.equal(spatial.count, n)
  vis.dispose()
})

test('scattered canopy cells reject offscreen cards without reordering any resident spans', () => {
  const geometry = new T.BufferGeometry(), positions = []
  for (let i = 0; i < 1024; i++) {
    // Adjacent source cards can be on opposite sides of the island.
    const id = (i * 397) % 1024, x = (id % 32) - 16, z = (id >>> 5) - 16
    const y = i % 9 === 0 ? -2 : 1
    positions.push(x, y, z, x + 1.4, y, z, x, y + 1, z + 0.25)
  }
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  geometry.setIndex(Array.from({ length: positions.length / 3 }, (_, i) => i))
  function setup(canopy) {
    const g = geometry.clone()
    const mesh = new T.Mesh(g, new T.ShaderMaterial({ defines: { CANOPY: canopy } }))
    const index = tileIndex(g, 1, undefined, mesh, Infinity, null, true)
    let checks = 0
    function region(x, z) {
      const area = new T.Box3(new T.Vector3(x, -3, z), new T.Vector3(x + 2, 3, z + 2))
      return { intersectsBox(b) { checks++; return area.intersectsBox(b) } }
    }
    return (layer, x, z, second) => {
      checks = 0
      index.select(x == null ? null : region(x, z), layer, second && region(...second))
      const n = mesh._multiDrawCount
      return {
        checks,
        spans: [g.drawRange.count, mesh._multiDrawStarts.slice(0, n), mesh._multiDrawCounts.slice(0, n)],
      }
    }
  }
  const previous = setup(false), spatial = setup(true)
  let before = 0, after = 0
  for (const pose of [
    [0], [0, -13, 9], [2, -13, 9], [0, 100, 100],
    [0, 11, -7, [-8, 12]], [2, 0, 0], [0, -13, 9], [0],
  ]) {
    const a = previous(...pose), b = spatial(...pose)
    assert.deepEqual(b.spans, a.spans)
    if (pose.length > 1) {
      before += a.checks
      after += b.checks
    }
  }
  assert(after < before / 2, 'narrow views should skip scattered offscreen cells')
})

test('canopy spans cross word boundaries and retain the live view, range anchor and mirror cutoff', () => {
  for (const length of [64, 65]) {
    const g = new T.BufferGeometry(), vertices = [], indices = [], tiles = []
    for (let i = 0; i < length; i++) {
      const x = (i * 5) % 8 - 4, z = -8 - (i >> 3), y = i % 7 === 0 ? -1 : 0
      const start = indices.length
      vertices.push(x, y, z, x + 0.5, y, z, x, y + 0.5, z)
      for (let j = 0; j < 16 + i % 3; j++) indices.push(i * 3, i * 3 + 1, i * 3 + 2)
      const box = new T.Box3(new T.Vector3(x, y, z), new T.Vector3(x + 0.5, y + 0.5, z))
      tiles.push({ box, start, count: indices.length - start })
    }
    g.setAttribute('position', new T.Float32BufferAttribute(vertices, 3))
    g.setIndex(new T.BufferAttribute(new Uint32Array(indices), 1))
    const mesh = new T.Mesh(g, new T.ShaderMaterial({ defines: { LOCAL_COLOR: 1, CANOPY: 1 } }))
    mesh.layers.enable(2)
    mesh.userData.tileSize = 1
    mesh.userData.minRange = 5
    const vis = sceneryVisibility(mesh, new T.Vector3(0, 1, 0), true)
    const eye = new T.OrthographicCamera(-6, 6, 2, -2, 0.1, 40)
    const mirror = eye.clone()
    const anchor = new T.Vector3()
    function check(camera, layer, filter = () => true) {
      const volume = viewVolume(camera)
      const expected = []
      for (const { box, start, count } of tiles) {
        if (!filter(box) || !volume.intersectsBox(box) || (layer === 2 && box.max.y < -0.046)) continue
        const far = box.getCenter(new T.Vector3())
        for (const axis of ['x', 'y', 'z']) far[axis] = far[axis] > anchor[axis] ? box.max[axis] : box.min[axis]
        if (far.distanceToSquared(anchor) <= 25) continue
        const last = expected.at(-1)
        if (last && last[0] + last[1] === start) last[1] += count
        else expected.push([start, count])
      }
      vis.prepare(camera, layer)
      const actual = Array.from({ length: mesh._multiDrawCount }, (_, i) =>
        [mesh._multiDrawStarts[i] / 4, mesh._multiDrawCounts[i]])
      assert.deepEqual(actual, expected)
      assert.equal(g.drawRange.count, expected.reduce((sum, run) => sum + run[1], 0))
    }
    for (const [x, z, yaw] of [[0, 0, 0], [0, -10, 0], [3, 0, 0.3], [0, 0, Math.PI], [0, 0, 0]]) {
      anchor.set(0, 0, z)
      eye.position.x = x
      eye.rotation.y = yaw
      mirror.rotation.y = -yaw
      eye.updateMatrixWorld()
      mirror.updateMatrixWorld()
      vis.cameras(eye, mirror, true, null, anchor)
      check(mirror, 2)
      check(eye, 0)
    }
    const filter = box => box.min.x < 2
    const lens = viewVolume(eye)
    vis.eye.intersectsBox = box => filter(box) && lens.intersectsBox(box)
    check(eye, 0, filter)
    vis.dispose()
  }
})

test('blade ranges refine only camera edges and retain flutter, contact and all caster indices', () => {
  const geometry = new T.BufferGeometry(), positions = [], hinges = [], breeze = []
  // All four bands share one tile. The third reaches the camera only
  // through flutter at the final vertex of the final triangle.
  const band = 512 * 3
  for (const x of [0.5, 1.5, 1.02, 1.55]) {
    for (let j = 0; j < band; j++) {
      positions.push(x, j % 3 * 0.01, -6)
      breeze.push(j === band - 1 ? 1 : 0)
      hinges.push(1.5, 0, -6, 1)
    }
  }
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('breeze', new T.Float32BufferAttribute(breeze, 1))
  geometry.setAttribute('hinge', new T.Float32BufferAttribute(hinges, 4))
  geometry.setIndex(Array.from(breeze.keys()))
  const defines = { LOCAL_COLOR: 1, FOLIAGE: 1, FLEX: 1, GRASS: 1 }
  const mesh = new T.Mesh(geometry, new T.ShaderMaterial({ defines }))
  mesh.layers.enable(2)
  mesh.layers.enable(3)
  const eye = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 20)
  const sun = new T.OrthographicCamera(-10, 10, 10, -10, 0.1, 20)
  const visibility = sceneryVisibility(mesh, new T.Vector3(0, 1, 0), true)
  const runs = () => Array.from({ length: mesh._multiDrawCount }, (_, i) => [
    mesh._multiDrawStarts[i] / geometry.index.array.BYTES_PER_ELEMENT, mesh._multiDrawCounts[i],
  ])
  const full = [[0, 4 * band]]
  visibility.cameras(eye, eye)
  visibility.prepare(eye, 0)
  assert.deepEqual(runs(), [[0, band], [2 * band, band]])
  visibility.prepare(eye, 2)
  assert.deepEqual(runs(), full)
  visibility.prepare(sun, 3)
  assert.deepEqual(runs(), full)
  visibility.cameras(eye, eye, false, new Set([{ pivot: new T.Vector3(1.5, 0, -6) }]))
  visibility.prepare(eye, 0)
  assert.deepEqual(runs(), full)
  for (const x of [0.8, -0.1, 0]) {
    eye.position.x = x
    eye.updateMatrixWorld()
    visibility.cameras(eye, eye)
    visibility.prepare(eye, 0)
    assert.deepEqual(runs(), x > 0 ? full : x < 0 ? [[0, band]] : [[0, band], [2 * band, band]])
  }
  visibility.prepareAll(0)
  assert.deepEqual(runs(), full)
  visibility.dispose()
})

test('a rigid chip crossing the range limit still refines only against the camera planes', () => {
  const geometry = new T.BufferGeometry(), positions = []
  const band = 128 * 3
  for (let i = 0; i < 8; i++)
    for (let j = 0; j < band; j++) positions.push(i === 1 ? 1.5 : 0.5, 0, i < 2 ? -19.9 : -20.1)
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  geometry.setIndex(Array.from({ length: 8 * band }, (_, i) => i))
  const mesh = new T.Mesh(geometry, new T.ShaderMaterial({
    name: 'chip', defines: { WOOD: 1, LOCAL_COLOR: 1 },
  }))
  const eye = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 40)
  const vis = sceneryVisibility(mesh, new T.Vector3(0, 1, 0), true)
  vis.cameras(eye, eye)
  vis.prepare(eye, 0)
  assert.equal(mesh._multiDrawCount, 2)
  assert.equal(geometry.drawRange.count, 7 * band)
  assert.equal(mesh._multiDrawCounts[1], 6 * band)
  vis.dispose()
})

test('interior mirror cells keep the waterline cutoff across adjacent selection words', () => {
  const points = [], expected = []
  for (let i = 0; i < 96; i++) {
    const x = i + .1
    // Entirely above water, entirely submerged, and mixed cells.
    const y = i < 30 || i === 32 || i === 63 || i >= 72 ? .08 : -.08
    points.push(x,y,0, x,y,.2, x+.2,y,0)
    if (y >= -.046) expected.push(i)
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(points, 3))
  g.setIndex(Array.from({ length: points.length / 3 }, (_, i) => i))
  const mesh = new T.Mesh(g, new T.ShaderMaterial({ defines: { HEADLAND: 1 } }))
  const tiles = tileIndex(g, 1, undefined, mesh, Infinity, null, true)
  const camera = new T.OrthographicCamera(-60, 60, 10, -10, .1, 100)
  camera.position.set(48, 0, 10)
  camera.updateMatrixWorld()
  const view = viewVolume(camera)
  for (const layer of [2, 0, 2]) {
    tiles.select(view, layer)
    const ids = []
    for (let i = 0; i < mesh._multiDrawCount; i++) {
      const start = mesh._multiDrawStarts[i] / g.index.array.BYTES_PER_ELEMENT
      for (let j = start; j < start + mesh._multiDrawCounts[i]; j += 3) ids.push(g.index.getX(j) / 3)
    }
    assert.deepEqual(ids, layer === 2 ? expected : Array.from({ length: 96 }, (_, i) => i))
  }
})
