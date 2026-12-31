import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Scene, Mesh, Vector3 } from 'three'
import { motionTag } from '../gpu/motion-inputs.js'
import { land } from '../src/coast.js'
import { indexObstacles } from '../src/collisions.js'
import { creekAt } from '../src/jungle-creek.js'
import { Spring } from '../src/spring.js'
import { birdHabitat } from '../src/shore-bird.js'
import { kingfisher } from '../src/kingfisher.js'
import { riverPerches } from '../src/river-perches.js'
import { createRiverBirds } from '../src/river-birds.js'

const player = { x: 5.12, y: 1.67, z: 6.67 }
function setup() {
  const world = new Scene(), spring = new Spring(), colliders = [], hits = []
  const perches = riverPerches({
    colliders, material: () => undefined, add: (g) => new Mesh(g),
  })
  indexObstacles(colliders)
  const habitat = birdHabitat(colliders, [], land, { spring })
  habitat.impact = (...a) => hits.push(a)
  const creek = { level: (x, z) => creekAt(x, z).level }
  const swash = { spring, creek, level: (x, z, t) => z > 18 ? creek.level(x, z) : spring.level(x, z, t) }
  const river = createRiverBirds(world, {}, perches, swash, habitat)
  return { river, world, hits, habitat, perches }
}

test('a connected hunt carries the same fish from live water into the bill and throat', () => {
  const { river, world, hits, habitat, perches } = setup()
  const [king] = river.birds
  assert(habitat.blocked(3.76, 1, 9.36))
  for (const p of perches.hunting) assert(!habitat.blocked(p.x, p.y, p.z))
  assert.deepEqual(river.birds.map(b => b.species), ['kingfisher', 'kiskadee', 'kiskadee'])
  const states = new Set()
  let contact, prey, gulp, previous
  for (let i = 0; i <= 420; i++) {
    const t = 2.22 + i / 60
    river.step(t, player, 8.5)
    states.add(king.state)
    if (king.catchId != null) {
      prey ??= river.fish[king.catchId]
      assert(!prey.active && king.catchId === prey.id)
      const m = king.preyMatrix, grip = new Vector3().setFromMatrixPosition(m)
      if (!contact) {
        contact = river.splash
        assert(Math.abs(contact.at - t) < 1e-6 && grip.y < contact.y)
        assert(grip.distanceTo(prey) < 0.04)
        assert(world.getObjectByName('Creek mollies').layers.isEnabled(2))
      }
      if (previous) assert(grip.distanceTo(previous) < 0.18)
      previous = grip
      if (king.swallow > 0.95) gulp = m.determinant()
    }
  }
  assert(contact && gulp > 0 && gulp < 0.005)
  assert.equal(king.events.swallowed, 1)
  assert.equal(hits.filter(a => a[2] === contact.at).length, 1)
  assert.deepEqual([...states], ['watch', 'focus', 'dive', 'strike', 'rise', 'handle', 'dry'])
  assert(river.birds.slice(1).some(b => b.events.replies))
  assert(river.birds.slice(1).some(b => b.events.sallies))
  assert(!world.getObjectByName('Creek mollies').layers.isEnabled(2))
  for (const mesh of world.children) {
    assert.equal(motionTag(mesh), 0)
    assert(mesh.material.depthWrite && mesh.material.sunPass.depthWrite)
    assert.equal(mesh.material.vertexShader, mesh.material.sunPass.vertexShader)
    assert(mesh.instanceMatrix.array.every(Number.isFinite))
    if (mesh.visible) assert(mesh.boundingSphere.radius > 0 && mesh.boundingSphere.radius < 20)
  }
})

test('pause, rate changes, leaving the stream and night do not replay a catch or a call', () => {
  const { river, hits, world } = setup()
  const snapshot = () => JSON.stringify([river.birds.map(b =>
    [b.x, b.y, b.z, b.state, b.events, b.preyMatrix?.elements]), river.fish, hits])
  for (let i = 0; i <= 99; i++) river.step(2.22 + i / 30, player, 8.5)
  const saved = snapshot()
  river.step(5.52, player, 8.5)
  assert.equal(snapshot(), saved)
  river.reset()
  hits.length = 0
  for (let i = 0; i <= 198; i++) river.step(2.22 + i / 60, player, 8.5)
  assert.equal(snapshot(), saved)
  river.step(6, { x: 180, z: 60 }, 8.5)
  assert(world.children.every(m => !m.visible))
  assert.equal(river.splash, null)
  hits.length = 0
  for (let i = 0; i < 90; i++) river.step(i / 10, player, 21)
  assert.equal(hits.length, 0)
  assert(river.birds.every(b => b.catchId == null && !b.voice && b.blink > 0.9))
})

test('an early escape cancels the plunge and a late dart leaves just a splash', () => {
  for (const early of [true, false]) {
    const sites = [{ x: 0, y: 1, z: 0, yaw: 0 }, { x: 4, y: 1, z: 1, yaw: 0 }]
    const fish = { id: 0, active: true, x: 0, y: 0.16, z: 1, vx: 0, vz: 0 }
    const king = kingfisher(sites, { surface: () => 0 })
    let impacts = 0, escaped = false
    const hunt = { fish: [fish], level: () => 0.2, catchFish: () => assert.fail('caught an escaped fish'),
      impact: () => impacts++ }
    for (let i = 0; i <= 300; i++) {
      const b = king.bird
      if (!escaped && b.state === 'dive' && (early || b.y < 0.44)) {
        fish.x += 0.42
        escaped = true
      }
      king.step(i / 60, 1 / 60, player, true, hunt)
    }
    assert(escaped)
    assert.equal(king.bird.events.pulls, early ? 1 : 0)
    assert.equal(impacts, early ? 0 : 1)
    king.step(5.02, 0.02, { x: 0, z: 0.6 }, true, hunt)
    assert.equal(king.bird.events.alarms, 1)
    assert.equal(king.bird.voice.kind, 'rattle')
  }
})
