import test from 'node:test'
import assert from 'node:assert/strict'
import { BoxGeometry, Matrix4, Mesh, Raycaster, Scene, Vector3 } from 'three'
import { cliffRocks } from '../src/cliff-rocks.js'
import { land } from '../src/coast.js'
import { indexObstacles, nearby } from '../src/collisions.js'
import { grid, scenery, series } from '../src/geometry.js'
import { cliffWidth, cliffX, summit } from '../src/headland.js'
import { contactOffset, trackRock } from '../src/rock-floor.js'
import { sinkStone } from '../src/thrown-rock.js'
import { rockShape } from '../src/rock-shape.js'
import { floorSample } from '../src/trail-floor.js'

// A piece of the southern escarpment at the game's native grid spacing.
const x = series(630, 660, 50), z = series(-30, 20, 100)
const patches = [{ x, z, points: grid(x, z, land).attributes.position }]

function coast(compact) {
  const scene = new Scene(), colliders = []
  const env = scenery(scene, { multisample: { value: 1 } }, { tex: {}, meshes: {} }, {}, colliders, compact)
  env.floorPatches = patches
  cliffRocks(env)
  indexObstacles(colliders)
  return { batches: scene.children, colliders }
}

test('the same fractured shoreline is instanced and distance culled on both profiles', () => {
  const { batches, colliders } = coast(false)
  const mobile = coast(true)
  assert.equal(mobile.colliders.length, colliders.length)
  assert.equal(mobile.batches.length, batches.length)
  assert.ok(batches.length <= 8)
  const levels = new Set()
  const position = new Vector3(), matrix = new Matrix4()
  let seatedOnMesh = false
  for (const [index, mesh] of batches.entries()) {
    assert.ok(mesh.isInstancedMesh && mesh.material.defines.RANGE_FADE)
    assert.deepEqual(mesh.instanceMatrix.array, mobile.batches[index].instanceMatrix.array)
    levels.add(mesh.userData.foliageRange)
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, matrix)
      const { x, y, z } = position.setFromMatrixPosition(matrix)
      assert.ok(z >= -174 && z <= 257)
      assert.ok(x >= cliffX(z) && x <= cliffX(z) + cliffWidth(z) + 3)
      const bed = floorSample(patches, x, z)?.y ?? land(x, z)
      if (Math.abs(bed - land(x, z)) > .1) seatedOnMesh = true
      // The GPU stores metre coordinates as floats on a very steep slope.
      assert.ok(Math.abs(bed - y) < .01)
    }
  }
  assert.ok(levels.size >= 3)
  assert.ok(seatedOnMesh)
  assert.ok(colliders.some(o => o.bottom > 40))
  assert.ok(colliders.some(o => o.bottom < 0 && o.top > 0))
  assert.ok(colliders.every(o => o.top < summit.y))
  assert.equal(nearby(colliders, 0, 0).length, 0)
})

test('ledge tops and handholds use the rendered fracture, including its tilt', () => {
  const { batches, colliders } = coast(false)
  const ray = new Raycaster(), centre = new Vector3()
  for (const batch of batches) {
    if (!batch.layers.isEnabled(1)) continue
    const rock = new Mesh(batch.geometry, batch.material)
    for (let i = 0; i < batch.count; i += 13) {
      batch.getMatrixAt(i, rock.matrixWorld)
      const { x, y, z } = centre.setFromMatrixPosition(rock.matrixWorld)
      const o = nearby(colliders, x, z).find(q => Math.hypot(q.x - x, q.z - z) < .0001)
      assert.ok(o && o.bottom < y && o.top > y)
      ray.ray.origin.set(x, o.top + 1, z)
      ray.ray.direction.set(0, -1, 0)
      const floor = ray.intersectObject(rock)[0].point.y
      assert.ok(Math.abs(o.shape.height(x, z) - floor) < .001)
      ray.ray.origin.set(x + 12, y, z)
      ray.ray.direction.set(-1, 0, 0)
      const side = ray.intersectObject(rock)[0].distance
      assert.ok(Math.abs(o.shape.face(x + 12, z, -1, 0, y) - side) < .001)
    }
  }
})

test('a slab overhead leaves the lower tread usable only while the body fits', () => {
  const base = land(0, 10) + 1
  const geometry = new BoxGeometry(2, .2, 2)
  function ledge(top) {
    const shape = rockShape(geometry, 0, top - .1, 10, 1, 0)
    return { x: 0, z: 10, a: 0, rx: 1, rz: 1, top, bottom: shape.bounds.min.y, shape }
  }
  function walk(clearance, rise, pose = {}) {
    const tread = ledge(base + rise)
    const roof = ledge(base + clearance + .2)
    const p = { x: .04, z: 10, y: base + 1.62, colliders: [roof, tread], ...pose }
    trackRock(p, 0, 10, base, 1 / 60)
    if (p.x > 0) assert.equal(p.support, tread)
    return p.x
  }
  assert.equal(walk(2.1, .1), .04)
  assert.equal(walk(1.6, 0), 0)
  assert.equal(walk(1.9, .25), 0)
  assert.equal(walk(2.1, 0, { airborne: true, lift: .6, y: base + 2.22 }), 0)
  assert.equal(walk(1, 0, { swimming: true, y: base + .4 }), .04)
})

test('a projecting slab cannot hide the lip below a shoe or repel a submerged pebble', () => {
  const x = 670, z = 94, ground = land(x, z)
  const roof = { bottom: 1, shape: { height: () => 2 } }
  const step = { shape: { height: (_, v) => ground + (v < z ? .18 : 0) } }
  assert(contactOffset({ colliders: [roof, step] }, x, z, 0, 1, ground) > 0)
  const rock = { x, z, y: -.5, vx: 1, vy: -1, vz: 0, radius: .05, spin: 0, angleX: 0, immersed: 1 }
  sinkStone(rock, 1 / 60, 0, { colliders: [roof], surface: () => 0 })
  assert(rock.x > x && rock.vx > 0 && rock.y < -.5)
})
