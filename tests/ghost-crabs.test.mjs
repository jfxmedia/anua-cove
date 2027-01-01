import assert from 'node:assert/strict'
import test from 'node:test'
import { Matrix4, Scene, Vector3 } from 'three'
import { motionTag } from '../gpu/motion-inputs.js'
import { land, pigments } from '../src/coast.js'
import { grid, series } from '../src/geometry.js'
import { createGhostCrabs } from '../src/ghost-crabs.js'
import { birdHabitat } from '../src/shore-bird.js'
import { Swash } from '../src/swash.js'
import { floorSample } from '../src/trail-floor.js'
import { swellTest } from './swell-fixture.mjs'

const observer = { x: -3.36, z: 2.28 }, falls = { x: 7, z: 18 }
function beach(swash = { level: () => 0 }, patches = [], habitat = birdHabitat([], [], land, { trunks: [] })) {
  const world = new Scene()
  const group = createGhostCrabs(world, {}, swash, habitat, patches)
  const batch = name => world.getObjectByName('Ghost crab ' + name)
  return { world, ...group, batch }
}

test('burrows occupy open upper sand, never the centre or an obstructed route', () => {
  const { crabs } = beach()
  assert(crabs.some(b => b.home.x < 0) && crabs.some(b => b.home.x > 0))
  for (const { home: { x, z, y, runs } } of crabs) {
    assert(y > .30 && y < .47 && pigments(x, z, y)[0] < .18)
    assert(x < -4.8 || x > 3.5)
    for (const target of runs) {
      assert(target.y > .02 && target.y < .17)
      assert(target.z < z && target.length > .69)
    }
  }
  const blocked = beach(undefined, [], { clearGround: () => true, blocked: () => true })
  assert.equal(blocked.crabs.length, 0)
  blocked.step(0, observer)
  assert.equal(blocked.world.getObjectsByProperty('isMesh', true).length, 0)
})

test('freeze, side-step home, hide, then return only after the beach clears', () => {
  const { crabs, step, reset, batch, world } = beach()
  const b = crabs[0]
  step(0, observer)
  const close = { x: observer.x - .55, z: observer.z }
  const body = batch('carapace'), legs = batch('walking legs'), trail = batch('toe marks')
  assert.equal(b.mode, 'probe')
  assert(body.visible && body.count === 1 && legs.count === 8)
  const initial = b.s
  step(.05, close)
  assert.equal(b.mode, 'freeze')
  step(.25, close)
  assert.equal(b.s, initial)
  step(.4, close)
  assert.equal(b.mode, 'back')
  assert(b.s < initial && b.s > 0 && trail.visible)
  const matrix = new Matrix4()
  body.getMatrixAt(0, matrix)
  const across = new Vector3().setFromMatrixColumn(matrix, 0).normalize()
  assert(across.x * b.run.dx + across.z * b.run.dz > .999)
  const pose = legs.instanceMatrix.array.slice()
  step(.43, close)
  assert.notDeepEqual(legs.instanceMatrix.array, pose)
  for (let i = 14; i <= 540; i++) step(i / 30, close)
  assert.equal(b.mode, 'hidden')
  assert(!body.visible && !legs.visible && !trail.visible)
  assert.equal(b.s, 0)
  assert(batch('burrow').visible)
  for (let i = 541; i <= 565; i++) step(i / 30, observer)
  assert.equal(b.mode, 'out')
  assert(body.visible && b.exposed === 1)
  reset()
  assert(world.getObjectsByProperty('isMesh', true).every(m => !m.visible))
  step(0, observer)
  assert.equal(b.s, initial)
  assert.equal(b.cursor, 0)
})

