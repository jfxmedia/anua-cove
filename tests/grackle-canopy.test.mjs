import assert from 'node:assert/strict'
import test from 'node:test'
import { Triangle, Vector3 } from 'three'
import { rng } from '../src/coast.js'
import { canopyIndex } from '../src/grackle-canopy.js'
import { gust, palmPerches } from '../src/palm-perch.js'
import { coconut } from '../src/palms.js'

const leaf = {
  kind: 'leaf',
  a: { x: 0.75, y: -1, z: -1 },
  b: { x: 0.75, y: 1, z: -1 },
  c: { x: 0.75, y: 0, z: 1 },
  radius: 0,
  crown: { x: 0, y: 1, z: 0 },
  frond: 3,
}
const rib = {
  kind: 'rib',
  a: { x: 0, y: -1, z: 0 },
  b: { x: 0, y: 1, z: 0 },
  radius: 0.04,
}

test('a blade blocks both directions only where the sight segment crosses its surface', () => {
  const h = canopyIndex([leaf])
  const eye = { x: -8, y: 0, z: 0 }
  const target = { x: 12, y: 0, z: 0 }
  assert(h.occluded(eye, target, 0))
  assert(h.occluded(target, eye, 0))
  assert(!h.occluded(eye, { ...target, x: 0.74 }, 0))
  assert(!h.occluded({ ...eye, y: 0.9 }, { ...target, y: 0.9 }, 0))
  assert(!h.occluded(eye, eye, 0))
  assert(Math.abs(h.clearance(0.68, 0, 0, 0) - 0.07) < 1e-8)
})

test('sight and clearance respect the rib thickness, including the cap beyond its tip', () => {
  const h = canopyIndex([rib])
  for (const y of [0, 1.02]) {
    assert(h.occluded({ x: -2, y, z: 0.03 }, { x: 2, y, z: 0.03 }, 0))
    assert(!h.occluded({ x: -2, y, z: 0.05 }, { x: 2, y, z: 0.05 }, 0))
  }
  assert(!h.occluded({ x: -2, y: 0, z: 0 }, { x: -0.05, y: 0, z: 0 }, 0))
  assert(Math.abs(h.clearance(0, 0, 0.13, 0) - 0.09) < 1e-8)
  assert.equal(h.clearance(0, 1.02, 0, 0), 0)
})

test('the final centimetres of a sight segment can enter a rib before reaching its axis', () => {
  const h = canopyIndex([rib])
  const eye = { x: -1, y: 0, z: 0 }
  const end = { x: -0.02, y: 0, z: 0 }
  assert(h.occluded(eye, end, 0))
  assert(h.occluded(end, eye, 0))
  assert(!h.occluded(eye, { ...end, x: -0.05 }, 0))
})

test('clearance sees through cell boundaries and caps searches at the indexed padding', () => {
  const upright = (x) => ({ ...rib, a: { ...rib.a, x }, b: { ...rib.b, x } })
  const near = canopyIndex([upright(0.15)])
  assert(Math.abs(near.clearance(-0.01, 0, 0, 0) - 0.12) < 1e-8)
  const far = canopyIndex([upright(0.4)])
  assert.equal(far.clearance(-0.01, 0, 0, 0, null, 0.5), 0.235)
})

test('only the exact landing frond is excluded during grip and release', () => {
  const h = canopyIndex([leaf])
  const grip = { crown: leaf.crown, frond: leaf.frond }
  assert(h.clearance(0.75, 0, 0, 0, grip) > 0.2)
  assert.equal(h.clearance(0.75, 0, 0, 0, { ...grip, frond: 4 }), 0)
  assert.equal(h.clearance(0.75, 0, 0, 0, { ...grip, crown: { ...leaf.crown } }), 0)
  const neighbor = { ...leaf, frond: 4 }
  assert.equal(canopyIndex([leaf, neighbor]).clearance(0.75, 0, 0, 0, grip), 0)
})

test('a real moving coconut blade opens and closes a sight line without rebuilding the index', () => {
  const parts = []
  const g = { P: [], B: [], I: [], U: [], C: [] }
  const crown = { x: -7, y: 9, z: 8 }
  coconut(g, crown.x, crown.y, crown.z, 4.3, true, false, rng(827), false, palmPerches([], crown, parts))
  // A twisted blade can slide in its own plane. Compare the entire set
  // of flexible tips with their wind-displaced triangles at both times.
  let opened = 0
  for (const blade of parts) {
    if (!blade.c || Math.min(blade.a.bend, blade.b.bend, blade.c.bend) <= 0.8) continue
    const h = canopyIndex([blade])
    const at = t => new Triangle(...[blade.a, blade.b, blade.c].map(v => gust(v, t, new Vector3())))
    const tri = at(0)
    const center = tri.getMidpoint(new Vector3())
    const normal = tri.getNormal(new Vector3())
    const a = center.clone().addScaledVector(normal, -0.012)
    const b = center.clone().addScaledVector(normal, 0.012)
    assert(h.occluded(a, b, 0))
    assert(h.clearance(center.x, center.y, center.z, 0) < 1e-6)
    const distance = at(3).closestPointToPoint(center, new Vector3()).distanceTo(center)
    if (distance > 0.02) {
      assert(!h.occluded(a, b, 3))
      assert(h.clearance(center.x, center.y, center.z, 3) > 0.02)
      opened++
    }
    assert(h.occluded(a, b, 0))
  }
  assert(opened > 0)
})
