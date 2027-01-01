import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { land, rng } from '../src/coast.js'
import { clearings } from '../src/clearings.js'
import { dunes } from '../src/dunes.js'
import { matureStands } from '../src/eastern-forest.js'
import { cliffX, exposure, summit } from '../src/headland.js'
import { scenery } from '../src/geometry.js'
import { nearestTrail } from '../src/mountain.js'
import { crestScale, ridgeLeaf, ridgeTrees } from '../src/ridge-trees.js'
import { seaGrapes, trumpetTrees, gumboLimbo } from '../src/tree-sites.js'
import { sangrillos } from '../src/sangrillo.js'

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
  for (const [x, z, height, aspect] of seaGrapes) {
    if (x < 400) assert(land(x, z) > 0.6 && land(x, z) < 2)
    else {
      assert(exposure(z) === 1 && cliffX(z) - x > 2)
      assert(height < 2 && Math.cos(aspect) < 0)
    }
  }
  for (const [x, z] of trumpetTrees) assert(land(x, z) > 4 && land(x, z) < summit.y - 20)
  assert.equal(crestScale(summit.y - 20), 1)
  assert(crestScale(summit.y - 12) > crestScale(summit.y - 5))
  assert(crestScale(summit.y) >= 0.45 && crestScale(summit.y) < 0.52)
  for (const [i, [x, z]] of sites.entries()) {
    assert(x < cliffX(z) && land(x, z) > 0.6)
    for (const [u, v] of sites.slice(i + 1)) assert(Math.hypot(x - u, z - v) > 2.3)
  }
  const { crowns, colliders, world } = plant()
  assert.equal(crowns.length, sites.length + sangrillos.length)
  const proxies = world.children.filter(m => m.material.defines.DISTANT)
  assert.equal(proxies.reduce((n, m) => n + m.count, 0), sites.length + sangrillos.length)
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
    assert.equal(m.layers.isEnabled(1), !m.material.defines.DISTANT)
    if (m.material.defines.DISTANT) assert(m.layers.isEnabled(2))
  }
})

test('the cut preserves lowland seed draws and keeps the new cliff and trail free of trunks', () => {
  const lowland = []
  let exposed = 0, rocky = 0, sandy = 0
  for (const tree of matureStands(rng(70427), rng(79251), [])) {
    const { x, z, size, height, ground } = tree
    assert(x <= cliffX(z) - 5 && ground >= 1.3)
    assert((nearestTrail(x, z)?.distance ?? 6) >= 1.05 + 0.06 * size)
    const inland = cliffX(z) - x
    if (inland < 10) {
      if (exposure(z) === 1) {
        assert(height < size * 0.26)
        rocky++
      } else if (exposure(z) === 0) {
        assert(height > size * 0.35 && height < size * 0.54)
        sandy++
      }
    } else if (inland >= 34 && height < size) {
      assert(ground > summit.y - 20)
      exposed++
    }
    if (x < 335) lowland.push(tree)
  }
  assert(exposed > 0 && rocky > 0 && sandy > 0)
  // Last lowland crown in the original survey after all preceding rows,
  // including the former summit. Keep its dimensions, position and yaw.
  assert.equal(lowland.length, 1798)
  const { x, z, sx, sz, yaw } = lowland.at(-1)
  assert.deepEqual([x, z, sx, sz, yaw].map(v => +v.toFixed(5)),
    [290.14356, 238.48431, 9.88968, 7.4007, 2.39729])
})

test('the remaining clearings and dune colonies have dry ground under their roots', () => {
  for (const [x, z, r] of clearings) assert(x + r < cliffX(z) && land(x, z) > 1)
  const bays = new Set()
  const stats = dunes({
    material() {},
    add(g) {
      const pivots = g.attributes.hinge
      for (let i = 0; i < pivots.count; i++) {
        const x = pivots.getX(i), z = pivots.getZ(i)
        assert(x < cliffX(z) && pivots.getY(i) > 0)
        if (x > 400) {
          assert(pivots.getY(i) > 1 && exposure(z) === 0)
          bays.add(Math.round(z / 100))
        }
      }
      return { userData: {} }
    },
  })
  assert.equal(stats.colonies, 10)
  assert.equal(bays.size, 4)
})

test('the cove tracer sees the same coastal branches as the full island', () => {
  const cove = plant(true),
    full = plant()
  assert(cove.crowns.length > 0 && cove.crowns.length < full.crowns.length)
  assert.deepEqual(cove.crowns, full.crowns.filter(([x, z]) => Math.abs(x) <= 28 && z <= 31))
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
