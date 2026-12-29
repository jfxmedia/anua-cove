import assert from 'node:assert/strict'
import test from 'node:test'
import { land, placements, rng } from '../src/coast.js'
import { inCove } from '../src/grackle-flight.js'
import { constrainRange, inRange, rangePerches, rangePatches } from '../src/grackle-range.js'
import { ridgeTrees } from '../src/ridge-trees.js'
import { birdHabitat } from '../src/shore-bird.js'
import { channelWeight, head } from '../src/spring-layout.js'
import { palms } from '../src/vegetation.js'

test('extended flight controls stay inside the points and stop just inside the jungle', () => {
  for (const x of [-40, -19, -4, 0, 14, 35]) {
    for (const z of [-35, -12, 3, 17, 28]) {
      const p = constrainRange(x, z)
      assert(inRange(p.x, p.z, 0.099))
      if (inRange(x, z, 0.1)) assert(Math.hypot(p.x - x, p.z - z) < 1e-8)
    }
  }
})

test('feeding patches cross the dry fan, continue onto both points and follow the lower trail', () => {
  const patches = rangePatches(() => true, land)
  assert(patches.length >= 20 && patches.length <= 35)
  assert.deepEqual(
    rangePatches(() => true, land),
    patches,
  )
  for (const [i, p] of patches.entries()) {
    for (const q of patches.slice(i + 1)) assert(Math.hypot(q.x - p.x, q.z - p.z) > 3)
  }
  assert(patches.some((p) => p.zone === 'edge' && p.z > 14))
  assert(patches.some((p) => p.zone === 'point' && p.x < -16))
  assert(patches.some((p) => p.zone === 'point' && p.x > 14))
  assert(patches.some((p) => p.zone === 'cove' && inCove(p.x, p.z)))
  for (const p of patches) {
    assert.equal(p.y, land(p.x, p.z))
    for (let i = 0; i < 16; i++) {
      const x = p.x + p.radius * Math.cos((Math.PI * i) / 8)
      const z = p.z + p.radius * Math.sin((Math.PI * i) / 8)
      assert(inRange(x, z))
      assert(land(x, z) > head(z) * channelWeight(x, z) + 0.09)
      assert(Math.abs(land(x, z) - p.y) < 0.3 * p.radius)
    }
  }
  assert.equal(rangePatches(() => false, land).length, 0)
  assert.equal(
    rangePatches(
      () => true,
      () => -1,
    ).length,
    0,
  )
})

test('a new opening can be discovered and a blocked approach can rule it out', () => {
  const bed = () => 1
  const clearing = (x, z) => Math.hypot(x + 2.2, z - 10.7) < 2.1
  const patches = rangePatches(clearing, bed)
  assert(patches.length > 0 && patches.every((p) => clearing(p.x, p.z)))
  assert.deepEqual(
    rangePatches(clearing, bed, () => true),
    [],
  )
  const crown = { x: 0, y: 8, z: 10 }
  const east = { type: 'palm', crown, x: 3, y: 8, z: 10, slope: 0 }
  const west = { ...east, x: -2.9 }
  const sites = rangePerches([east, west], (x) => x > 3.5)
  assert.equal(sites.length, 1)
  assert.equal(sites[0].x, west.x)
})

test('real coconut ribs offer exposed perches at both points and over the jungle path', () => {
  const env = {
    colliders: [],
    floorPatches: [],
    meshes: {},
    batch() {},
    flush() {},
    compact: false,
    material() {},
    swash: { brush() {} },
    add() {
      return { userData: {} }
    },
  }
  // Keep the planting sequence while releasing each crown mesh after sampling.
  const random = rng(778)
  for (const tree of placements().palms) palms(env, [tree], random, [], [])
  ridgeTrees(env, null, true)
  const near = birdHabitat(env.colliders, env.birdPerches)
  assert(near.perches.every((p) => inCove(p.x, p.z)))
  const { perches, patches } = birdHabitat(env.colliders, env.birdPerches, land, {
    trunks: env.birdTrunks,
  })
  assert(perches.some((p) => p.zone === 'point' && p.x < -17 && p.z < -8))
  assert(perches.some((p) => p.zone === 'point' && p.x > 10 && p.z < -8))
  assert(perches.some((p) => p.zone === 'edge' && p.y > 11 && p.z > 14))
  assert(patches.some((p) => p.shade > 0.5) && patches.some((p) => p.shade === 0))
  assert.equal(perches.filter((p) => p.fruit).length, 2)
  const crowns = new Set(perches.map((p) => p.crown))
  assert(crowns.size > 10)
  for (const c of crowns) assert(perches.filter((p) => p.crown === c).length <= 2)
  for (const p of perches) {
    assert(p.shade >= 0 && p.shade <= 1)
    if (p.type !== 'palm') continue
    assert(
      env.birdPerches.some((original) => original.crown === p.crown && original.sample === p.sample),
    )
    for (let frame = 0; frame < 120; frame++) {
      const q = p.sample(frame / 6)
      assert(inRange(q.x, q.z))
    }
  }
})

test('a talus pile offers its highest foothold without drawing the bird beyond the point', () => {
  const rock = { type: 'rock', x: -17, z: -8, y: 2 }
  const sites = rangePerches([rock, { ...rock, x: -18, y: 3 }, { ...rock, x: -27, y: 4 }])
  assert.deepEqual(sites, [{ ...rock, x: -18, y: 3, zone: 'point', shade: 0 }])
})
