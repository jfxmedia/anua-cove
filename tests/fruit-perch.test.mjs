import assert from 'node:assert/strict'
import test from 'node:test'
import { DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three'
import { inCove } from '../src/grackle-flight.js'
import { ridgeTrees } from '../src/ridge-trees.js'

test('sea-grape feeding sites sit on wood and face a reachable fruiting leaf socket', () => {
  const sockets = []
  const wood = []
  const env = {
    colliders: [],
    meshes: {},
    floorPatches: [],
    material() {},
    batch(id, material, x, y, z) {
      if (id.startsWith('ridge-1')) sockets.push(new Vector3(x, y, z))
    },
    add(g) {
      const mesh = new Mesh(g, new MeshBasicMaterial({ side: DoubleSide }))
      wood.push(mesh)
      return mesh
    },
    flush() {},
  }
  ridgeTrees(env, null, true)
  const sites = env.birdPerches.filter(({ x, z }) => inCove(x, z))
  assert.equal(new Set(sites.map((p) => p.crown)).size, 1)
  assert(sites.every((p) => p.species === 'sea-grape' && p.crown))
  assert.equal(sites.filter((p) => p.y < 1.5).length, 3)
  const canopy = sites.filter((p) => p.y > 1.6)
  assert(canopy.length >= 4)
  assert.equal(canopy.filter((p) => p.fruit).length, 2)
  for (const { x, y, z, yaw, slope, fruit } of canopy) {
    const c = Math.cos(yaw), s = Math.sin(yaw)
    for (const side of [-0.014, 0.014]) {
      const foot = new Vector3(x + c * side, y - side * slope, z - s * side)
      const ray = new Raycaster(foot, new Vector3(0, -1, 0), 0, 0.03)
      ray.ray.origin.y += 0.015
      assert(ray.intersectObjects(wood).some((hit) => Math.abs(hit.distance - 0.015) < 0.006))
    }
    if (!fruit) continue
    assert(sockets.some((socket) => socket.equals(fruit)))
    const target = new Vector3(x + s * 0.105, y + 0.085, z + c * 0.105)
    assert(fruit.y > target.y && target.distanceTo(fruit) < 0.14)
    assert(Math.abs((fruit.x - x) * c - (fruit.z - z) * s) < 0.02)
  }
})
