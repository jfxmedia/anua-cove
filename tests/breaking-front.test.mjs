import assert from 'node:assert/strict'
import test from 'node:test'
import { Scene, MeshBasicMaterial } from 'three'
import { breakingFront } from '../src/breaking-front.js'
import { TidePool } from '../src/tide-pool.js'
import { sandBounds } from '../src/wave-layout.js'

function beach(compact = false) {
  const scene = new Scene()
  const pool = new TidePool({ at: () => null }, compact, sandBounds)
  const front = breakingFront(scene, { sand: pool }, new MeshBasicMaterial())
  const mesh = scene.children[0]
  const { model, w } = pool
  const { depth, bed, u, v } = model
  const eye = { x: -1, y: 0.48, z: -0.4 }
  const i = pool.index(eye.x, eye.z)
  pool.time = 1
  pool.base.fill(0)
  pool.solid.fill(0)
  bed.fill(0)
  depth.fill(0.06)
  u.fill(0)
  v.fill(0)
  const drops = []
  function face(j, ahead = -0.44) {
    depth[j - w] = 0.08
    depth[j + w] = 0.04
    v[j - w] = 0.42
    v[j + w] = ahead
  }
  function draw(age) {
    pool.waterline.set(depth)
    front.step(1 + age, eye, (d) => drops.push(d))
    return mesh.geometry.drawRange.count / 3
  }
  return { pool, mesh, drops, face, draw, i, w }
}

test('only an active wet compression launches a skin, independently of old foam', () => {
  for (const mode of ['steady', 'following', 'dry', 'rock', 'weak', 'strike']) {
    const { pool, mesh, face, draw, i, w } = beach()
    const { depth, v, c } = pool.model
    face(i, mode === 'following' ? 0.42 : -0.44)
    c.fill(1)
    pool.roller.air.fill(1)
    if (mode === 'dry') depth[i + w] = 0
    if (mode === 'rock') pool.solid[i + w] = 1
    if (mode === 'weak') v[i - w] = 0.016
    pool.previousDepth.set(depth)
    if (mode !== 'steady') pool.previousDepth[i] -= 0.009
    const before = depth.slice()
    pool.whitewater(1 / 30)
    draw(0.026)
    assert.equal(mesh.visible, mode === 'strike', mode)
    assert.deepEqual(depth, before)
    pool.dispose()
  }
})

test('the two grid resolutions join adjacent crests and leave gaps between independent breaks', () => {
  for (const compact of [false, true]) {
    const { pool, mesh, face, draw, i } = beach(compact)
    for (const j of [i, i + 1, i + 3]) face(j)
    for (const j of [i, i + 1, i + 3]) pool.roller.feed(pool, j, 1)
    // Two triangles inside each cell plus two sharing the first wet edge.
    assert.equal(draw(0.018), 8)
    const { index, drawRange } = mesh.geometry
    const { film } = mesh.geometry.attributes
    // The shared edge has more support than the free corner.
    assert(film.getY(1) > film.getY(0))
    for (let j = 0; j < drawRange.count; j += 3) {
      const a = index.array.subarray(j, j + 3)
      assert(Math.max(...a) < 8 || Math.min(...a) >= 8)
      for (const k of a) assert(film.getZ(k) >= 12 && film.getZ(k) <= 13)
    }
    pool.reset()
    assert.equal(draw(0.03), 0)
    pool.dispose()
  }
})

test('backwash adds lift, the sheet falls under gravity and rising water swallows it', () => {
  function trace(ahead) {
    const { pool, face, draw, mesh, i } = beach()
    face(i, ahead)
    pool.roller.feed(pool, i, 1)
    const y = [0.02, 0.04, 0.06].map((t) => {
      assert(draw(t) > 0)
      return mesh.geometry.attributes.position.getY(0)
    })
    assert(Math.abs((y[2] - 2 * y[1] + y[0]) / 0.02 ** 2 + 9.81) < 0.0001)
    pool.model.depth.fill(0.21)
    assert.equal(draw(0.07), 0)
    pool.model.depth.fill(0.03)
    assert.equal(draw(0.08), 0)
    pool.dispose()
    return y[2]
  }
  assert(trace(-0.44) > trace(0) + 0.005)
})

test('stretched links tear irreversibly and release moving drops only once', () => {
  const { pool, mesh, drops, face, draw, i } = beach()
  face(i)
  pool.roller.feed(pool, i, 1)
  assert.equal(draw(0.02), 2)
  const layer = pool.roller.front.layer
  layer.velocity[0] = 2.1
  assert.equal(draw(0.06), 1)
  assert.equal(drops.length, 1)
  assert(Math.abs(drops[0].vx - 2.1) < 1e-6)
  assert(Math.abs(drops[0].vy - (layer.velocity[1] - 9.81 * 0.06)) < 1e-6)
  layer.velocity[0] = 0
  assert.equal(draw(0.061), 1)
  assert.equal(drops.length, 1)
  assert.equal(draw(0.4), 0)
  assert(!mesh.visible)
  pool.dispose()
})
