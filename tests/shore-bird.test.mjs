import test from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera, Vector3 } from 'three'
import { land } from '../src/coast.js'
import { ShoreBird, birdHabitat } from '../src/shore-bird.js'
import { covePose } from '../tools/cove-start.mjs'

const perches = [
  { x: -9, y: 1.4, z: 6.5, type: 'branch', yaw: 0.3 },
  { x: -6.6, y: 1, z: -1.7, type: 'rock' },
]
const env = {
  bed: () => 0,
  surface: () => 0,
  clearGround: (x, z) => Math.abs(x) < 13 && z > 0 && z < 11,
  perches,
}
const far = { x: 20, z: 20 }
const dry = () => -0.12
function step(b, from, to, player = far, hz = 60) {
  for (let t = from; t <= to + 1e-8; t += 1 / hz) b.advance(t, player)
}

test('the first feeding bout is in view from the standing cove start, including portrait', () => {
  const b = new ShoreBird(birdHabitat([], perches), dry)
  const [x, z, yaw, pitch] = covePose
  const camera = new PerspectiveCamera(65, 9 / 20, 0.035, 425)
  camera.position.set(x, land(x, z) + 1.62, z)
  camera.rotation.set(pitch, yaw, 0, 'YXZ')
  camera.updateMatrixWorld()
  const states = new Set()
  for (let i = 0; i <= 240; i++) {
    b.advance(2.22 + i / 30, { x, z })
    states.add(b.state)
    const q = new Vector3().copy(b.position).project(camera)
    assert.ok(Math.abs(q.x) < 0.95 && Math.abs(q.y) < 0.95 && Math.abs(q.z) < 1)
  }
  assert.ok(states.has('peck') && states.has('walk'))
  assert.equal(b.events.flee, 0)
})

test('cove limits apply to perches, steps and curved escape flights during pursuit', () => {
  const outside = { x: 11, y: 1.3, z: 7, type: 'branch' }
  const habitat = birdHabitat([], [...perches, outside], () => 0)
  assert.deepEqual(habitat.perches, perches)
  assert(!habitat.clearGround(-4, 10))
  const b = new ShoreBird(habitat, dry)
  let player
  for (let i = 0; i < 60 * 90; i++) {
    if (i % 360 === 0) player = { ...b.position }
    b.advance(i / 60, player)
    assert(Math.hypot(b.position.x + 4.25, b.position.z - 2.25) <= 6.8)
  }
  assert(b.events.flee > 2 && b.events.branch > 0 && b.events.rock > 0 && b.events.ground > 0)
  assert(b.visits.size <= habitat.perches.length)
})

test('a tilted palm blocks ground steps along its trunk but leaves the sides clear', () => {
  const palm = { kind: 'palm', x: -3, z: 2, a: Math.PI / 2, rx: 0.7, rz: 0.13 }
  const h = birdHabitat([palm], [], () => 0)
  assert(!h.clearGround(-3, 2.5))
  assert(h.clearGround(-3.5, 2))
})

test('watches a quiet observer but flies from a closing player at the same distance', () => {
  const b = new ShoreBird(env, dry)
  const player = { x: b.position.x - 1.9, z: b.position.z }
  step(b, 0, 0.5, player)
  assert.equal(b.events.flee, 0)
  step(b, 0.5, 0.75, { ...player, vx: 1.5 })
  assert.equal(b.events.flee, 1)
  assert.equal(b.state, 'flight')
  step(b, 0.75, 2.7, player)
  assert.equal(b.state, 'perch')
  assert(Math.hypot(b.position.x - player.x, b.position.z - player.z) > 2.3)
})

test('moves onto dry sand when a wash arrives and resumes foraging', () => {
  const b = new ShoreBird(env, (x, z, t) => (t < 1 ? -0.08 : z < 1 ? 0.1 : -0.15))
  step(b, 0, 3)
  assert(b.events.swash > 0)
  assert(b.position.z >= 1)
  assert.equal(b.events.launches, 0)
  const travel = b.travel
  step(b, 3, 12)
  assert(b.travel > travel)
})

test('the same decisions and positions survive render cadence, pause and rewind', () => {
  const a = new ShoreBird(env, dry),
    b = new ShoreBird(env, dry)
  step(a, 0, 90, far, 60)
  step(b, 0, 90, far, 30)
  assert.deepEqual(a.position, b.position)
  assert.deepEqual(a.events, b.events)
  assert(a.events.launches > 2 && a.events.landings > 1 && a.travel > 1)
  const snapshot = { ...b.position }
  b.advance(90, far)
  assert.deepEqual(b.position, snapshot)
  b.advance(0, far)
  assert.deepEqual(b.position, new ShoreBird(env, dry).position)
  assert.equal(b.flight, null)
})

test('flight clears an intervening ridge and lands on the measured support without jumping', () => {
  const habitat = { ...env, surface: (x, z) => (z > 2.6 && z < 3.1 ? 1.75 : 0) }
  const b = new ShoreBird(habitat, dry)
  b.advance(0, far)
  assert(b.launch(perches[0]))
  let last = { ...b.position }
  for (let i = 1; i <= 150 && b.state === 'flight'; i++) {
    b.advance(i / 60, far)
    const { x, y, z } = b.position
    assert(y >= habitat.surface(x, z))
    assert(Math.hypot(x - last.x, y - last.y, z - last.z) < 0.24)
    last = { ...b.position }
  }
  assert.equal(b.position.y, perches[0].y)
  assert.equal(b.position.x, perches[0].x)
  assert.equal(b.state, 'perch')
  assert(Math.abs(Math.sin(b.yaw - perches[0].yaw)) < 0.01)
})

test('escape favors a side perch over a route through an approaching player', () => {
  const across = { x: -8, y: 2, z: 0.45, type: 'branch' }
  const side = { x: -3.22, y: 0.7, z: 4, type: 'rock' }
  for (let seed = 0; seed < 30; seed++) {
    const b = new ShoreBird({ ...env, perches: [across, side] }, dry, seed)
    const player = { x: -4.9, z: 0.45, vx: 1.5 }
    step(b, 0, 0.2, player)
    assert.equal(b.flight.to, side)
  }
})

test('a close observer still leaves a sideways escape toward a cove ledge', () => {
  const branch = { x: -9.03, z: 7.02, y: 1.42, type: 'branch' }
  const ledge = { x: -6.61, z: -1.73, y: 1, type: 'rock' }
  const player = { x: -3.92, z: 1.1 }
  for (let seed = 0; seed < 30; seed++) {
    const b = new ShoreBird({ ...env, perches: [branch, ledge] }, dry, seed)
    step(b, 0, 0.2, player)
    assert.equal(b.flight.to, ledge)
  }
})
