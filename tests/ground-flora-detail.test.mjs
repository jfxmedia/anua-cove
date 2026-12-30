import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { foliageBed } from '../src/botany.js'
import { forestFloor } from '../src/forest-floor.js'
import { land } from '../src/coast.js'
import { atlasSize, plates } from '../src/herbarium.js'

function fixture() {
  let mesh
  const env = {
    colliders: [],
    material: () => null,
    add: geometry => (mesh = { geometry, userData: {} }),
  }
  return { env, geometry: () => mesh.geometry }
}

test('litter conforms to each terrain sample relative to its root, even when pitched and rolled', () => {
  const root = new Vector3(-1.4, land(-1.4, 27.3) + 0.02, 27.3)
  const make = ground => {
    const f = fixture()
    const { leaf, finish } = foliageBed(f.env)
    leaf(root, 'fallen', 0.37, 0.27, 0.06, 0.13, 0.66, [1, 1, 1],
      { steps: 3, flex: 0, ground, roll: 0.44, twist: 0.53 })
    finish('test litter', 11, false)
    return f.geometry().attributes.position
  }
  const flat = make(false), draped = make(true)
  let maxRelief = 0
  for (let i = 0; i < flat.count; i++) {
    const x = flat.getX(i), z = flat.getZ(i)
    const relief = land(x, z) - land(root.x, root.z)
    maxRelief = Math.max(maxRelief, Math.abs(relief))
    assert.equal(draped.getX(i), x)
    assert.equal(draped.getZ(i), z)
    assert.ok(Math.abs(draped.getY(i) - flat.getY(i) - relief) < 1e-5)
  }
  assert.ok(maxRelief > 0.002, 'non-flat terrain really exercises the drape')
})

test('in the seeded forest, maidenhair stalk bases are darker than their green blades; spikemoss is not', () => {
  const f = fixture()
  forestFloor(f.env, [])
  const { uv, shade } = f.geometry().attributes
  let ferns = 0, moss = 0
  for (let i = 0; i < uv.count; i++) {
    // First vertex in the basal row of each plate, not the green blade above it.
    if (uv.getY(i) !== 8 / atlasSize) continue
    const u = uv.getX(i)
    const fern = u === (plates.maidenhair[0] + 8) / atlasSize
    const spike = u === (plates.spike[0] + 8) / atlasSize
    if (!fern && !spike) continue
    const next = i + (fern ? 3 : 2)
    // Red-to-green ratio factors out the identical longitudinal brightness gradient.
    const rootRatio = shade.getX(i) / shade.getY(i)
    const nextRatio = shade.getX(next) / shade.getY(next)
    if (fern) {
      assert.ok(shade.getY(i) < 0.22 * shade.getY(next))
      assert.ok(rootRatio > 1.8 * nextRatio)
      ferns++
    } else {
      assert.ok(Math.abs(rootRatio - nextRatio) < 1e-5)
      moss++
    }
  }
  assert.ok(ferns > 100 && moss > 100)
})
