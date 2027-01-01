import assert from 'node:assert/strict'
import test from 'node:test'
import { Scene } from 'three'
import { land } from '../src/coast.js'
import { grid, scenery, series } from '../src/geometry.js'
import { ridgeTrees } from '../src/ridge-trees.js'
import { onFootprint } from '../src/rock-floor.js'
import { sangrillos } from '../src/sangrillo.js'
import { head, section } from '../src/spring-layout.js'
import { floorSample } from '../src/trail-floor.js'

// Crop the actual western terrain lattices to the bend and use the same
// ridge planting path as the renderer. No need to build the mountain here.
function bend(compact) {
  const world = new Scene()
  const env = scenery(world, { multisample: { value: true } }, { meshes: {}, tex: {} }, {}, [], compact)
  const x = series(-16, 16, compact ? 153 : 247).filter(n => n > 2 && n < 7)
  const z = series(-10, 20, compact ? 152 : 245).filter(n => n > 10 && n < 15)
  env.floorPatches = [{ x, z, points: grid(x, z, land).attributes.position }]
  ridgeTrees(env, null, true)
  return {
    ground: (x, z) => floorSample(env.floorPatches, x, z).y,
    trunks: env.colliders.filter(o => o.z > 10 && o.z < 15),
    wood: world.children.find(m => m.name.includes('sangrillo and trumpet')).geometry,
    leaves: world.getObjectByName('sangrillo'),
  }
}

test('sangrillo stays on the damp inside bench with buried root ends and an open creek', () => {
  const [x, z] = sangrillos[0]
  const mean = (land(x - 1, z) + land(x + 1, z) + land(x, z - 1) + land(x, z + 1)) / 4
  assert(mean - land(x, z) > 0.05)
  for (const compact of [true, false]) {
    const { ground, trunks, wood } = bend(compact)
    for (const [u, v] of sangrillos) {
      const above = ground(u, v) - head(v)
      assert(above > 0 && above < 0.15)
      assert(trunks.some(o => o.kind === 'tree' && o.bottom === undefined && onFootprint(o, u, v, 0)))
    }
    const roots = trunks.filter(o => o.bottom !== undefined)
    assert.equal(roots.length, 5)
    for (const o of roots) {
      const length = 2 * (o.rx - o.rz) / 0.55
      const a = x + length * Math.cos(o.a), b = z - length * Math.sin(o.a)
      const p = wood.attributes.position
      let tip = -Infinity
      for (let i = 0; i < p.count; i++)
        if (Math.hypot(p.getX(i) - a, p.getZ(i) - b) < 0.025) tip = Math.max(tip, p.getY(i))
      assert(Number.isFinite(tip) && tip < ground(a, b) - 0.025)
    }
    for (let v = 11; v < 15; v += 0.05) {
      const bank = section(v) - section(v, 2)
      for (const o of trunks) assert(!onFootprint(o, bank, v))
    }
  }
})

test('alternate leaflets move from pinned petioles in one bounded instanced batch', () => {
  const { leaves, wood } = bend(false)
  assert(leaves.isInstancedMesh && leaves.count > 200)
  assert(leaves.layers.isEnabled(1) && !leaves.layers.isEnabled(2))
  const { position, normal, breeze, uv } = leaves.geometry.attributes
  const triangles = (leaves.geometry.index.count * leaves.count + wood.index.count) / 3
  assert(triangles < 6600)
  let sockets = 0
  for (let i = 0; i < position.count; i++) {
    assert(normal.getY(i) > 0)
    if (position.getX(i) === 0 && position.getZ(i) === 0) {
      assert.equal(breeze.getX(i), 0)
      sockets++
    }
  }
  assert.equal(sockets, 2)
  const half = position.count / 2
  for (let i = 0; i < half; i += 2) {
    assert.equal(position.getX(i), position.getX(i + half))
    assert.equal(position.getY(i), position.getY(i + half))
    assert.equal(breeze.getX(i), breeze.getX(i + half))
  }
  assert(uv.getY(4) - uv.getY(4 + half) > 0.03)
  assert(breeze.array.some(v => v > 0.9))
})
