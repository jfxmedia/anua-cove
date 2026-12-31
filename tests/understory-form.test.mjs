import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3, Line3 } from 'three'
import { mats } from '../src/island.js'
import { plantSize } from '../src/fronds.js'
import { bananas } from '../src/musa.js'
import { thicket } from '../src/thicket.js'

function garden() {
  const meshes = []
  const pivots = []
  return {
    colliders: [], meshes, pivots,
    brush: {
      register(x, y, z) { return pivots.push(new Vector3(x, y, z)) },
      sample() {},
    },
    material() {},
    add(geometry) {
      const mesh = { geometry, userData: {} }
      meshes.push(mesh)
      return mesh
    },
  }
}

test('a mature parlor palm carries six short independently hinged fronds on one slender cane', () => {
  const env = garden()
  const stats = thicket(env, [], [[139, 15, 1.72, 3]])
  assert.equal(stats.palms, 1)
  assert.equal(env.colliders.length, 1)
  assert.equal(env.pivots.length, 6)
  const cane = env.meshes.find(m => m.name === 'Woody lianas').geometry
  cane.computeBoundingBox()
  const size = cane.boundingBox.getSize(new Vector3())
  assert(size.y > 1 && size.x < 0.02 && size.z < 0.02)
  const { position, hinge } = env.meshes.find(m => m.name === 'Understory palms').geometry.attributes
  const points = env.pivots.map(() => [])
  for (let i = 1; i < position.count; i += 3)
    points[hinge.getW(i) - 1].push(new Vector3().fromBufferAttribute(position, i))
  for (const [i, line] of points.entries()) {
    assert(line[0].distanceTo(env.pivots[i]) < 1e-5)
    assert(Math.abs(line[0].y - cane.boundingBox.max.y) < 0.12)
    let length = 0
    for (let j = 1; j < line.length; j++) length += line[j].distanceTo(line[j - 1])
    assert(length > 0.35 && length < 0.71)
  }
  assert(points[0].at(-1).y > points.at(-1).at(-1).y + 0.4)
})

test('banana hands emerge from the curved stalk even on tilted mothers', () => {
  const env = garden()
  bananas(env)
  const { position, shade } = env.meshes[0].geometry.attributes
  function ring(start, sides) {
    const center = new Vector3()
    for (let i = start; i < start + sides; i++)
      center.add(new Vector3().fromBufferAttribute(position, i))
    return center.divideScalar(sides)
  }
  let bunches = 0
  for (let i = 0; i < position.count; i++) {
    if (Math.abs(shade.getX(i) / shade.getY(i) - 0.57 / 1.06) > 0.001) continue
    const stalk = Array.from({ length: 15 }, (_, j) => ring(i - (15 - j) * 8, 7))
    for (let finger = 0; finger < 50; finger++, i += 36) {
      const root = ring(i, 5)
      const distances = stalk.slice(1).map((end, j) =>
        new Line3(stalk[j], end).closestPointToPoint(root, true, new Vector3()).distanceTo(root))
      assert(Math.min(...distances) < 0.015)
    }
    bunches++
  }
  assert.equal(bunches, mats.filter(m => m[6]).length)
})

test('scanned shrubs mature at species-specific scales without shrinking young clumps', () => {
  for (const [id, height, limit] of [['arum', 0.5, 0.64], ['calathea', 0.424, 0.76], ['fern', 0.428, 0.86]]) {
    assert.deepEqual(plantSize(id, 0, 0, 0.65), [0.65, 0.65, 0.65])
    const mature = plantSize(id, 0, 0, 4)[1]
    assert(mature > plantSize(id, 0, 0, 1.1)[1])
    assert(height * mature < limit)
  }
})
