import test from 'node:test'
import assert from 'node:assert/strict'
import { Scene } from 'three'
import { createShoreBird } from '../src/grackle.js'
import { beachDistance, landingRoom, pressure } from '../src/grackle-day.js'
import { probe } from '../src/grackle-choice.js'
import {
  flightConflict,
  observePeer,
  peerClear,
  residentProfiles,
  socialScore,
} from '../src/grackle-social.js'

const far = { x: 45, y: 2, z: 38 }
const point = (x, y = 0, z = 0) => ({ x, y, z })
const visible = () => true
const hidden = () => false

function group() {
  const birds = residentProfiles().map((profile) => ({
    profile,
    seed: profile.seed,
    position: point(profile.id * 2),
    day: { roost: false },
    events: { finds: 0, fruit: 0 },
    alarm: 0,
    hunger: 0.9,
    sleep: 0,
    lastScare: -Infinity,
    state: 'scan',
    age: 0,
  }))
  for (const b of birds) b.peers = birds.filter((p) => p !== b)
  return birds
}

test('five distinct residents are the default and smaller diagnostic groups keep their identities', () => {
  const profiles = residentProfiles(null)
  assert.equal(profiles.length, 5)
  assert.equal(profiles[0].sex, 'male')
  assert.equal(new Set(profiles.map((p) => p.seed)).size, 5)
  for (let count = 1; count <= 5; count++) {
    assert.deepEqual(residentProfiles(String(count)), profiles.slice(0, count))
  }
  for (const invalid of ['0', '8', '3.5', 'many']) assert.deepEqual(residentProfiles(invalid), profiles)

  const [, bold, shy] = group()
  const player = { x: 0, y: 1.62, z: beachDistance, vz: -1.4 }
  bold.position = shy.position = point(0)
  assert(pressure(bold, player, 0) < 0 && pressure(shy, player, 0) > 0)
  assert(landingRoom(bold, bold.position, player, 0) > 0)
  assert(landingRoom(shy, shy.position, player, 0) < 0)
})

test('a distant flock member can claim a landing or cross another flight before arrival', () => {
  const [bird, one, two, three, last] = group()
  for (const p of [one, two, three]) p.position.y = 4
  last.position = point(11)
  last.flight = { from: 11, speed: -10, duration: 1, to: point(1) }
  assert.equal(peerClear(bird, point(1)), false)
  assert.equal(socialScore(bird, point(1), 0), -Infinity)
  const flight = { from: 0, speed: 10, duration: 1 }
  const sample = (f, age) => point(f.from + f.speed * age, f.y)
  assert(flightConflict(bird, flight, sample))
  last.position.y = last.flight.y = 1.5
  assert(!flightConflict(bird, flight, sample))
})

test('only witnessed finds attract foragers, and warnings interrupt feeding glances without an echo', () => {
  const [bird, alarm, hiddenBird, finder, close] = group()
  observePeer(bird, 0, hidden)
  finder.events.finds++
  hiddenBird.events.finds++
  observePeer(bird, 0.01, (_, p) => p === finder.position)
  finder.position = point(16)
  assert.deepEqual(observePeer(bird, 0.36, hidden).look, point(6))
  assert(socialScore(bird, point(7.4), 0.36) > socialScore(bird, point(3.4), 0.36))
  close.position = point(-1.7)
  for (const p of [alarm, close]) {
    p.flight = { to: point(4, 8) }
    p.lastScare = 0.4
    p.voice = { kind: 'alarm', at: 0.4, source: { ...p.position } }
  }
  observePeer(bird, 0.4, visible)
  const cue = observePeer(bird, 0.64, visible)
  assert(cue.alert > 0 && cue.flee)
  assert.deepEqual(cue.look, close.position)
  assert.equal(observePeer(bird, 0.7, visible).alert, 0)
  bird.flight = { to: point(1, 7) }
  bird.lastScare = 0.65
  bird.voice = { kind: 'alarm', at: 0.65, source: { ...bird.position } }
  alarm.flight = close.flight = null
  observePeer(hiddenBird, 1.0, visible)
  assert.equal(observePeer(hiddenBird, 1.25, visible).alert, 0)
})

