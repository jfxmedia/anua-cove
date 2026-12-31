import test from 'node:test'
import assert from 'node:assert/strict'
import { Mesh, Scene } from 'three'
import { motionTag } from '../gpu/motion-inputs.js'
import { land, placements } from '../src/coast.js'
import { angle, distance } from '../src/grackle-flight.js'
import { jetty } from '../src/jetty.js'
import { seabirdFlight } from '../src/seabird-flight.js'
import { createSeabirds } from '../src/seabirds.js'
import { tide } from '../src/surf.js'
import { swellTest } from './swell-fixture.mjs'

const posts = jetty({
  colliders: [], swash: { flow: { pages: 0 } }, material() {}, add: g => new Mesh(g),
})
const beach = { x: -2.54, z: 0.68 }
const caps = posts.filter(p => !p.broken)
const water = { level: tide }

swellTest('three visits cross the actual swell, clear both reefs and touch down on alternate caps', () => {
  const flock = seabirdFlight(posts, water)
  const [b, f] = flock.birds
  const rocks = placements().rocks.filter(([, , z]) => z < 0)
  const visits = []
  let previous, preen = 0, far = 0, beats = 0
  for (let i = 0; i <= 60 * 240; i++) {
    const t = i / 60
    flock.step(t, beach, 12)
    if (b.events.landings > visits.length) visits.push(b.site)
    if (b.site) {
      assert.equal(b.y, b.site.top)
      assert.equal(distance(b, b.site), 0)
      if (b.preen > 0.9) preen++
    }
    if (previous) {
      assert(distance(b, previous) < 0.26 && Math.abs(previous.y - b.y) < 0.1)
      assert(Math.abs(angle(previous.yaw, b.yaw)) < 0.08)
      assert(Math.abs(b.pitch - previous.pitch) < 0.025)
    }
    previous = { ...b }
    if (b.z > -60) {
      assert(b.y > land(b.x, b.z) + 1.1)
      assert(b.y > tide(b.x, b.z, t) + 0.56)
      assert(Math.hypot(b.x + 12.2, b.z + 7.75) > 6)
      if (i % 10 === 0) for (const [, x, z, size] of rocks)
        assert(Math.hypot(b.x - x, b.z - z) > size * 0.6 + 1.1)
    }
    assert(f.y > 10 && f.open >= 0.8)
    if (f.flap > 0.2) beats++
    if (distance(b, beach) > 90 && distance(f, beach) > 90) far++
  }
  assert.deepEqual(visits.slice(0, 3), [caps[0], caps[1], caps[0]])
  assert(preen > 60 && far > 60 * 30)
  assert(beats > 0 && beats < 60 * 40)
})

test('a swimmer under the approach sends the pelican past without landing', () => {
  const flock = seabirdFlight(posts, water), [b] = flock.birds
  for (let i = 0; i <= 400; i++) {
    flock.step(i / 30, caps[0], 12)
    if (distance(b, caps[0]) < 2) assert(b.y > 3 && b.air === 1)
  }
  assert.equal(b.events.landings, 0)
  assert.equal(b.events.passes, 1)
  for (let i = 401; i <= 2700; i++) flock.step(i / 30, beach, 12)
  assert.equal(b.site, caps[1])
})

test('approach speed and nearby impacts can interrupt a night roost', () => {
  const flock = seabirdFlight(posts, water), [b] = flock.birds
  for (const rush of [true, false]) {
    flock.reset()
    for (let i = 0; i <= 130; i++) {
      flock.step(i / 2, beach, 22)
      assert.equal(b.preen, 0)
    }
    const { x, z } = b.site, player = { x, z: z + 8, vz: 0 }
    flock.disturb(x, z, 0.9)
    flock.step(65.1, player, 22)
    assert.equal(b.state, 'rest')
    assert.equal(b.blink, 1)
    if (rush) player.vz = -3
    else flock.disturb(x, z + 4, 1.1)
    flock.step(65.2, player, 22)
    assert.equal(b.state, 'launch')
    assert.equal(b.blink, 0)
    flock.step(66, player, 22)
    assert(b.air > 0 && !b.site && b.events.alarms === 1)
  }
})

test('both seabirds replay at 30 and 60 Hz and leave no stale wing batches on reset', () => {
  const world = new Scene()
  const flock = createSeabirds(world, {}, posts, water)
  function replay(hz) {
    flock.reset()
    assert(world.children.every(m => !m.visible))
    for (let i = 0; i <= 13 * hz; i++) flock.step(i / hz, beach, 12)
    return flock.birds.map(b => [b.x, b.y, b.z, b.phase, b.state, b.yaw])
  }
  assert.deepEqual(replay(30), replay(60))
  assert(world.children.some(m => m.visible))
  for (const m of world.children) {
    assert.equal(motionTag(m), 0)
    assert.equal(m.material.vertexShader, m.material.sunPass.vertexShader)
    if (!m.visible) continue
    assert(m.instanceMatrix.array.every(Number.isFinite))
    assert(m.instanceColor.array.every(Number.isFinite))
    assert(m.boundingSphere.radius < 2)
  }
  flock.step(13.1, { x: 820, z: 420 }, 12)
  assert(world.children.every(m => !m.visible))
})
