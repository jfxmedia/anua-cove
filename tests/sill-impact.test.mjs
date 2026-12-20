import assert from 'node:assert/strict'
import test from 'node:test'
import { Scene } from 'three'
import { breakingFront } from '../src/breaking-front.js'
import { sillLoad } from '../src/sill-impact.js'
import { rockSpray } from '../src/spray.js'
import { TidePool } from '../src/tide-pool.js'
import { shoreWindow } from '../src/wave-layout.js'

function fixture() {
  const pool = new TidePool({ at: () => null }, false, { ...shoreWindow, left: -45, south: 12 })
  const shore = { roaming: pool, cells: [], flow: { map: { image: {} } }, rocks: { outlets: [] } }
  const spray = rockSpray(shore, false)
  breakingFront(new Scene(), shore, {})
  const eye = { x: -41.4375, z: 15.5625 }
  const i = pool.index(eye.x, eye.z)
  const { bed, depth, u, v } = pool.model
  function flow(nx, nz) {
    pool.reset()
    pool.time = 1
    pool.solid.fill(0)
    bed.fill(-0.08)
    depth.fill(0.08)
    u[i] = 0.8 * nx
    v[i] = 0.8 * nz
    for (const step of [Math.sign(nx), Math.sign(nz) * pool.w]) {
      if (!step) continue
      bed[i - step] = 0
      depth[i - step] = 0.05
      u[i - step] = 1.2 * nx
      v[i - step] = 1.2 * nz
      bed[i + step] = -0.17
      depth[i + step] = 0.17
    }
    pool.previousDepth.set(depth)
    pool.previousDepth[i] -= 0.008
  }
  return { pool, spray, eye, i, flow }
}

test('a fast overtopping jet produces an impact at the solved step in any direction', () => {
  const { pool, spray, eye, i, flow } = fixture()
  const d = Math.SQRT1_2
  for (const [nx, nz] of [[1, 0], [-1, 0], [0, -1], [0, 1], [-d, d]]) {
    flow(nx, nz)
    const volume = pool.model.volume()
    pool.whitewater(1 / 30)
    assert.equal(pool.model.volume(), volume)
    assert(pool.model.c[i] > 0 && pool.roller.air[i] > 0)
    const hits = []
    for (const t of [0.98, 1, 1.01, 1.26]) spray.step(t, eye, () => {}, (hit) => hits.push(hit))
    assert.equal(hits.length, 1)
    assert(hits[0].nx * nx + hits[0].nz * nz > 0.99)
    assert.equal(hits[0].x, eye.x)
    assert.equal(hits[0].z, eye.z)
  }
  pool.dispose()
})

test('a moving window preserves a queued spill in world space and drops it on teleport', () => {
  const { pool, spray, eye, flow } = fixture()
  for (const shift of [0.5, 8]) {
    flow(1, 0)
    pool.whitewater(1 / 30)
    pool.move(pool.bounds.left + shift, pool.bounds.south, 1)
    const hits = []
    for (const t of [0.98, 1]) spray.step(t, eye, () => {}, (hit) => hits.push(hit))
    if (shift === 8) assert.equal(hits.length, 0)
    else {
      assert.equal(hits.length, 1)
      assert.equal(hits[0].x, eye.x)
      assert.equal(hits[0].z, eye.z)
    }
  }
  pool.dispose()
})

test('a level surface, slow current, dry cell, wall or backwash cannot trigger a sill impact', () => {
  const { pool, i, flow } = fixture()
  const { u, bed, depth } = pool.model
  for (const change of [
    () => (bed[i - 1] = -0.05),
    () => (u[i - 1] = 0.45),
    () => (depth[i - 1] = 0),
    () => (pool.solid[i + 1] = 1),
    () => (u[i + 1] = -0.4),
    () => (u[i + 1] = u[i - 1]),
  ]) {
    flow(1, 0)
    change()
    assert.equal(sillLoad(pool, i, 1, 0), 0)
  }
  pool.dispose()
})
