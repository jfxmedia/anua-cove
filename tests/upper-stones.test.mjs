import assert from 'node:assert/strict'
import test from 'node:test'
import { Matrix4, Scene } from 'three'
import { Walker } from '../src/physics.js'
import { creekRows, creekWater } from '../src/creek-water.js'
import { land } from '../src/coast.js'
import { scenery } from '../src/geometry.js'
import { course, stationAt } from '../src/upper-course.js'
import { obstacles } from '../src/upper-obstacles.js'
import { upperStones } from '../src/upper-stones.js'

function reach(compact) {
  const scene = new Scene(), colliders = []
  const rocks = { captureCoast() { assert.fail('the creek must not enter the tidal rock survey') } }
  const env = scenery(scene, { multisample: { value: !compact } }, { tex: {}, meshes: {} },
    { rocks }, colliders, compact)
  upperStones(env)
  return { colliders, batches: scene.children }
}
const { colliders, batches } = reach(false)

test('the two profiles use the same tilted limestone and water planes, with gravel confined to nearby draws', () => {
  const mobile = reach(true)
  assert.equal(colliders.length, mobile.colliders.length)
  assert.equal(batches.length, mobile.batches.length)
  assert(batches.length <= 6)
  const matrix = new Matrix4()
  let solid = 0, chips = 0
  for (const [i, mesh] of batches.entries()) {
    assert.deepEqual(mesh.instanceMatrix.array, mobile.batches[i].instanceMatrix.array)
    assert.deepEqual(mesh.instanceColor.array, mobile.batches[i].instanceColor.array)
    assert(mesh.material.defines.LIMESTONE && mesh.material.defines.TUFA)
    if (!mesh.layers.isEnabled(1)) {
      assert(!mesh.layers.isEnabled(2) && mesh.userData.foliageRange <= 30)
      chips += mesh.count
      continue
    }
    solid += mesh.count
    for (let j = 0; j < mesh.count; j++) {
      mesh.getMatrixAt(j, matrix)
      const [x, , z] = matrix.elements.slice(12)
      const rock = colliders.find(o => Math.hypot(x - o.x, z - o.z) < .0001)
      assert(rock?.upper && rock.shape && mesh.instanceColor.getX(j) < 0)
    }
  }
  assert(solid === colliders.length && solid > obstacles.length && chips > solid)
})

test('rapid boulders interrupt steep runs more often, sharing the waterline and leaving a passage', () => {
  const steep = p => p.slope > .12
  const rocks = obstacles.filter(b => steep(stationAt(b.s)))
  assert(rocks.length / obstacles.length > 1.25 * course.filter(steep).length / course.length)
  for (const b of obstacles) {
    const p = stationAt(b.s)
    const o = colliders.find(o => o.x === b.x && o.z === b.z)
    assert(o.bottom < land(b.x, b.z) && o.shape.height(b.x, b.z) > p.level)
    assert(Math.abs(o.top - b.top) < 1e-5)
    // The hydraulic disk approximates the actual irregular waterline.
    let radius = 0
    for (let i = 0; i < 16; i++) {
      const x = Math.cos(i * Math.PI / 8), z = Math.sin(i * Math.PI / 8)
      radius += (1 - o.shape.face(b.x + x, b.z + z, -x, -z, p.level)) / 16
    }
    assert(Math.abs(radius - b.r) < .18 * b.r)
    const dx = -p.tz * Math.sign(b.side), dz = p.tx * Math.sign(b.side)
    const open = o.shape.face(p.x - p.width * dx, p.z - p.width * dz, dx, dz, p.level)
    assert(open > .43 && open < p.width * 2)
  }
})

test('water emerges from under the limestone roof and the last cross-section stays hidden', () => {
  const end = course.at(-1), mouth = stationAt(end.s - .76)
  for (const side of [-.14, 0, .09]) {
    const x = mouth.x - side * mouth.tz, z = mouth.z + side * mouth.tx
    const cover = colliders.filter(o => o.shape.height(x, z) > mouth.level)
    assert(land(x, z) < mouth.level && cover.length && cover.every(o => o.bottom > mouth.level))
  }
  for (let d = -end.width; d <= end.width; d += .025) {
    const x = end.x - end.tz * d, z = end.z + end.tx * d
    assert(colliders.some(o => o.bottom < end.level && o.shape.height(x, z) > end.level))
  }
})

test('wading off the bank into the boulder run picks up downstream momentum', () => {
  const image = { width: 516, height: creekRows, data: new Uint8Array(516 * creekRows * 4) }
  const field = creekWater({ image, userData: { updateRects: new Map() } })
  const p = new Walker(colliders, () => {}, () => {}, (x, z, t) => field.level(x, z, 0, t))
  const x = 163.37, z = 45.76
  Object.assign(p, { x, z, y: land(x, z) + 1.62, yaw: -1.14 })
  assert(land(x, z) > field.level(x, z, 0, 8.2))
  for (let i = 1; i <= 165; i++) {
    p.move({ forward: 1, side: 0 }, 1 / 60, 8.2 + i / 60)
    assert(!p.swimming && !p.airborne)
  }
  assert(p.x > x + 1.4 && p.depth > .09 && p.currentX < -.3)
})
