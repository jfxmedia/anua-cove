import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three'
import { land } from '../src/coast.js'
import { shoreWindowMotion } from '../src/shore-window.js'
import { shoreMesh } from '../src/shore-mesh.js'
import { StoneProfile } from '../src/rock-contact.js'
import { tileIndex } from '../src/visibility.js'
import { poolWeight } from '../src/tide-pool.js'
import { shoreWindow } from '../src/wave-layout.js'

test('the local solve tracks real water from the berm on opposing shores and sleeps inland', () => {
  let moved = 0
  const roaming = {
    bounds: { ...shoreWindow },
    move(left, south) {
      Object.assign(this.bounds, { left, south })
      moved++
    },
    reset() {},
    advance: () => true,
  }
  const s = { w: 0, h: 0, cells: [], pages: 0, roaming, surfOrigin: new T.Vector2() }
  const window = shoreWindowMotion(s)
  for (const [x, z, px, pz] of [
    [42.54, 20, 39.2, 20],
    [-41.41, 20, -37, 20],
    [0, 64.83, 0, 60],
    [30, -21.59, 30, -17],
  ]) {
    assert(Math.abs(land(x, z)) < 0.02)
    assert(window.advance({ x: px, z: pz }, 1))
    assert.equal(poolWeight(x, z, roaming.bounds), 1)
    const before = moved
    window.advance({ x: px, z: pz, yaw: Math.PI }, 1.05)
    assert.equal(moved, before)
  }
  for (const p of [
    { x: 0, z: 30 },
    { x: 0, z: 0 },
    { x: 60, z: 40 },
  ]) {
    window.advance(p, 2)
    assert.equal(s.windowActive, false)
  }
})

test('a thin ledge between sample centres displaces only its share of a moving cell', () => {
  const stone = new StoneProfile(24, true)
  const box = new T.BoxGeometry(0.035, 0.2, 0.25)
  const x = 42.5625,
    z = 20.0625
  stone.capture(box, new T.Matrix4().makeTranslation(x + 1 / 24, 0, z))
  assert.equal(stone.at(x, z), null)
  const y = stone.bedAt(x, z, 0.125, -0.05)
  assert(Math.abs(y) < 0.002)
  assert.equal(stone.bedAt(x - 0.125, z, 0.125, -0.05), -0.05)
})

test('local refinement leaves a watertight boundary and reuses the mesh on camera turns', () => {
  for (const columns of [18, 78]) {
    const grid = new T.PlaneGeometry(6, 6, columns, 18).rotateX(-Math.PI / 2).translate(42, 0, 20)
    const p = grid.attributes.position
    const bed = grid.attributes.normal
    for (let i = 0; i < p.count; i++) bed.setXYZ(i, 0, land(p.getX(i), p.getZ(i)), 0)
    grid.setAttribute('bedProfile', bed)
    const detail = shoreMesh(grid, undefined, columns + 1)
    const tiles = tileIndex(grid, 1, (box, indices, start, n) => {
      detail.register(box, indices, start, n)
      return box
    })
    const eye = { intersectsBox: () => true }
    const origin = { x: 41.25, y: 16.25 }
    const base = tiles.select(detail.select(eye, origin))
    assert(detail.mesh.visible)
    const fine = detail.mesh.geometry
    const boundary = new Map()
    let area = 0
    for (const g of [base, fine]) {
      const points = g.attributes.position
      const ids = g.index.array
      for (let j = 0; j < g.drawRange.count; j += 3) {
        const [a, b, c] = ids.subarray(j, j + 3)
        const size =
          (points.getZ(b) - points.getZ(a)) * (points.getX(c) - points.getX(a)) -
          (points.getX(b) - points.getX(a)) * (points.getZ(c) - points.getZ(a))
        assert(size > 0)
        area += size / 2
        for (const [a, b] of [
          [ids[j], ids[j + 1]],
          [ids[j + 1], ids[j + 2]],
          [ids[j + 2], ids[j]],
        ]) {
          const ax = points.getX(a),
            az = points.getZ(a),
            bx = points.getX(b),
            bz = points.getZ(b)
          if ((ax === bx && (ax === 39 || ax === 45)) || (az === bz && (az === 17 || az === 23)))
            continue
          const key = [ax + ',' + az, bx + ',' + bz].sort().join('/')
          boundary.set(key, (boundary.get(key) || 0) + 1)
        }
      }
    }
    assert(Math.abs(area - 36) < 1e-5)
    for (const count of boundary.values()) assert.equal(count, 2)
    const version = fine.index.version
    detail.select({ intersectsBox: () => false }, origin)
    assert(!detail.mesh.visible)
    detail.select(eye, origin)
    assert.equal(fine.index.version, version)
    assert.equal(tiles.select(detail.select(eye, null)).drawRange.count, columns * 18 * 6)
  }
})
