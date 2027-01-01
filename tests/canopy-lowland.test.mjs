import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { Scene } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { canopySites } from '../src/canopy-sites.js'
import { canopyFlock } from '../src/canopy-flock.js'
import { createCanopyBirds } from '../src/canopy-birds.js'
import { indexObstacles, trunk } from '../src/collisions.js'

function sites(species, offset) {
  return Array.from({ length: 16 }, (_, i) => ({
    species, tree: species + i, x: offset + i % 4 * 6, y: 5, z: (i >> 2) * 6,
    cover: i % 2, yaw: 0, slope: 0, scrub: species === 'lowland' && i >= 12,
  }))
}

const player = { x: -10, y: 1, z: 2 }
function woods() {
  return { tanager: sites('tanager', 210), trogon: sites('trogon', 530), lowland: sites('lowland', 0),
    clear: () => true, visible: () => true }
}

test('western trees reuse planted wood; high ground and late trunk blockage reject landings', async () => {
  const data = await readFile('public/assets/tree-lo.glb')
  const glb = await new GLTFLoader().parseAsync(
    data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength), '',
  )
  const wood = glb.scene.children[0].geometry
  const list = [], h = canopySites(list, [])
  h.western(12, 0.5, 10, 9, 0.2, wood)
  h.western(22, 0.5, 10, 9, 1.2, wood)
  h.western(12, 14, 10, 9, 0.2, wood)
  assert.equal(h.lowland.length, 2)
  const [blocked, kept] = h.lowland
  list.push(trunk(blocked.x, blocked.z, 0, 0, 0.26, blocked.y + 1, 'tree'))
  indexObstacles(list)
  h.finish()
  assert.deepEqual(h.lowland, [kept])
})

test('actual canopy entry follows foraging pairs, reserves landings and sleeps outside the active stand', () => {
  const world = new Scene(), group = createCanopyBirds(world, {}, woods())
  const west = group.birds.slice(4)
  assert.equal(new Set(group.birds.map(b => b.id)).size, 8)
  let meals = 0
  for (const b of west) b.senses = { crowding: () => 0, feed() { meals++ } }
  for (let i = 0; i < 1800; i++) {
    group.step(i / 10, player, 8)
    const reserved = west.map(b => b.flight?.to ?? b.site)
    assert.equal(new Set(reserved).size, 4)
    assert(reserved.slice(2).every(p => !p.scrub))
  }
  assert(group.active && group.birds.slice(0, 4).every(b => !b.active && !b.events.moves))
  assert(west.every(b => b.events.moves))
  assert(meals > 0 && meals === west.reduce((n, b) => n + b.events.strikes, 0))
  assert(world.children.some(m => m.visible))
  assert(world.children.every(m => !m.visible || m.count > 0 && m.instanceMatrix.array.every(Number.isFinite)))
  for (let i = 1800; i <= 1900; i++) group.step(i / 10, player, 21)
  assert(west.every(b => b.state === 'sleep' && !b.voice))
  const b = west[0]
  let alarms = 0
  b.senses.flush = () => alarms++
  group.step(190.2, { ...b }, 21)
  assert.equal(alarms, 1)
  group.step(190.4, { ...player, x: 900 }, 8)
  assert(!group.active && world.children.every(m => !m.visible))
})

test('a social alarm prompts caution, not a new direct alarm; dusk favours shelter', () => {
  const f = canopyFlock(woods())
  const b = f.birds[4]
  b.senses = { alarm: 0.8, crowding: () => 0, flush() { assert.fail('echo') } }
  f.step(0, 1 / 60, player, 8)
  assert(b.avoidUntil > 0 && !b.events.alarms && !b.danger)
  b.senses.alarm = 0
  b.site.cover = 0
  f.step(10, 1 / 60, player, 17.95)
  assert(b.roosted && b.flight.to.cover > b.site.cover)
})

test('scrub without enough woodland does not spawn a second trogon pair', () => {
  const h = woods()
  h.lowland.forEach((p, i) => { p.scrub = i >= 3 })
  h.lowland.push(h.lowland[0])
  assert.equal(canopyFlock(h).birds.length, 6)
  h.lowland[3].scrub = false
  const flock = canopyFlock(h)
  for (let i = 0; i < 40; i++) {
    flock.reset(i * 63)
    assert.equal(new Set(flock.birds.slice(4).map(b => b.site)).size, 4)
  }
})

test('wind, witnessed food and occupancy change the selected branch with identical randomness', () => {
  function choice(wind, witnessed, occupied) {
    const f = canopyFlock(woods())
    const b = f.birds[4], mate = f.birds[5]
    // Two equally accessible grips. Neither physical branch is moved.
    const perch = f.birds[4].sites.find(p => p.x === 0 && p.z === 0)
    const bare = b.sites.find(p => p.x === 0 && p.z === 6)
    const covered = b.sites.find(p => p.x === 6 && p.z === 0)
    Object.assign(b, { ...perch, site: perch, next: 0, rand: () => 0.5 })
    Object.assign(mate, { x: 6, z: 6, y: 5, site: { x: 6, z: 6, y: 5 }, next: 5 })
    b.visited.clear()
    b.reserved = site => site !== bare && site !== covered
    b.senses = { wind, food: witnessed ? { ...covered, strength: 1 } : null,
      crowding: (x, y, z) => occupied && x === 6 && z === 0 ? 1 : 0 }
    f.step(0.1, 1 / 60, player, 8)
    return b.flight.to.cover
  }
  assert.equal(choice(0, false, false), 0)
  assert.equal(choice(1, false, false), 1)
  assert.equal(choice(0, true, false), 1)
  assert.equal(choice(1, true, true), 0)
})
