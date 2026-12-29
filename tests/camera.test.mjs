import test from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera, Vector3, Vector4 } from 'three'
import { Walker } from '../src/physics.js'
import { land } from '../src/coast.js'
import { tide } from '../src/surf.js'
import { followCamera, clearance } from '../src/camera.js'

function setup() {
  const p = new Walker([], () => {})
  p.third = true
  p.yaw = 0
  const camera = new PerspectiveCamera(64, 16 / 9, 0.035, 425)
  const u = { focus: { value: new Vector4() } }
  const follow = followCamera(camera, u)
  return { p, camera, u, follow }
}

test('a new traveler always opens at eye level, even after switching views', () => {
  const { camera, u, follow } = setup()
  for (let i = 0; i < 2; i++) {
    const p = new Walker([], () => {})
    assert.equal(p.third, false)
    assert.equal(follow.update(p, 1), false)
    assert.deepEqual(camera.position.toArray(), [p.x, land(p.x, p.z) + 1.62, p.z])
    assert.equal(u.focus.value.w, 0)
    p.third = true
    assert(follow.update(p, 2))
  }
})

test('third person orbits independently and restoring first person places the eye correctly', () => {
  const { p, camera, u, follow } = setup()
  const facing = p.heading
  assert(follow.update(p, 0))
  assert(camera.position.z - p.z > 2 && camera.position.z - p.z < 2.15)
  p.yaw = Math.PI
  p.move({ forward: 0, side: 0 }, 1 / 60, 1 / 60)
  assert(follow.update(p, 1 / 60))
  assert(camera.position.z - p.z < -2 && p.heading === facing)
  p.third = false
  p.reset()
  assert(!follow.update(p, 0.15))
  assert.deepEqual(camera.position.toArray(), [p.x, p.y, p.z])
  assert.equal(u.focus.value.w, 0)
})

test('rock and palm pull the camera in immediately, then release gradually', () => {
  for (const kind of ['palm', 'rock']) {
    const { p, camera, follow } = setup()
    follow.update(p, 0)
    const open = camera.position.z
    p.colliders.push({ x: p.x + 0.29, z: p.z + 1.7, rx: 0.32, rz: 0.4, top: p.y + 1, a: 0.42, kind })
    assert(follow.update(p, 1 / 60))
    const contact = camera.position.z
    assert(contact > p.z + 0.7 && contact < p.z + 1.35)
    p.colliders.length = 0
    follow.update(p, 2 / 60)
    assert(camera.position.z > contact && camera.position.z < open - 0.2)
    for (let i = 3; i < 90; i++) follow.update(p, i / 60)
    assert(Math.abs(camera.position.z - open) < 0.003)
  }
})

test('camera stops above the sand and the displaced sea when looking up', () => {
  for (const z of [6, -6]) {
    const start = new Vector3(0, land(0, z) + 1.44, z)
    const end = new Vector3(0.3, -1, z + 2.8)
    const limit = clearance(start, end, [], 1)
    const eye = start.clone().lerp(end, limit)
    assert(limit > 0 && limit < 1)
    assert(eye.y >= Math.max(tide(eye.x, eye.z, 1), land(eye.x, eye.z)) + 0.235)
  }
})

test('traveler turns toward the actual strafe, settles and returns to the trail', () => {
  const { p } = setup()
  p.move({ forward: 0, side: 1 }, 0.55, 0.55)
  assert(Math.abs(p.heading + Math.PI / 2) < 0.02 && p.stride > 0.9)
  p.move({ forward: 0, side: 0 }, 1, 1.55)
  assert(p.stride < 0.005)
  p.reset()
  assert(p.heading === p.yaw && p.third)
})

test('hill pitch follows travel, respects an orbit, and settles without changing look input', () => {
  for (const third of [false, true])
    for (const uphill of [false, true]) {
      const { p, camera, follow } = setup()
      const yaw = uphill ? Math.PI : 0
      const x = 27, z = uphill ? 34 : 39
      Object.assign(p, { x, z, yaw, heading: yaw, third, y: land(x, z) + 1.62 })
      const inputPitch = p.pitch
      const base = inputPitch - (third ? 0.069 : 0)
      p.move({ forward: 1, side: 0 }, 1, 1)
      follow.update(p, 1)
      const cue = (camera.rotation.x - base) * (uphill ? 1 : -1)
      assert(cue > 0.03 && cue <= 0.079)
      p.yaw += Math.PI / 2
      follow.update(p, 1)
      assert(Math.abs(camera.rotation.x - base) < 0.0001)
      p.yaw = yaw
      p.move({ forward: 0, side: 0 }, 1.2, 2.2)
      follow.update(p, 2.2)
      assert.equal(p.pitch, inputPitch)
      assert(Math.abs(camera.rotation.x - base) < 0.0001)
    }
})

test('portrait follows within two metres without hiding the traveler', () => {
  const { p, camera, follow } = setup()
  camera.aspect = 9 / 16
  p.pitch = 0
  assert(follow.update(p, 0))
  assert(camera.position.z - p.z > 1.7 && camera.position.z - p.z < 1.8)
  follow.zoom(-100, true)
  assert(follow.update(p, 1))
})
