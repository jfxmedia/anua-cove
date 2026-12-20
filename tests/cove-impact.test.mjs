import assert from 'node:assert/strict'
import test from 'node:test'
import { Scene } from 'three'
import { breakingFront } from '../src/breaking-front.js'
import { Spring } from '../src/spring.js'
import { TidePool } from '../src/tide-pool.js'

function fixture() {
  const pool = new TidePool({ at: () => null }, false)
  const spring = new Spring()
  const scene = new Scene()
  const front = breakingFront(scene, { pool, spring }, {})
  assert.equal(scene.children.length, 1)
  const mesh = scene.children[0]
  function field(basin) {
    const east = basin === spring
    const eye = east ? { x: 6.25, z: -0.7 } : { x: -8, z: -2 }
    const i = basin.index(eye.x, eye.z)
    const { depth, head, bed, c, u, v } = basin.model
    basin.reset()
    basin.time = 1
    bed.fill(0)
    depth.fill(0.08)
    head.fill(0.08)
    basin.solid.fill(0)
    basin.waterline.fill(0.08)
    basin.previousDepth?.set(depth)
    assert.equal(basin.weight[i], 1)
    function solve(rise = 0.2) {
      if (east) {
        head[i] = depth[i] - rise * spring.dt
        spring.transport()
      } else {
        pool.previousDepth[i] = depth[i] - rise / 30
        pool.whitewater(1 / 30)
      }
    }
    function draw(age = 0.024) {
      front.step(1 + age, eye)
      front.cull()
      return mesh.geometry.instanceCount
    }
    return { i, w: basin.w, depth, head, c, u, v, bed, solve, draw }
  }
  return { pool, spring, mesh, field }
}

test('the western gap and saltwater outlet churn on a rising collision, never on a stale or dry seam', () => {
  const { pool, spring, field } = fixture()
  for (const basin of [pool, spring]) {
    for (const mode of ['level', 'fall', 'shear', 'follow', 'weak', 'dry', 'edge', 'bed', 'hit']) {
      const { i, w, depth, u, v, bed, solve, draw } = field(basin)
      v[i - w] = 0.59
      v[i + w] = -0.46
      if (mode === 'shear') {
        v.fill(0)
        u[i - w] = 1
        u[i + w] = -1
      }
      if (mode === 'follow') v[i + w] = v[i - w]
      if (mode === 'weak') v[i - w] = -(v[i + w] = -0.07)
      if (mode === 'dry') depth[i + w] = 0
      if (mode === 'edge') basin.weight[i] = 0.6
      if (mode === 'bed') {
        v[i + w] = 0.01
        bed[i + w] += 0.05
        depth[i + w] -= 0.05
      }
      if (basin === pool) pool.model.c.fill(1)
      else spring.foam.fill(1)
      solve(mode === 'level' ? 0 : mode === 'fall' ? -0.1 : 0.2)
      assert.equal(draw() > 0, mode === 'hit', mode)
      if (mode === 'edge') basin.weight[i] = 1
    }
  }
  pool.dispose()
})

test('a wet impact reflects off a scanned wall, a dry bank alone cannot launch a cluster', () => {
  const { pool, spring, field, mesh } = fixture()
  for (const basin of [pool, spring]) {
    for (const wall of [false, true]) {
      const { i, depth, bed, u, solve, draw } = field(basin)
      u[i + 1] = -0.88
      depth[i - 1] = 0
      bed[i - 1] = 0.26
      basin.solid[i - 1] = +wall
      const before = depth.slice()
      solve()
      assert.deepEqual(depth, before)
      assert.equal(draw() > 0, wall)
      if (!wall) continue
      const { velocity } = basin.churn.layer
      assert(velocity[0] + velocity[3] + velocity[6] + velocity[9] > 0)
      assert(mesh.geometry.attributes.parcel.getY(0) > depth[i])
      basin.reset()
      assert.equal(draw(), 0)
    }
  }
  pool.dispose()
})

test('a spilling bore needs surface drop and slowing flow, and preserves the spring tracer', () => {
  const { pool, spring, field } = fixture()
  for (const fresh of [0, 0.39, 0.95, 1]) {
    const { i, depth, head, u, c, solve, draw } = field(spring)
    head[i - 1] = depth[i - 1] = 0.115
    head[i + 1] = depth[i + 1] = 0.055
    u[i - 1] = 0.67
    u[i + 1] = 0.18
    c.fill(fresh)
    const before = [depth.slice(), u.slice(), c.slice()]
    solve()
    assert.deepEqual([depth, u, c], before)
    assert.equal(draw() > 0, fresh < 0.8)
    assert.equal(draw(0.45), 0)
  }
  pool.dispose()
})

test('the eastern shelf leaves gaps between foam caps while the moving front stays connected', () => {
  const { pool, spring, field, mesh } = fixture()
  const { i, draw, depth } = field(spring)
  const before = depth.slice()
  // At the entrainment threshold the rising front starts on a regular
  // half-cell grid. Its outer caps should already transmit light.
  for (const cell of [i, i + 1]) spring.churn.launch(cell, 0, 1, 0.01, 0.6, 0.4, 1, 0, 1, 0.51)
  assert.equal(draw(0.04), 8)
  const { leftArm, rightArm, foam } = mesh.geometry.attributes
  assert.equal(spring.churn.layer.end, 18)
  for (const [arm, j] of [[leftArm, 1], [rightArm, 4]]) {
    assert(Math.abs(Math.abs(arm.getX(j)) - 0.5 * spring.dx) < 0.01)
    assert(arm.getW(j) > 0 && arm.getW(j) < 0.5)
    assert(foam.getX(j) > 0 && foam.getX(j) < 0.7)
  }
  assert.deepEqual(depth, before)
  pool.dispose()
})
