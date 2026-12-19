import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { swellTest } from './swell-fixture.mjs'
import { Swash } from '../src/swash.js'
import { walkProfile } from '../src/telemetry.js'
import { tileIndex, sceneryVisibility } from '../src/visibility.js'

test('tiled triangles use all three corners, independent passes and stable uploads', () => {
  const g = new T.BufferGeometry()
  g.setAttribute(
    'position',
    new T.Float32BufferAttribute([-5, 0, 0, -6, 1, 0, 1, 1, 0, 5, 0, 0, 6, 0, 0, 5, 1, 0], 3),
  )
  g.setIndex([0, 1, 2, 3, 4, 5])
  const tiles = tileIndex(g, 2)
  const left = { intersectsBox: (b) => b.min.x < 0 }
  const right = { intersectsBox: (b) => b.max.x > 0 }
  const eye = tiles.select(left)
  const stamp = eye.index.version
  assert.equal(eye.drawRange.count, 3)
  const mirror = tiles.select(right, 2)
  assert.equal(mirror.drawRange.count, 6)
  assert.equal(tiles.select(left).index.version, stamp)
  assert.equal(tiles.select(left, 0, right).drawRange.count, 6)
  assert.equal(tiles.select({ intersectsBox: () => false }).drawRange.count, 0)
  assert.equal(mirror.drawRange.count, 6)
  assert.deepEqual(Array.from(tiles.select(null).index.array), [0, 1, 2, 3, 4, 5])
  tiles.dispose()
})

test('splitting dense water tiles preserves draw order and culls partial rows', () => {
  const grid = new T.PlaneGeometry(4, 4, 8, 8).rotateX(-Math.PI / 2)
  assert.throws(() => tileIndex(grid, 2, undefined, null, 0), RangeError)
  const original = tileIndex(grid.clone(), 2).select(null)
  const mesh = new T.Mesh(grid)
  const tiles = tileIndex(grid, 2, undefined, mesh, 4)
  const all = tiles.select(null)
  assert.deepEqual(all.index.array, original.index.array)
  assert.equal(mesh._multiDrawCount, 1)
  const partial = tiles.select({ intersectsBox: (b) => b.min.z < -1.25 })
  assert(partial.drawRange.count > 0 && partial.drawRange.count < original.drawRange.count / 2)
  assert.equal(tiles.select(null).drawRange.count, original.drawRange.count)
  assert.equal(mesh._multiDrawCount, 1)
})

test('turning around restores culled instances with their own colors and shadows', () => {
  const mesh = new T.InstancedMesh(
    new T.BoxGeometry(),
    new T.ShaderMaterial({ defines: { FOLIAGE: 1 } }),
    2,
  )
  mesh.layers.enable(3)
  for (let i = 0; i < 2; i++) {
    mesh.setMatrixAt(i, new T.Matrix4().makeTranslation(0, 0, i ? 5 : -5))
    mesh.setColorAt(i, new T.Color(i, 1 - i, 0))
  }
  const c = new T.PerspectiveCamera(60, 1, 0.1, 30)
  const vis = sceneryVisibility(mesh, new T.Vector3(0, 1, 0))
  for (const i of [1, 0, 1]) {
    c.lookAt(0, 0, i ? 1 : -1)
    c.updateMatrixWorld()
    vis.cameras(c, c)
    vis.prepare(c, 3)
    vis.prepare(c, 0)
    assert.equal(mesh.count, 1)
    assert.equal(mesh.instanceMatrix.array[14], i ? 5 : -5)
    assert.deepEqual(Array.from(mesh.instanceColor.array.slice(0, 3)), [i, 1 - i, 0])
  }
})

test('coast walk separates completed frames into route sections, including skipped sections', () => {
  const p = walkProfile(
    [20, 30, 50, 40],
    [0, 5.9, 14, 37].map((at, i) => ({ at, shoreMs: i, draws: 100 + i, triangles: 1000 + i })),
  )
  assert.deepEqual(Object.keys(p), ['trail', 'aroundRock', 'lookBack'])
  assert.equal(p.trail.fps, 40)
  assert.equal(p.trail.meanDraws, 100.5)
  assert.equal(p.aroundRock.shoreCpuP95Ms, 2)
  assert.equal(p.lookBack.frames, 1)
})

swellTest(
  'compiled shoreline stays byte-identical through impacts, changes of set and a clock reset',
  () => {
    const pair = [false, true].map((fast) => {
      const s = new Swash(true)
      s.flow.bake()
      s.contact.active.fill(1)
      s.installPool(true, fast)
      assert.equal(!!s.kernel, fast)
      return s
    })
    const bytes = (a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength)
    const fields = (s) => [
      s.data,
      s.current,
      s.atlas.image.data,
      s.contact.dose,
      s.contact.bytes,
      s.contact.changed,
      s.contact.signal,
      ...[s.pool, s.sand, s.spring].flatMap(({ model: m }) => [m.depth, m.u, m.v, m.c]),
    ]
    for (const t of [0, 0.016, 0.08, 0.14, 18.41, 20.99, 21.05, 57.04, 114.03, 1.21, 1.29]) {
      for (const s of pair) {
        s.spring.splash(6.1, 0.25, 0.8)
        s.pool.splash(-7.35, -1.04, 0.91)
        s.sand.splash(-1.59, 0.5, 0.7)
        s.contact.splash(5.6, 0.08, 0.72, 0.003)
        s.bubbles(5.72, 0.31, 0.86)
        s.update(t, 9.7)
      }
      const [ref, wasm] = pair.map(fields)
      for (let i = 0; i < ref.length; i++)
        assert(bytes(ref[i]).equals(bytes(wasm[i])), 'field ' + i + ' at ' + t)
    }
  },
)

test('shared plant material fades per bed and preserves motion at an active hinge', () => {
  const world = new T.Scene()
  const mat = new T.ShaderMaterial({ defines: { FOLIAGE: 1, FLEX: 1, LOCAL_COLOR: 1 } })
  const beds = [11, 23].map((reach) => {
    const geo = new T.PlaneGeometry(0.1, 0.1, 24, 24).translate(1.4, 0, -6)
    const hinges = new Float32Array(geo.attributes.position.count * 4)
    for (let i = 0; i < hinges.length; i += 4) hinges.set([2, 0, -6, 1], i)
    geo.setAttribute('hinge', new T.BufferAttribute(hinges, 4))
    const mesh = new T.Mesh(geo, mat)
    mesh.userData.foliageRange = reach
    mesh.layers.enable(2)
    world.add(mesh)
    return mesh
  })
  const eye = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 60)
  const mirror = new T.OrthographicCamera(-4, 4, 4, -4, 0.1, 60)
  const vis = sceneryVisibility(world, new T.Vector3(0, 1, 0), true)
  vis.cameras(eye, mirror)
  vis.prepare(eye, 0)
  assert(beds.every((bed) => !bed.visible))
  vis.cameras(eye, mirror, true, new Set([{ pivot: new T.Vector3(2, 0, -6) }]))
  vis.prepare(eye, 0)
  assert(beds.every((bed) => bed.visible))
  eye.position.z = 7
  eye.updateMatrixWorld()
  vis.cameras(eye, mirror)
  vis.prepare(mirror, 2)
  assert.deepEqual(
    beds.map((bed) => bed.visible),
    [false, true],
  )
  assert.deepEqual(
    beds.map((bed) => bed.userData.fadeSphere.toArray()),
    [
      [0, 0, 7, 11],
      [0, 0, 7, 23],
    ],
  )
  vis.dispose()
})
