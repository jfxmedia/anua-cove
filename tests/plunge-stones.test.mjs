import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { Object3D, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { land } from '../src/coast.js'
import { creekStones } from '../src/creek-banks.js'
import { grid, series } from '../src/geometry.js'
import { falls, landing, plungeCut } from '../src/jungle-creek.js'
import { floorSample } from '../src/trail-floor.js'

const loader = new GLTFLoader(), meshes = {}
for (const name of ['tor', 'granite', 'shard', 'reef', 'pebble']) {
  for (const id of [name, name + '-lo']) {
    const bytes = await readFile('public/assets/' + id + '.glb')
    const { scene } = await loader.parseAsync(Uint8Array.from(bytes).buffer, '')
    const g = scene.children[0].geometry
    g.computeBoundingBox()
    const c = g.boundingBox.getCenter(new Vector3())
    const size = g.boundingBox.getSize(new Vector3())
    const k = 1 / Math.max(size.x, size.z)
    meshes[id] = g.translate(-c.x, -g.boundingBox.min.y, -c.z).scale(k, k, k)
  }
}

// The compact and full terrain grids have different X strides. Only
// the burial height should follow this difference in the bed triangles.
function deposits(compact) {
  const x = series(-16, 16, compact ? 153 : 247).filter(v => v > 9)
  const z = series(20, 26, 62)
  const floorPatches = [{ x, z, points: grid(x, z, land).attributes.position }]
  const stones = [], colliders = []
  creekStones({
    meshes, compact, colliders, floorPatches, material: id => id,
    add: geometry => ({ geometry, userData: {} }),
    batch(id, _, x, y, z, sx, sy, sz, yaw, color, cast, reflect, roll) {
      if (roll === undefined) return
      const pose = new Object3D()
      pose.position.set(x, y, z)
      pose.rotation.set(0, yaw, roll, 'YXZ')
      pose.scale.set(sx, sy, sz)
      pose.updateMatrix()
      const p = meshes[id].attributes.position
      const v = new Vector3()
      let low = Infinity, high = -Infinity
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i).applyMatrix4(pose.matrix)
        const offset = v.y - floorSample(floorPatches, v.x, v.z).y
        low = Math.min(low, offset)
        high = Math.max(high, offset)
        if (sz <= .046 && roll === 0) assert(v.y < falls.y - .245)
        else assert(v.y < falls.y - .04 && Math.hypot(v.x - landing, v.z - falls.z) > .4)
      }
      assert(low < 0 && high > 0 && high < .18, id + ' at ' + [x, z])
      assert(!colliders.some(o => o.x === x && o.z === z))
      stones.push({ id, x, z, sx, sy, sz, yaw, color, cast, reflect, roll })
    },
  })
  return stones
}

test('the plunge shoulders hold graded, partly buried stones on both terrain grids', () => {
  const stones = deposits(false)
  assert.deepEqual(deposits(true), stones)
  const gravel = stones.filter(p => p.sz <= .046 && p.roll === 0)
  const core = gravel.filter(p => plungeCut(p.x, p.z) > .20)
  const fringe = gravel.filter(p => plungeCut(p.x, p.z) < .10)
  const mean = group => group.reduce((s, p) => s + p.sz, 0) / group.length
  assert(gravel.length > 600 && core.length > fringe.length && fringe.length >= 30)
  assert(mean(core) > mean(fringe))
  assert(core.some(p => Math.hypot(p.x - landing, p.z - falls.z) < .32))
  for (const side of [-1, 1]) {
    const shoulder = stones.filter(p => p.roll !== 0 && (p.z - falls.z) * side > 0)
    const chips = shoulder.filter(p => p.sz > .18)
    const pebbles = shoulder.filter(p => p.sz < .08)
    const depth = group => group.reduce((s, p) => s + plungeCut(p.x, p.z), 0) / group.length
    assert(chips.length >= 3 && pebbles.length >= 8)
    assert(depth(chips) < depth(pebbles))
  }
})
