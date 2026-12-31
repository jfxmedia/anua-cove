import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { land } from '../src/coast.js'
import { creekPlants, creekStones } from '../src/creek-banks.js'
import { locate } from '../src/climb-route.js'
import { indexObstacles } from '../src/collisions.js'
import { creekAt, falls, fallsView, landing, pool } from '../src/jungle-creek.js'
import { Walker } from '../src/physics.js'
import { standingHeight } from '../src/rock-floor.js'

const meshes = {}, batches = [], objects = [], colliders = []
const loader = new GLTFLoader()
for (const name of ['tor', 'granite', 'shard', 'reef', 'pebble']) {
  for (const id of [name, name + '-lo']) {
    const bytes = await readFile('public/assets/' + id + '.glb')
    const { scene } = await loader.parseAsync(Uint8Array.from(bytes).buffer, '')
    const g = scene.children[0].geometry
    g.computeBoundingBox()
    const center = g.boundingBox.getCenter(new Vector3())
    const size = g.boundingBox.getSize(new Vector3())
    const scale = 1 / Math.max(size.x, size.z)
    g.translate(-center.x, -g.boundingBox.min.y, -center.z).scale(scale, scale, scale)
    meshes[id] = g
  }
}
const env = {
  meshes, colliders, material: id => id, batch: (...args) => batches.push(args),
  add(geometry) {
    const mesh = { geometry, userData: {} }
    objects.push(mesh)
    return mesh
  },
}
creekStones(env)
indexObstacles(colliders)

test('the scree meets the bed and the spring emerges from a fissure behind the open lip', () => {
  let blocks = 0, fragments = 0
  for (const [id, , x, y, z, sx, sy, sz, yaw] of batches) {
    if (x < falls.x - 3.3 || Math.abs(z - falls.z) > 2.85) continue
    if (sx >= .58) blocks++
    else fragments++
    const p = meshes[id].attributes.position
    const c = Math.cos(yaw), s = Math.sin(yaw)
    let buried = false, exposed = false
    for (let i = 0; i < p.count; i++) {
      const X = x + sx * p.getX(i) * c + sz * p.getZ(i) * s
      const Y = y + sy * p.getY(i)
      const Z = z + sz * p.getZ(i) * c - sx * p.getX(i) * s
      if (X <= falls.x && Y > falls.y) assert(Math.abs(Z - falls.z) > .6)
      if (buried && exposed) continue
      if (Y < land(X, Z)) buried = true
      else exposed = true
    }
    assert(buried && exposed, id + ' at ' + [x, z])
  }
  assert(blocks > 8 && fragments > 20)
  const source = falls.x + Math.min(...colliders.map(o =>
    o.shape.face(falls.x, falls.z, 1, 0, falls.y + falls.drop + .1)))
  assert(source > falls.x + 1 && source < falls.x + 1.6)
})

test('the trailing ferns anchor on exposed rock faces and leave the flow open', () => {
  creekPlants(env)
  const mesh = objects.find(o => o.name === 'Ferns in spring fractures')
  const { hinge, position } = mesh.geometry.attributes
  let previous, roots = 0
  for (let i = 0; i < position.count; i++) {
    assert(Math.abs(position.getZ(i) - falls.z) > .55)
    assert(position.getY(i) > falls.y)
    const x = hinge.getX(i), y = hinge.getY(i), z = hinge.getZ(i)
    if (previous === x) continue
    previous = x
    roots++
    const first = Math.min(...colliders.map(o => o.shape.face(12, z, 1, 0, y)))
    assert(Math.abs(12 + first - x) < .009)
  }
  assert(roots > 24)
})

function wade(x, z, yaw) {
  const player = new Walker(colliders, () => {}, () => {}, (x, z) => creekAt(x, z).level)
  return Object.assign(player, { x, z, y: land(x, z) + 1.62, yaw, heading: yaw })
}