test('real beach grid, opaque WebGPU rig format, bounded geometry and no work at the falls', () => {
  const x = series(-16, 16, 153).filter(v => v > -7 && v < -5)
  const z = series(-10, 20, 152).filter(v => v > 0 && v < 3)
  const patches = [{ x, z, points: grid(x, z, land).attributes.position }]
  let samples = 0
  const { step, crabs, batch, world } = beach({ level() { samples++; return 0 } }, patches)
  step(0, observer)
  const b = crabs[0]
  const pose = new Matrix4()
  batch('carapace').getMatrixAt(0, pose)
  assert(Math.abs(pose.elements[13] - floorSample(patches, b.x, b.z).y) < 1e-6)
  for (let i = 1; i <= 72; i++) step(i / 30, observer)
  const meshes = world.getObjectsByProperty('isMesh', true)
  assert.equal(meshes.length, 4)
  assert(meshes.every(m => m.visible))
  assert(meshes.reduce((n, m) => n + m.count * m.geometry.index.count / 3, 0) <= 1400)
  for (const m of meshes) {
    assert(m.isInstancedMesh && m.instanceMatrix.array.every(Number.isFinite))
    assert(m.material.depthWrite && m.material.sunPass.depthWrite)
    assert.equal(motionTag(m), 0)
    assert(Object.keys(m.geometry.attributes).length + 2 <= 8)
    for (const a of Object.values(m.geometry.attributes)) assert(a.array.every(Number.isFinite))
  }
  assert(!batch('toe marks').layers.isEnabled(1))
  assert(batch('carapace').layers.isEnabled(1) && batch('carapace').layers.isEnabled(2))
  step(2.5, falls)
  assert(meshes.every(m => !m.visible))
  const versions = meshes.map(m => m.instanceMatrix.version)
  samples = 0
  for (let i = 76; i < 300; i++) step(i / 30, falls)
  assert.equal(samples, 0)
  assert.deepEqual(meshes.map(m => m.instanceMatrix.version), versions)
})

test('a quick trip out of range preserves a retreat and its trail', () => {
  const { crabs, step, batch } = beach()
  const b = crabs[0]
  step(0, observer)
  const close = { x: observer.x - .65, z: observer.z }
  for (let i = 1; i <= 45; i++) step(i / 30, close)
  const trail = batch('toe marks')
  assert.equal(b.mode, 'hidden')
  assert(trail.visible)
  const stamps = trail.count
  step(1.75, falls)
  assert(!trail.visible)
  step(2, observer)
  assert.equal(b.mode, 'hidden')
  assert(trail.visible && trail.count === stamps)
  step(0, observer)
  assert.equal(b.mode, 'probe')
  assert(!trail.visible)
})

test('a surge cuts off a foraging run and erases only submerged toe marks', () => {
  let level = 0
  const { crabs, step } = beach({ level: () => level })
  for (let i = 0; i <= 60; i++) step(i / 30, observer)
  const b = crabs[0]
  assert(b.tracks.some(p => p.until))
  level = .28
  for (let i = 61; i <= 67; i++) step(i / 30, observer)
  assert(b.avoidUntil > 2.5)
  assert(b.tracks.some(p => p.until && p.y >= .278))
  assert(b.tracks.every(p => !p.until || p.y >= .278))
})

test('day and night behaviour replay at 30 and 60 Hz without counting repeated frames', () => {
  function replay(hz, hour) {
    const { crabs, step } = beach()
    let exposed = 0
    const b = crabs[0]
    for (let i = 0; i <= 65 * hz; i++) {
      step(i / hz, observer, hour)
      step(i / hz, observer, hour)
      if (b.exposed > 0) exposed++
    }
    return [b.mode, b.visit, b.s, b.cursor, exposed]
  }
  const day = replay(30, 12), night = replay(30, 22)
  assert(day[4] > 0 && night[4] > day[4])
  assert.deepEqual(day.slice(0, 4), replay(60, 12).slice(0, 4))
  assert.deepEqual(night.slice(0, 4), replay(60, 22).slice(0, 4))
})

swellTest('western walk-up stays above the real wave at opening, with an active crab', () => {
  const swash = new Swash(true)
  swash.flow.bake()
  swash.installPool(true)
  const { crabs, step } = beach(swash)
  for (let i = -30; i <= 20; i++) {
    const t = 2.22 + i / 30
    swash.pool.advance(t)
    if (i < 0) continue
    step(t, observer)
    assert.equal(crabs[0].mode, 'probe')
    const { x, y, z } = crabs[0].home
    assert(swash.level(x, z, t) <= y)
  }
})