test('a witnessed bath draws a later visitor to that bend only while the memory lasts', () => {
  const [bird, bather] = group()
  const bank = { ...point(2, 0, 1.1), edge: { bath: false } }
  bather.flutter = 0.8
  observePeer(bird, 0, hidden)
  assert.equal(socialScore(bird, bank, 0), 0)
  for (let i = 1; i <= 4; i++) observePeer(bird, i / 10, visible)
  bather.position = point(12)
  assert(socialScore(bird, bank, 5) > 0)
  assert.equal(socialScore(bird, { ...bank, edge: null }, 5), 0)
  assert.equal(socialScore(bird, { ...bank, z: 5 }, 5), 0)
  assert.equal(socialScore(bird, bank, 17), 0)
})

test('a heard call through cover points to its origin, never to a hidden moving source', () => {
  for (const [kind, distance] of [
    ['contact', 9],
    ['contact', 14],
    ['alarm', 3],
    ['alarm', 14],
    ['alarm', 22],
  ]) {
    const [bird, , , , caller] = group()
    caller.voice = { kind, source: point(distance), at: 0 }
    observePeer(bird, 0, hidden)
    caller.position = point(4)
    const cue = observePeer(bird, 0.36, hidden)
    assert.deepEqual(cue.look, distance < (kind === 'alarm' ? 18 : 12) ? point(distance) : null)
    assert.equal(cue.alert > 0, kind === 'alarm' && distance < 18)
    assert.equal(cue.flee, false)
    assert.equal(socialScore(bird, point(5), 0.36), 0)
    assert.equal(observePeer(bird, 1, hidden).alert, 0)
  }
})

test('a shared survey, separate memories, fixed steps and five distinct palm grips survive reset', () => {
  const palms = [-17, -8, -4, 0, 4, 8, 12, 16].map((x, i) => ({
    ...point(x, 7 + i / 3, 10),
    type: 'palm',
    slope: 0,
    yaw: 0,
    crown: point(x, 7 + i / 3, 12),
  }))
  const flock = createShoreBird(new Scene(), {}, [], palms, { level: () => -1 })
  const { birds, brain, rigs } = flock
  assert.equal(birds.length, 5)
  assert.equal(rigs.length, 5)
  assert.equal(new Set(birds.map((b) => b.food)).size, 5)
  assert.equal(new Set(birds.map((b) => b.stock)).size, 1)
  assert.equal(new Set(birds.map((b) => b.ripeAt)).size, 1)
  assert.equal(birds[2].patch.zone, 'point')
  assert.equal(birds[3].patch.zone, 'edge')
  assert.equal(birds[4].patch.zone, 'point')
  assert(birds[2].position.x < 0 && birds[4].position.x > 0)
  const distant = { ...point(-23, 8, 5), type: 'palm' }
  const close = brain.stand
  assert.equal(socialScore(brain, close, 0), socialScore(brain, distant, 0))
  for (const b of birds) {
    b.day.dusk = 0.9
    assert(socialScore(b, close, 0) > socialScore(b, distant, 0))
  }
  birds[4].flight = { to: close }
  assert.equal(socialScore(brain, close, 0), -Infinity)
  brain.search = () => 0
  assert.equal(probe(brain, 0), 1)
  assert(birds[4].stock.get(brain.patch).stock < 1)
  assert(!birds[4].food.has(brain.patch))

  function replay(hz) {
    flock.reset()
    const snapshots = []
    for (let i = 0; i <= 18 * hz; i++) {
      brain.advance(i / hz, far, false, 8.5)
      if (i % hz !== 0) continue
      snapshots.push(birds.map((b) => [b.state, { ...b.position }, { ...b.events }]))
      for (const b of birds)
        for (const other of b.peers) {
          const p = b.position,
            q = other.position
          assert(Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z) > 0.35)
        }
    }
    return snapshots
  }
  assert.deepEqual(replay(30), replay(60))
  assert(birds.every((b) => b.events.landings > 0))
  flock.step(0, far, 1)
  assert(birds.every((b) => b.sleep === 1 && b.site.type === 'palm'))
  assert.equal(new Set(birds.map((b) => b.site)).size, 5)
  assert(birds.every((b) => b.stock === brain.stock && b.ripeAt === brain.ripeAt))
  assert.equal(brain.stock.size, 0)
  assert(birds.every((b) => b.social === null && b.food.size === 0))
})
