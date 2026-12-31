import assert from 'node:assert/strict'
import test from 'node:test'
import { Vector3 } from 'three'
import { epiphytes } from '../src/epiphytes.js'
import { atlasSize, plates } from '../src/herbarium.js'
import { forestFloor } from '../src/forest-floor.js'
import { land } from '../src/coast.js'
import { dunes } from '../src/dunes.js'

function bed() {
  const axes = [null]
  return {
    colliders: [],
    axes,
    brush: {
      register(x, y, z, flex) { return axes.push({ flex, points: [] }) - 1 },
      sample(id, x, y, z) { axes[id].points.push(new Vector3(x, y, z)) },
    },
    material() {},
    add(g) {
      assert.equal(this.mesh, undefined)
      return (this.mesh = { geometry: g, userData: {} })
    },
  }
}

test('air plant sheaths close into narrow blades and the tank rosette holds broader straps', () => {
  // The two hand-planted rosettes on one side of the crossing. A single
  // four-sided bark ring is enough to exercise the real attachment code.
  const bark = []
  for (const y of [0, 5]) for (let i = 0; i <= 4; i++)
    bark.push(-1.85 + 0.2 * Math.cos(i * Math.PI / 2), y, 14 + 0.2 * Math.sin(i * Math.PI / 2))
  const env = bed()
  const trunk = { x: -1.85, z: 14, h: 5, start: 0, sides: 4, rings: 1, bark }
  epiphytes(env, [], [trunk])
  const { position, hinge } = env.mesh.geometry.attributes
  const at = i => new Vector3().fromBufferAttribute(position, i)
  const leaves = { air: 0, tank: 0 }
  for (let i = 0; i < hinge.count; i++) {
    const id = hinge.getW(i)
    if (!id || (i && id === hinge.getW(i - 1))) continue
    const { flex, points } = env.axes[id]
    const width = row => at(i + row * 3).distanceTo(at(i + row * 3 + 2))
    if (flex === 0.47) {
      assert(width(1) > 0.025 && width(5) > 0.002 && width(5) < 0.007)
      assert(at(i + 31).distanceTo(points.at(-1)) < 0.00001)
      leaves.air++
    }
    if (flex === 0.54) {
      assert(width(0) > width(4) && width(4) > 0.033 && width(4) < 0.047)
      assert(at(i + 28).distanceTo(points.at(-1)) < 0.00001)
      leaves.tank++
    }
  }
  assert.deepEqual(leaves, { air: 13, tank: 21 })
})

test('maidenhair has a long bare stalk and spikemoss contacts follow the soil', () => {
  const env = bed()
  const stats = forestFloor(env, [])
  const { uv, hinge } = env.mesh.geometry.attributes
  const stipe = (plates.maidenhair[1] + 8 + (plates.maidenhair[3] - 16) * 0.19) / atlasSize
  let fans = 0, tips = 0
  for (let i = 0; i < uv.count; i++) {
    if (uv.getY(i) !== 8 / atlasSize) continue
    if (uv.getX(i) === (plates.maidenhair[0] + 8) / atlasSize) {
      assert(uv.getY(i + 6) < stipe && uv.getY(i + 9) > stipe)
      fans++
    }
    if (uv.getX(i) === (plates.spike[0] + 8) / atlasSize) {
      const p = env.axes[hinge.getW(i)].points.at(-1)
      const height = p.y - land(p.x, p.z)
      assert(height > 0 && height < 0.1)
      tips++
    }
  }
  assert(fans > 0 && tips > 0)
  assert.equal(fans, 7 * stats.maidenhairs)
  assert.equal(tips, 5 * stats.spikemoss)
})

test('low cocoplum has close-set small leaves while sea grape lobes extend behind the stalk', () => {
  const env = bed()
  const stats = dunes(env, null, [[254, -93.2, 2.05]])
  const { uv, position, hinge } = env.mesh.geometry.attributes
  const at = i => new Vector3().fromBufferAttribute(position, i)
  let small = 0, large = 0
  for (let i = 1; i < uv.count; i++) {
    if (hinge.getW(i) || Math.abs(uv.getY(i) - 0.01) > 1e-6) continue
    const u = uv.getX(i)
    if (u === 0.25) {
      const length = at(i).distanceTo(at(i + 9))
      assert(length > 0.039 && length < 0.083)
      small++
    } else if (u === 0.75) {
      const axis = at(i + 12).sub(at(i))
      assert(axis.length() > 0.126 && axis.length() < 0.248)
      const lobes = at(i - 1).lerp(at(i + 1), 0.5).sub(at(i))
      assert(lobes.dot(axis) < 0)
      large++
    }
  }
  assert.equal(small, 72 * stats.icaco)
  assert.equal(large, 144 * stats.uvifera)
})
