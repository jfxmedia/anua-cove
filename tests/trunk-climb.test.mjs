import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { followCamera } from '../src/camera.js'
import { land, placements, rng } from '../src/coast.js'
import { indexObstacles, trunk } from '../src/collisions.js'
import { Walker } from '../src/physics.js'
import { standingHeight } from '../src/rock-floor.js'
import { traveler } from '../src/traveler.js'
import { trunkAt, trunkPath } from '../src/trunk-path.js'
import { palms } from '../src/vegetation.js'

const bytes = await readFile('public/assets/traveler.glb')
const model = (await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '')).scene
const idle = { forward: 0, side: 0 }
const env = { colliders: [], material() {}, add() { return {} }, swash: { brush() {} } }
const trees = placements().palms
const sections = []
palms(env, [trees[0], trees.find(t => t[0] === -17.35), [486, 49, 25, -0.8, 1, 5.7]], rng(778), [], sections)

function approach(o, turn = 0) {
  const list = [o, ...sections.filter(s => s.stem === o.stem)]
  indexObstacles(list)
  const p = new Walker(list, () => {}, () => {}, () => -50)
  const yaw = o.a + turn
  p.relocate([o.x + Math.sin(yaw), o.z + Math.cos(yaw), yaw, -0.11])
  p.move({ forward: 1, side: 0 }, 0.52, 0.52)
  assert(!p.climb && !p.airborne)
  return p
}

test('jump needs a reachable, forward-facing, unobstructed shaft and leaves rosettes alone', () => {
  const o = env.colliders[0]
  for (const mode of ['short', 'rosette', 'behind', 'far', 'blocked']) {
    const p = approach(o)
    const base = land(p.x, p.z)
    if (mode === 'short') p.colliders = [{ ...o, stem: { ...o.stem, top: base + 2.1 } }]
    if (mode === 'rosette') p.colliders = [{ ...o, stem: undefined }]
    if (mode === 'behind') p.yaw += Math.PI
    if (mode === 'far') p.z += 3
    if (mode === 'blocked')
      p.colliders = [o, trunk(p.x, p.z, 0, 0, 0.76, base + 3, 'tree', base + 1.78)]
    assert(p.jump(0))
    assert(!p.climb && p.launchIn > 0, mode)
  }
})

test('the exposed base can begin on a boulder above the buried root', () => {
  const o = env.colliders[0]
  const p = approach(o)
  const y = o.stem.bottom + 1.55
  const bark = trunkAt(o.stem, y + 1.16)
  p.relocate([bark.x, bark.z + 0.54, 0, 0])
  const rock = { ...trunk(p.x, p.z, 0, 0, 1, y, 'rock'), shape: { height: () => y } }
  p.colliders = [rock, o]
  p.support = rock
  p.supportY = y
  p.y = y + 1.62
  assert(p.jump(0))
  assert.equal(p.climb?.stem, o.stem)
  p.move(idle, 2, 2)
  assert(p.jump(2))
  p.move(idle, 3, 5)
  assert(!p.climb && p.support === rock)
  assert.equal(standingHeight(p), y)
})

test('mount, drive, clamp, orbit and recover with the actual skinned joints on thin, bent and broad palms', () => {
  const names = ['HandL', 'HandR', 'FootL', 'FootR']
  for (const [index, o] of env.colliders.entries()) {
    const hz = [60, 30, 144][index]
    const p = approach(o, index === 1 ? Math.PI : 0)
    const u = { soles: { value: new T.Vector4() }, focus: { value: new T.Vector4() } }
    const rig = traveler(new T.Scene(), { material: () => new T.MeshBasicMaterial() }, { traveler: model }, u)
    const joints = names.map(n => rig.actor.getObjectByName(n))
    const camera = new T.PerspectiveCamera(64, 16 / 9, 0.035, 425)
    const follow = followCamera(camera, u)
    const foot = standingHeight(p), steps = p.step
    rig.update(p, 0, true)
    assert(p.jump(0))
    const r = p.climb
    assert.equal(r.kind, 'trunk')
    assert(!p.jump(0.01))
    p.drop()
    assert(!p.pebble)
    let low = Infinity, high = -Infinity, prior, braces = 0, presses = 0
    const pins = []
    for (let i = 1; i <= hz * 5; i++) {
      const t = i / hz
      if (t > 1.4) p.yaw += 0.68 / hz
      p.move(idle, 1 / hz, t)
      rig.update(p, t, true)
      follow.update(p, t)
      const eye = camera.position
      const bark = trunkAt(o.stem, eye.y)
      assert(Math.hypot(eye.x - bark.x, eye.z - bark.z) > bark.r + 0.065)
      if (prior) assert(eye.distanceTo(prior) * hz < 5)
      prior = eye.clone()
      low = Math.min(low, standingHeight(p))
      high = Math.max(high, standingHeight(p))
      if (t < 0.6) continue
      const points = joints.map(j => j.getWorldPosition(new T.Vector3()))
      for (const [k, v] of points.entries()) {
        if (r.limbs[k].open > 0) {
          pins[k] = null
          continue
        }
        pins[k] ??= v
        assert(v.distanceTo(pins[k]) < 0.003, names[k] + ' slipped at ' + t)
        const { x, z, r: radius } = trunkAt(o.stem, v.y)
        const gap = Math.hypot(v.x - x, v.z - z) - radius
        assert(gap > 0.012 && gap < (k < 2 ? 0.09 : 0.15))
      }
      if (pins[0] && pins[1] && !pins[2] && !pins[3]) braces++
      if (pins[2] && pins[3] && (!pins[0] || !pins[1])) presses++
    }
    assert(braces > 0.5 * hz && presses > hz)
    assert(low < foot - 0.09 && high > foot + 1.15)
    assert.equal(p.step, steps)
    assert.equal(p.climb, r)
    assert(!p.airborne)
  }
})

test('climb a tall tree automatically, rest below its fork and descend onto the original support', () => {
  const y = land(0, 10)
  const o = trunk(0, 10, 0, 0, 0.19, y + 8, 'tree')
  o.stem = trunkPath([{ x: 0, z: 10, y, r: 0.19 }, { x: 0.39, z: 9.9, y: y + 4, r: 0.13 }])
  for (const hz of [30, 60, 144]) {
    const p = approach(o)
    const { x, z } = p
    const start = standingHeight(p)
    assert(p.jump(0))
    const r = p.climb
    let time = 0
    const move = (forward, seconds) => {
      for (let i = 0; i < seconds * hz; i++) p.move({ forward, side: 0 }, 1 / hz, time += 1 / hz)
    }
    move(0, r.duration + 0.5)
    assert(r.atTop && p.climb === r && p.y < o.stem.top && p.y > y + 3)
    assert(Math.abs(p.x - x) > 0.14)
    const top = p.y
    move(-1, 1.6)
    assert(!r.atTop && p.y < top - 0.1)
    move(1, 2.8)
    assert(r.atTop)
    assert(p.jump(time))
    move(1, 0.45)
    assert(!r.atTop && r.direction < 0)
    move(-1, 0.12)
    move(1, 0.12)
    assert(r.direction > 0)
    assert(p.jump(time))
    move(0, r.duration + 1)
    assert(!p.climb && !p.airborne && !p.jumps)
    assert(Math.hypot(p.x - x, p.z - z, standingHeight(p) - start) < 1e-6)
    assert(p.jump(time))
    move(0, 0.9)
    p.reset()
    assert(!p.climb && !p.launchIn)
  }
})
