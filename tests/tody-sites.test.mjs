import assert from 'node:assert/strict'
import test from 'node:test'
import { Vector3 } from 'three'
import { BrushField } from '../src/brush.js'
import { land, setback } from '../src/coast.js'
import { canopySites } from '../src/canopy-sites.js'
import { indexObstacles } from '../src/collisions.js'
import { creekAt } from '../src/jungle-creek.js'
import { thicket } from '../src/thicket.js'
import { todySights, todySites } from '../src/tody-sites.js'
import { rosettes } from '../src/understory.js'

// First five Pachira supporting the two low spans. Bearings follow the
// western seed in plant(), before the distant stands are added.
const hosts = [
  [-3.4, 11.7 + setback(-3.4), 5.24, 4.836939],
  [3.8, 13.75 + setback(3.8), 6.84, 3.587918],
  [-2.8, 14.8 + setback(-2.8), 6.42, 2.099228],
  [2.6, 16.5 + setback(2.6), 5.2, 5.761491],
  [1.68, 13.68, 8.45, 1.89],
].map(([x, z, h, a]) => ({ x, y: land(x, z) - .059 * h, z, h, a }))
const meshes = []
const env = {
  brush: new BrushField(), colliders: [], swash: { brush() {} }, material() {},
  add(geometry) {
    const mesh = { geometry, userData: {} }
    meshes.push(mesh)
    return mesh
  },
}
env.canopy = canopySites(env.colliders)
thicket(env, hosts, [])
rosettes(env, [])
indexObstacles(env.colliders)
env.canopy.finish()
const u = { rainState: { value: { x: 0, y: 0 } } }
const crossesLeaf = todySights(env, u)
const sites = todySites(env, u, crossesLeaf)

const distance = (p, q) => Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z)
const near = p => sites.some(q => p.plant === q.plant && distance(p, q) >= .1 && distance(p, q) <= .36)

test('the lower creek and both trail spans offer connected short hops', () => {
  const bank = sites.filter(p => Math.abs(creekAt(p.x, p.z)?.bank) < 1)
  assert(bank.length >= 30)
  assert(bank.some(p => p.x < 6.5 && near(p)))
  assert(bank.some(p => p.x > 8 && near(p)))
  assert(sites.some(p => p.kind === 'stem' && p.sample))
  for (const z of [16, 21])
    assert(sites.some(p => p.kind === 'vine' && Math.abs(p.z - z) < 2 && near(p)))
  assert(sites.filter(near).length > sites.length / 2)
  for (const p of sites) {
    const height = p.y - land(p.x, p.z)
    assert(height >= .42 && height <= 3.85)
    assert(Math.abs(p.slope) <= .61 && p.radius > 0 && p.radius <= .017)
    assert(p.cover >= 0 && p.cover <= 1)
  }
})

// The petiole midpoint lies on the quad diagonal. Vine grips lie on
// longitudinal seams. Verify both against the emitted triangle indices.
test('every liana and petiole contact lies on its own mesh', () => {
  const a = new Vector3(), b = new Vector3()
  for (const [kind, name] of [['stem', 'Understory and climbing leaves'], ['vine', 'Woody lianas']]) {
    const { attributes, index } = meshes.find(m => m.name === name).geometry
    function touches(p) {
      for (let k = 0; k < index.count; k++) {
        const j = k % 3 === 2 ? k - 2 : k + 1
        a.fromBufferAttribute(attributes.position, index.getX(k))
        b.fromBufferAttribute(attributes.position, index.getX(j))
        if (a.lerp(b, .5).distanceToSquared(p) < 1e-11) return true
      }
      return false
    }
    for (const site of sites.filter(s => s.kind === kind)) assert(touches(site))
  }
})

function through({ x, y, z }, time) {
  return crossesLeaf({ x, y: y - .003, z }, { x, y: y + .003, z }, time)
}

test('the flight probe and feet agree through wind, wetting, contact and recovery', () => {
  const leaves = sites.filter(p => p.kind === 'leaf')
  for (const leaf of leaves) {
    const p = leaf.sample(12.06)
    assert.equal(p.kind, leaf.kind)
    assert.equal(p.radius, leaf.radius)
    assert(through(p, 12.06))
  }
  const leaf = leaves.find(p => p.x > 5 && p.x < 7 && Math.abs(creekAt(p.x, p.z)?.bank) < .2)
  const resting = leaf.sample(0)
  u.rainState.value.y = 1
  const wet = leaf.sample(0)
  assert(wet.y < resting.y && through(wet, 0))
  u.rainState.value.y = 0
  assert.deepEqual(leaf.sample(0), resting)

  const hand = new Vector3(leaf.x + .03, leaf.y, leaf.z)
  for (let i = 0; i <= 15; i++) env.brush.step([{ a: hand, b: hand, radius: .16 }], i / 60)
  const bent = leaf.sample(.25)
  assert(distance(bent, resting) > .1)
  assert(through(bent, .25) && !through(resting, .25))
  for (let i = 16; i <= 180; i++) env.brush.step([], i / 60)
  assert.deepEqual(leaf.sample(0), resting)
  assert(through(resting, 0))
})

test('unavailable landings leave no synthetic replacements', () => {
  assert.deepEqual(todySites({}), [])
  assert.deepEqual(todySites(env, u, () => true), [])
  assert.deepEqual(todySites({ ...env, canopy: { clear: () => false } }, u, crossesLeaf), [])
})
