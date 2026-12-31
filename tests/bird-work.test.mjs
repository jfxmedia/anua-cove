import test from 'node:test'
import assert from 'node:assert/strict'
import { BoxGeometry, Group, Mesh, MeshBasicMaterial, Scene } from 'three'
import { clearLine, sightCeiling } from '../src/grackle-sight.js'
import { birdBatches } from '../src/bird-batches.js'
import { createShoreBird } from '../src/grackle.js'
import { grid } from '../src/geometry.js'

test('only clear air skips the surface test, including at cell boundaries', () => {
  const x = [-2, -0.14, 1.4, 3], z = [-2, -0.9, 1.2, 3]
  const points = grid(x, z, (a, b) => a === 1.4 && b === 1.2 ? 3 : 0).attributes.position
  const bounds = { min: { x: -1.8, z: -1.2 }, max: { x: -1.5, y: 5, z: -1 } }
  const aboveSurface = sightCeiling({ x, z, points }, [{ shape: { bounds } }])
  assert(!aboveSurface(0.1, 2, 0))
  assert(!aboveSurface(-1.5, 4.8, -1))
  assert(!aboveSurface(100, 50, 0))
  assert(!aboveSurface(10, 30, 10))
  let queries = 0
  const h = { aboveSurface, surface() { queries++; return 2 } }
  const ray = y => clearLine(h, { x: -1, y, z: 0 }, { x: 2, y, z: 0 }, 0)
  assert(ray(4))
  assert.equal(queries, 0)
  assert(!ray(1))
  assert(queries > 0)
  h.blocked = () => true
  assert(!ray(4))
  h.blocked = () => false
  h.canopy = { occluded: () => true }
  assert(!ray(4))
})

test('the distant beach sleeps without losing food memory or replaying an old call', () => {
  const flock = createShoreBird(new Scene(), {}, [], [], { level: () => -1 })
  const { brain, rigs, birds } = flock
  const at = (t, x, hour = 8.5) => flock.step(t, { x, y: 1.6, z: 0 }, hour)
  at(1, 12)
  const memory = { x: 2, z: 0 }
  brain.food.set(memory, 1)
  brain.voice = { at: 1 }
  brain.call = 0.8
  const next = brain.nextCall
  at(1.1, 228)
  at(250, 560)
  assert.equal(brain.voice, null)
  assert.equal(brain.call, 0)
  assert.equal(brain.time, 1)
  assert(rigs.every(r => !r.root.visible))
  at(251, 115)
  assert(rigs.every(r => !r.root.visible))
  at(252, 102)
  assert(rigs.every(r => r.root.visible))
  assert.equal(brain.food.get(memory), 1)
  assert.equal(brain.nextCall, next + 251)
  assert(birds.every(b => b.time === 252 && b.voice === null))
  at(254, 260)
  flock.reset()
  assert(rigs.every(r => r.root.visible))
  assert.equal(brain.time, null)
  assert.equal(brain.food.size, 0)
})

test('matrix motion leaves unchanged plumage alone and compaction preserves individual tones', () => {
  const world = new Scene(), body = new MeshBasicMaterial(), wing = new MeshBasicMaterial()
  const shape = new BoxGeometry()
  const rigs = [0, 1].map(() => {
    const root = new Group()
    root.add(new Mesh(shape, body))
    return { root }
  })
  const birds = [{ wet: 0 }, { wet: 0.4 }]
  const batches = birdBatches(world, rigs, body, wing, 'Test', [0.024, 0.097])
  const [mesh] = world.children
  batches.draw(birds)
  const { instanceColor: tint, instanceMatrix: matrices } = mesh
  const v = tint.version, m = matrices.version
  rigs[0].root.position.x = 2
  rigs[0].root.updateMatrixWorld()
  batches.draw(birds)
  assert.equal(tint.version, v)
  assert(matrices.version > m)
  rigs[0].root.visible = false
  batches.draw(birds)
  assert.equal(mesh.count, 1)
  assert.equal(tint.getY(0), Math.fround(0.097))
  assert.equal(tint.getZ(0), Math.fround(0.4))
  assert(tint.version > v)
  birds[1].wet = 0
  batches.draw(birds)
  assert.equal(tint.getZ(0), 0)
})
