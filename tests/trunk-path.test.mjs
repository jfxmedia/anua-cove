import assert from 'node:assert/strict'
import test from 'node:test'
import { placements, rng } from '../src/coast.js'
import { ridgeTrees } from '../src/ridge-trees.js'
import { trumpetTrees } from '../src/tree-sites.js'
import { trunkAt, trunkPath } from '../src/trunk-path.js'
import { palms } from '../src/vegetation.js'

test('hand and foot targets interpolate the local bend and taper without extending past the ends', () => {
  const stem = trunkPath([
    { x: 1, y: 2, z: 3, r: 0.25 },
    { x: 3, y: 4, z: 2, r: 0.125 },
    { x: 0, y: 8, z: 4, r: 0.0625 },
  ])
  const out = {}
  assert.equal(trunkAt(stem, 3, out), out)
  assert.deepEqual(out, { x: 2, z: 2.5, r: 0.1875 })
  assert.deepEqual(trunkAt(stem, 5), { x: 2.25, z: 2.5, r: 0.109375 })
  assert.deepEqual(trunkAt(stem, -1), trunkAt(stem, stem.bottom))
  assert.deepEqual(trunkAt(stem, 12), trunkAt(stem, stem.top))
})

test('cove, leaning mooring and tall eastern palms carry the same sections as their bark', () => {
  const bark = [], limbs = []
  const env = {
    colliders: [], material() {}, swash: { brush() {} },
    add(g) {
      if (!g.attributes.breeze) bark.push(g.attributes.position)
      return {}
    },
  }
  const cove = placements().palms
  const sites = [cove[0], cove.find(p => p[0] === -17.35), [486, 49, 25, -0.8, 1, 5.7]]
  palms(env, sites, rng(778), [], limbs)
  for (const [i, { stem, bottom, top }] of env.colliders.entries()) {
    assert.equal(bottom, undefined)
    assert.equal(stem.top, top)
    const [x, z, height, lx, lz] = sites[i]
    assert(Math.abs(stem.top - stem.bottom - height) < 1e-6)
    const tip = trunkAt(stem, stem.top)
    assert(Math.hypot(tip.x - x - lx, tip.z - z - lz) < 1e-6)
    const p = bark[i]
    const sides = p.count / stem.rings.length - 1
    for (const [j, ring] of stem.rings.entries()) {
      for (let k = 0; k < sides; k++) {
        const v = j * (sides + 1) + k
        const d = Math.hypot(p.getX(v) - ring.x, p.getZ(v) - ring.z)
        assert(Math.abs(d - ring.r) < 0.00003)
        assert(Math.abs(p.getY(v) - ring.y) < 0.022)
      }
    }
  }
  assert(limbs.length > 0)
  for (const limb of limbs) {
    assert(limb.bottom !== undefined && env.colliders.some(o => o.stem === limb.stem))
    const p = trunkAt(limb.stem, (limb.bottom + limb.top) / 2)
    assert(Math.hypot(p.x - limb.x, p.z - limb.z) < 0.04)
  }
})

test('tall trumpet stems end at their first fork and short or spreading trees offer no path', () => {
  const env = {
    meshes: {}, colliders: [], floorPatches: [], material() {}, batch() {}, flush() {},
    add() { return { userData: {} } },
  }
  ridgeTrees(env)
  const shafts = env.colliders.filter(o => o.stem)
  assert.equal(shafts.length, trumpetTrees.filter(([, , h]) => h * 0.59 >= 2.9).length)
  for (const { stem, top } of shafts) {
    assert(stem.top - stem.bottom >= 2.9)
    assert(Math.abs(stem.top - stem.bottom - (top - stem.bottom) * 0.59) < 1e-6)
  }
})
