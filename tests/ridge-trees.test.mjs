import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { land } from '../src/coast.js'
import { scenery } from '../src/geometry.js'
import { nearestTrail } from '../src/mountain.js'
import { crestScale, ridgeLeaf, ridgeTrees } from '../src/ridge-trees.js'
import { seaGrapes, trumpetTrees, gumboLimbo } from '../src/tree-sites.js'

const sites = [...seaGrapes, ...trumpetTrees, ...gumboLimbo]
function plant(coveOnly = false) {
  const world = new T.Scene()
  const env = scenery(world, { multisample: { value: true } }, { meshes: {}, tex: {} }, {}, [], false)
  // A rendered triangle may sit above the analytic shore. All the plants
  // on this small shelf must use the same surface as the ground layer.
  env.floorPatches = [
    {
      x: [10, 12],
      z: [7, 8],
      points: new T.Float32BufferAttribute([10, 1.4, 7, 12, 1.4, 7, 10, 1.4, 8, 12, 1.4, 8], 3),
    },
  ]
  const crowns = []
  ridgeTrees(env, (...crown) => crowns.push(crown), coveOnly)
  return { world, colliders: env.colliders, crowns }
}

test('the planted trees follow the beach, gaps and crest while leaving the trail open', () => {
  for (const [x, z] of seaGrapes) assert(land(x, z) > 0.6 && land(x, z) < 2)
  for (const [x, z] of trumpetTrees) assert(land(x, z) > 4 && land(x, z) < 133)
  assert.equal(crestScale(100), 1)
  assert(crestScale(141) > crestScale(148))
  assert(crestScale(152.4) >= 0.45 && crestScale(152.4) < 0.52)
  for (const [i, [x, z]] of sites.entries()) {
    for (const [u, v] of sites.slice(i + 1)) assert(Math.hypot(x - u, z - v) > 2.3)
  }
  const { crowns, colliders, world } = plant()
  assert.equal(crowns.length, sites.length)
  for (const o of colliders) {
    assert((nearestTrail(o.x, o.z)?.distance ?? 6) > 1.6 + o.rx)
    assert(o.rx >= o.rz && o.rz > 0 && Number.isFinite(o.top))
  }
  const i = sites.findIndex(([x, z]) => x === 11.1 && z === 7.3)
  assert(Math.abs(crowns[i][2] - sites[i][2] - 1.4) < 1e-6)
  for (const m of world.children) {
    const { attributes, index } = m.geometry
    assert(attributes.normal.array.every(Number.isFinite))
    assert(index.array.every((j) => j < attributes.position.count))
    assert.equal(attributes.position.count, attributes.uv.count)
    assert(m.layers.isEnabled(1))
  }
})

test('the cove tracer sees the same coastal branches as the full island', () => {
  const cove = plant(true),
    full = plant()
  assert(cove.crowns.length > 0 && cove.crowns.length < full.crowns.length)
  assert.deepEqual(cove.crowns, full.crowns.slice(0, cove.crowns.length))
  const stems = (scene) => scene.getObjectByName('Sea grape stems').geometry.attributes.position.array
  assert.deepEqual(stems(cove.world), stems(full.world).subarray(0, stems(cove.world).length))
})

test('leaf wind stays pinned at each drawn petiole even on mirrored tiles', () => {
  for (const [tile, foot] of [0.38, 0.03, 0.02, 0.02].entries())
    for (const reverse of [true, false]) {
      const g = ridgeLeaf(tile, reverse)
      const { position, normal, uv, breeze } = g.attributes
      const p = new T.Vector3()
      let sockets = 0
      for (let j = 0; j < position.count; j++) {
        p.fromBufferAttribute(position, j)
        assert(normal.getY(j) > 0)
        if (p.length() > 0.00001) continue
        sockets++
        assert.equal(breeze.getX(j), 0)
        assert.equal(uv.getX(j) * 2 - (tile % 2), 0.5)
        assert(Math.abs(uv.getY(j) * 2 - (tile >> 1) - foot) < 1e-6)
      }
      assert.equal(sockets, 1)
      g.dispose()
    }
})