test('wading into each shelf waits for Jump before climbing to the feeder', () => {
  for (const [x, z, yaw, hz, forward] of [
    [fallsView[0], fallsView[1], fallsView[2], 60, 1],
    [pool.x, 21.84, -Math.PI / 2, 30, 0.52],
    [pool.x, 22, -Math.PI / 2, 60, 1],
    [pool.x, 22.12, -Math.PI / 2, 30, 0.52],
    [pool.x, 22.25, -Math.PI / 2, 60, 1],
  ]) {
    const p = wade(x, z, yaw)
    const supports = []
    const grips = [landing, falls.x - 1, falls.x - 0.45]
    let t = 0, entered = false
    while (p.x < falls.x + 0.16 && t < 10) {
      const { x, y, z, climb } = p
      t += 1 / hz
      p.move({ forward, side: 0 }, 1 / hz, t)
      if (Math.abs(p.x - landing) < 0.1 && Math.abs(p.z - falls.z) < 0.4) entered = true
      assert(!p.airborne && !p.swimming)
      assert(Math.hypot(p.x - x, p.z - z) * hz < 3 && Math.abs(p.y - y) * hz < 3)
      if (!climb) {
        assert(!p.climb)
        // Request the first hold under the falling water, then each
        // shelf as it comes into reach or stops forward movement.
        if (p.x >= grips[supports.length] || (p.x === x && p.z === z)) {
          assert(p.jump(t))
          assert(p.climb?.cascade)
        }
      } else if (!p.climb) {
        const [u, v] = locate(climb, climb.end)
        const floor = Math.max(land(u, v), ...colliders.map(o => o.shape.height(u, v)))
        assert(Math.abs(climb.base + climb.rise - floor) < 1e-5)
        assert(Math.hypot(u - p.x, v - p.z) < 0.05)
        supports.push(floor)
      }
    }
    assert(entered && p.x >= falls.x + 0.16)
    assert(supports.some(y => y > 0.9 && y < 1.3))
    assert(supports.some(y => y > 1.5 && y < 1.9))
    assert(standingHeight(p) > 2.1 && creekAt(p.x, p.z).depth > 0.02)
    for (let i = 0; i < hz * 4 && p.x > pool.x + 0.5; i++) {
      t += 1 / hz
      p.move({ forward: -1, side: 0 }, 1 / hz, t)
      assert(!p.climb)
    }
    assert(p.x < pool.x + 0.6 && !p.support && !p.airborne && p.depth > 0.15)
  }
})

test('a wader can wait under the falling water or back out of the first grip', () => {
  const p = wade(pool.x, pool.z, -Math.PI / 2)
  let t = 0
  function move(forward) {
    t += 1 / 60
    p.move({ forward, side: 0 }, 1 / 60, t)
  }
  // Release a little early to coast to a stop under the falling water.
  while (p.x < landing - 0.1 && t < 3) move(1)
  for (let i = 0; i < 45; i++) move(0)
  assert(!p.climb && !p.airborne)
  assert(p.jump(t))
  assert.equal(p.climb?.kind, 'mantle')
  const { x, z } = p.climb
  for (let i = 0; i < 8; i++) move(1)
  while (p.climb && t < 4) move(-1)
  assert(!p.climb && !p.support)
  for (let i = 0; i < 30; i++) move(0)
  assert(Math.hypot(p.x - x, p.z - z) < 0.02 && Math.abs(p.x - landing) < 0.1)
  assert(!p.climb && !p.airborne)
})

test('holding forward at the falls never starts a mantle without Jump', () => {
  const p = wade(pool.x, pool.z, -Math.PI / 2)
  for (let i = 1; i <= 180; i++) {
    p.move({ forward: 1, side: 0 }, 1 / 60, i / 60)
    assert(!p.climb && !p.airborne && !p.support)
  }
  assert(p.x > landing && p.x < falls.x - 1)
  assert(p.jump(3) && p.climb?.cascade)
})
