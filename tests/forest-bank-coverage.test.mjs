import test from 'node:test'
import assert from 'node:assert/strict'
import { forestFloor } from '../src/forest-floor.js'
import { crossing, land } from '../src/coast.js'
import { nearestTrail } from '../src/mountain.js'

// Use the generated mesh rather than the intended placement: a planner can
// approve a plant the geometry path never draws. Each tuft shares one root.
function build(compact, colliders) {
  let geometry, mesh
  const stats = forestFloor(
    {
      compact,
      colliders,
      material: () => null,
      add: (g, material, cast, reflect) => {
        assert.equal(geometry, undefined, 'no extra render batch')
        assert.deepEqual([cast, reflect], [false, false])
        geometry = g
        mesh = { userData: {} }
        return mesh
      },
    },
    [],
  )
  assert.equal(mesh.userData.foliageRange, 11)
  const h = geometry.attributes.hinge,
    roots = []
  for (let i = 0; i < h.count; i++) {
    const x = h.getX(i), y = h.getY(i), z = h.getZ(i)
    if (!i || x !== h.getX(i - 1) || z !== h.getZ(i - 1)) roots.push([x, y, z])
  }
  return { roots, stats, triangles: geometry.index.count / 3 }
}

test('shaded bank colonies reuse verge tufts without reseeding or increasing the mesh budget', () => {
  const open = build(false, [])
  assert.deepEqual(build(true, []), open)
  // Blocking all new bank sites recreates the unshifted verge planting.
  const old = build(false, [{ x: 0, z: 27, rx: 30, rz: 30 }])
  assert.deepEqual(open.stats, old.stats)
  assert.equal(open.triangles, old.triangles)
  assert.equal(open.roots.length, old.roots.length)
  assert.equal(Object.values(open.stats).reduce((a, b) => a + b), open.roots.length)
  const moved = open.roots.filter(([x, , z], i) => x !== old.roots[i][0] || z !== old.roots[i][2])
  assert.ok(moved.length >= 15 && moved.length <= 70)
  const banks = [[-4.5, 22.25], [-4.75, 25.25], [2.5, 25.5], [3.75, 30.25], [-3.5, 36.25]]
  for (const [bx, bz] of banks) {
    assert.ok(moved.filter(([x, , z]) => Math.hypot(x - bx, z - bz) < 1.25).length >= 2)
  }
  for (const [x, y, z] of moved) {
    assert.ok(Math.abs(y - (land(x, z) - 0.017)) < 1e-5, 'living plant follows actual terrain')
    assert.ok(Math.abs(x - crossing(z)) > 1.1 && (nearestTrail(x, z)?.distance ?? 6) > 1.1)
    assert.ok(land(x, z) > 0.85 && !(z < 23 && x > 2 && x < 12), 'no tidal or spring plants')
  }
})
