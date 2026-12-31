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

const player = { x: 3.4, y: 1.67, z: 2.3 }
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
  assert.deepEqual([...states], ['watch', 'focus', 'dive', 'strike', 'rise', 'handle', 'dry', 'fly'])
  assert(!world.getObjectByName('Creek mollies').layers.isEnabled(2))
  for (let i = 421; i <= 1200; i += 6) river.step(2.22 + i / 60, player, 8.5)
  assert(river.birds.slice(1).some(b => b.events.replies))
  assert(river.birds.slice(1).some(b => b.events.sallies))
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
      king.step(i / 60, 1 / 60, { x: -9, y: 1.65, z: -3 }, true, hunt)
    }
    assert(escaped)
    assert.equal(king.bird.events.pulls, early ? 1 : 0)
    assert.equal(impacts, early ? 0 : 1)
    // After a miss the bird takes another perch. Walk up to that one.
    const at = king.bird.site
    for (let i = 301; i < 341 && !king.bird.events.alarms; i++)
      king.step(i / 60, 1 / 60, { x: at.x, y: 1.6, z: at.z - 0.6 }, true, hunt)
    assert.equal(king.bird.events.alarms, 1)
    assert.equal(king.bird.voice.kind, 'rattle')
  }
})

test('a direct walk flushes the kingfisher before a pass at the same distance', () => {
  const sites = [{ x: 0, y: 1, z: 0, yaw: 0 }, { x: 2, y: 1, z: 9, yaw: 0 },
    { x: 4, y: 1, z: 11, yaw: 0 }]
  const hunt = { fish: [] }
  const visitor = { x: 0, y: 1.7, z: -6.4, vx: 2, vz: 0 }
  const king = kingfisher(sites, { surface: () => 0 })
  const b = king.bird
  king.step(0, 1 / 60, visitor, true, hunt)
  assert.equal(b.state, 'watch')
  assert.equal(b.events.alarms, 0)
  king.step(0.12, 1 / 60, { ...visitor, vx: 0, vz: 2 }, true, hunt)
  assert.equal(b.voice.kind, 'rattle')
  assert.equal(b.state, 'fly')
  for (let i = 8; i <= 180; i++) king.step(i / 60, 1 / 60, visitor, true, hunt)
  assert(b.z >= 9)
  assert.equal(b.events.alarms, 1)
  const screened = kingfisher(sites, { surface: () => 0, blocked: (x, y, z) => z < -2 })
  screened.step(0, 1 / 60, { ...visitor, vx: 0, vz: 2 }, true, hunt)
  assert.equal(screened.bird.state, 'watch')
})

test('a disturbed kingfisher holds its low refuge through the alarm, with brief paired flicks', () => {
  const sites = [
    { x: 0, y: 1, z: 0, yaw: 0, refuge: true },
    { x: -9, y: 1.2, z: 1, yaw: 0, refuge: true },
    { x: 3.8, y: 1, z: 7, yaw: 1 },
  ]
  const king = kingfisher(sites, { surface: () => 0 })
  const hunt = { fish: [] }, far = { x: 18, y: 1.62, z: 1 }
  let raised = 0
  for (let i = 0; i <= 30 * 60; i++) {
    king.step(i / 60, 1 / 60, i === 0 ? { ...far, x: 1 } : far, true, hunt)
    if (i <= 180) continue
    assert.equal(king.bird.site, sites[1])
    assert.equal(king.bird.state, 'watch')
    if (king.bird.flick > 0.5) raised++
  }
  assert(raised > 0 && raised < 2 * 60)
})

test('a splash interrupts the hunt, vacates the fork and leaves the shoal alive', () => {
  const { river, hits } = setup()
  const [king] = river.birds
  const far = { x: -6, z: 3, y: 1.8 }
  let startled
  for (let i = 0; i <= 140; i++) {
    const t = i / 30
    river.step(t, far, 8.5)
    if (!startled && king.state === 'focus') {
      river.disturb(5.31, 8.88, 1.23)
      startled = king.site
    }
  }
  assert(startled)
  assert.equal(king.events.alarms, 1)
  assert.equal(king.events.dives, 0)
  assert.equal(hits.length, 0)
  assert.equal(river.fish.filter(f => f.active).length, 15)
  assert(river.birds.slice(1).some(b => b.events.alarms))
  for (let i = 47; i <= 280; i++) {
    river.step(i / 10, far, 8.5)
    if (king.state !== 'fly') assert(Math.hypot(king.x - startled.x, king.z - startled.z) > 3)
    assert.equal(king.events.dives, 0)
  }
})

test('a walker arriving during handling sends the same catch to a safe perch', () => {
  const { river } = setup()
  const [king] = river.birds
  let carried, branch, previous
  for (let i = 0; i < 660; i++) {
    if (king.state === 'handle' && !branch) {
      branch = king.site
      carried = king.catchId
    }
    const watcher = branch ? { x: branch.x, z: branch.z - 1, y: 1.7 } : player
    river.step(2.22 + i / 60, watcher, 8.5)
    if (!branch) continue
    if (king.events.swallowed) break
    assert.equal(king.catchId, carried)
    assert.equal(river.fish[carried].active, false)
    const grip = new Vector3().setFromMatrixPosition(king.preyMatrix)
    if (previous) assert(grip.distanceTo(previous) < 0.19)
    previous = grip
  }
  assert(branch)
  assert.notEqual(king.site, branch)
  assert.equal(king.events.alarms, 1)
  assert.equal(king.events.caught, 1)
  assert.equal(king.events.swallowed, 1)
})
