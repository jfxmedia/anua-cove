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
const up = { forward: 1, side: 0 }
const down = { forward: -1, side: 0 }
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

test('walking into a palm waits for Jump and releasing after the grab holds the base', () => {
  const p = approach(env.colliders[0])
  p.move(up, 2, 2.52)
  assert(!p.climb && !p.airborne && !p.jumps)
  assert(p.jump(2.52) && p.climb?.kind === 'trunk')
  p.move(idle, 1, 3.52)
  const { x, y, z } = p
  p.move(idle, 3, 6.52)
  assert.deepEqual([p.x, p.y, p.z], [x, y, z])
  assert.equal(p.climb?.orbit, 0)
})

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
  p.move(down, 0.52, 2.52)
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
    assert(!p.drop() && !p.climb.push && !p.pebble)
    let low = Infinity, high = -Infinity, prior, braces = 0, presses = 0
    const pins = []
    for (let i = 1; i <= hz * 5; i++) {
      const t = i / hz
      if (t > 1.4) p.yaw += 0.68 / hz
      p.move(up, 1 / hz, t)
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

function straightTree() {
  const y = land(0, 10)
  const o = trunk(0, 10, 0, 0, 0.19, y + 8, 'tree')
  o.stem = trunkPath([{ x: 0, z: 10, y, r: 0.19 }, { x: 0, z: 10, y: y + 4, r: 0.13 }])
  return o
}

test('Jump grabs, neutral holds anywhere and vertical input drives both ways', () => {
  for (const hz of [30, 60, 144]) {
    const o = straightTree(), p = approach(o)
    const { x, z } = p
    const start = standingHeight(p)
    assert(p.jump(0))
    const r = p.climb
    let time = 0
    const move = (input, seconds) => {
      for (let i = 0; i < seconds * hz; i++) {
        p.move(input, 1 / hz, time += 1 / hz)
        if (!p.climb) break
      }
    }
    function hold() {
      const pose = () => [p.x, p.y, p.z, p.yaw, p.heading, r.time, r.orbit]
      const stop = pose()
      move(idle, 3)
      move({ forward: -0.09, side: 0.08 }, 0.6)
      assert.equal(p.climb, r)
      assert.deepEqual(pose(), stop)
      assert(r.limbs.every(l => l.open === 0))
    }
    move(idle, r.duration + 0.5)
    assert(!r.atTop && p.y < start + 2.1)
    hold()
    const grip = r.time
    move({ forward: 0.5, side: 0 }, 1)
    assert(r.time > grip + 0.25 && r.time < grip + 0.55)
    hold()
    move(up, r.duration)
    assert(r.atTop && p.y < o.stem.top && p.y > start + 3)
    hold()
    const top = p.y
    move(down, 1.6)
    assert(!r.atTop && p.y < top - 0.1)
    hold()
    move(up, 2.8)
    assert(r.atTop)
    move(down, r.duration + 1)
    assert(!p.climb && !p.airborne && !p.jumps)
    assert(Math.hypot(p.x - x, p.z - z, standingHeight(p) - start) < 0.05)
    assert(p.jump(time))
    move(idle, 0.9)
    p.reset()
    assert(!p.climb && !p.launchIn)
  }
})

test('shimmy around the full circumference with alternating pairs planted and independent look', () => {
  for (const [index, o] of env.colliders.entries()) {
    const hz = [60, 30, 144][index]
    const p = approach(o, index === 1 ? Math.PI : 0)
    const rig = traveler(new T.Scene(), { material: () => new T.MeshBasicMaterial() },
      { traveler: model }, { soles: { value: new T.Vector4() } })
    const joints = ['HandL', 'HandR', 'FootL', 'FootR'].map(n => rig.actor.getObjectByName(n))
    assert(p.jump(0))
    p.move(idle, 1, 1)
    const r = p.climb, grip = r.time, facing = p.heading
    p.yaw += 0.52
    const look = p.yaw
    const start = r.pelvis.clone()
    const pins = []
    let seconds = 1
    for (const side of [1, -1]) {
      for (let i = 0; i < 7 * hz; i++) {
        p.move({ forward: 0, side }, 1 / hz, seconds += 1 / hz)
        rig.update(p, seconds, true)
        assert.equal(r.time, grip)
        assert(Math.abs(p.yaw - look - r.orbit) < 1e-9)
        assert(Math.abs(p.heading - facing - r.orbit) < 1e-9)
        let contacts = 0
        for (const [k, joint] of joints.entries()) {
          if (r.limbs[k].open > 0) {
            pins[k] = null
            continue
          }
          contacts++
          const pos = joint.getWorldPosition(new T.Vector3())
          pins[k] ??= pos
          assert(pins[k].distanceTo(pos) < 0.003, joint.name + ' slipped at ' + seconds)
          const bark = trunkAt(o.stem, pos.y)
          const gap = Math.hypot(pos.x - bark.x, pos.z - bark.z) - bark.r
          assert(gap > 0.01 && gap < 0.15)
        }
        assert(contacts >= 2)
      }
      if (side > 0) assert(r.orbit > Math.PI * 2)
    }
    assert(start.distanceTo(r.pelvis) < 1e-6)
    assert(Math.abs(r.orbit) < 1e-6)
  }
})

test('diagonal input circles and climbs, then steps off on the new side', () => {
  const o = straightTree(), p = approach(o)
  assert(p.jump(0))
  p.move(idle, 1, 1)
  const { time, aim } = p.climb
  p.move({ forward: 1, side: 1 }, 2, 3)
  const { orbit, pelvis } = p.climb
  assert(orbit > 1.3 && orbit < 1.6)
  assert(p.climb.time - time > 1.3 && p.climb.time - time < 1.6)
  const grip = pelvis.clone()
  p.move(idle, 3, 6)
  assert(grip.distanceTo(pelvis) < 1e-8)
  for (let i = 0; i < 240 && p.climb; i++) p.move(down, 1 / 60, 6 + i / 60)
  assert(!p.climb && !p.airborne)
  const angle = Math.atan2(p.x - o.x, p.z - o.z)
  assert(Math.cos(angle - aim - orbit) > 0.999)
  assert(Math.hypot(p.x - o.x, p.z - o.z) >= o.rx + 0.255)
  assert(Math.abs(p.y - standingHeight(p) - 1.62) < 0.03)
})

test('a nearby obstruction stops the side step and allows backing out', () => {
  const o = straightTree(), p = approach(o)
  assert(p.jump(0))
  p.move(idle, 1, 1)
  const block = trunk(o.x + 0.46, o.z, 0, 0, 0.09, o.top, 'tree')
  p.colliders = [o, block]
  p.move({ forward: 0, side: 1 }, 2, 3)
  const stop = p.climb.orbit
  assert(stop > 0 && stop < 1.5)
  assert(Math.hypot(p.x - block.x, p.z - block.z) >= 0.27)
  p.move({ forward: 0, side: -1 }, 0.4, 3.4)
  assert(p.climb.orbit < stop - 0.3)
})

test('a blocked dismount keeps the grip until the player turns to clear ground', () => {
  const o = straightTree(), p = approach(o)
  assert(p.jump(0))
  p.move(idle, 1, 1)
  const grip = p.climb.time
  p.move({ forward: 0, side: 1 }, 1.5, 2.5)
  p.colliders = [o, trunk(o.x + 0.94, o.z, 0, 0, 0.19, o.top, 'tree')]
  p.move(down, 1, 3.5)
  assert(p.climb.noFooting && p.climb.time === grip)
  p.move({ forward: 0, side: -1 }, 1.5, 5)
  assert(!p.climb.noFooting)
  p.move(down, 0.2, 5.2)
  const stopped = p.y
  p.move(idle, 1, 6.2)
  assert(p.climb && p.y === stopped)
  p.move(down, 0.4, 6.6)
  assert(!p.climb && !p.airborne)
})

test('Jump lowers onto both hands under the current ring, and the next Jump opens them into a fall', () => {
  for (const [index, o] of env.colliders.entries()) {
    const dt = 1 / [30, 60, 144][index]
    const p = approach(o, index === 1 ? Math.PI : 0)
    const rig = traveler(new T.Scene(), { material: () => new T.MeshBasicMaterial() },
      { traveler: model }, { soles: { value: new T.Vector4() } })
    const point = name => rig.actor.getObjectByName(name).getWorldPosition(new T.Vector3())
    assert(p.jump(0))
    assert(!p.jump(0.01)) // still mounting
    p.move(idle, 1, 1)
    p.move({ forward: 1, side: 0.3 }, 5.4, 6.4)
    const r = p.climb, height = r.time
    rig.update(p, 6.4, true)
    const oldY = (point('HandL').y + point('HandR').y) / 2
    p.yaw += 0.46
    const view = p.yaw - p.heading
    assert(p.jump(6.4))
    p.move(up, 2, 8.4)
    rig.update(p, 8.4, true)
    assert.equal(r.time, height)
    assert.equal(r.hang.weight, 1)
    assert(Math.abs(p.yaw - p.heading - view) < 0.0001)
    const grip = r.hang.grip, lower = trunkAt(o.stem, grip.y - 0.25)
    if (index < 2)
      assert((p.x - grip.x) * (grip.x - lower.x) + (p.z - grip.z) * (grip.z - lower.z) > 0)
    const hands = [point('HandL'), point('HandR')]
    for (const h of hands) {
      assert(Math.abs(h.y - oldY) < 0.17)
      assert(h.y > point('Head').y + 0.2)
      assert(Math.abs(Math.hypot(h.x - grip.x, h.z - grip.z) - grip.r - 0.035) < 0.005)
    }
    for (const foot of ['FootL', 'FootR']) assert(point(foot).y < point('Hips').y - 0.78)
    assert(!p.drop() && !p.climb.push && !p.pebble)
    p.move({ forward: -1, side: 1 }, 1, 9.4)
    rig.update(p, 9.4, true)
    assert(point('HandL').distanceTo(hands[0]) < 0.002)
    assert(point('HandR').distanceTo(hands[1]) < 0.002)
    const sole = standingHeight(p)
    assert(p.jump(9.4))
    assert(!p.climb && p.airborne && !p.launchSpeed && !p.vy)
    assert(Math.abs(sole - standingHeight(p) - p.lift) < 1e-6)
    assert(!p.jump(9.4))
    p.move(idle, dt, 9.4 + dt)
    rig.update(p, 9.4 + dt, true)
    assert(point('HandR').distanceTo(hands[1]) < 0.16)
    assert(p.vy < 0 && standingHeight(p) + p.lift < sole)
    p.move(idle, 2, 11.5)
    assert(!p.climb && !p.airborne && !p.lift && !p.jumps)
    assert(Math.abs(p.y - standingHeight(p) - 1.62) < 0.01)
  }
})

test('a vertical let-go plants the real skinned rig without reusing the suspended height', () => {
  for (const [index, o] of env.colliders.entries()) {
    for (const hz of [30, 60, 144]) {
      for (const swingRelease of [false, true]) {
        const p = approach(o, index === 1 ? Math.PI : 0)
        const rig = traveler(new T.Scene(), { material: () => new T.MeshBasicMaterial() },
          { traveler: model }, { soles: { value: new T.Vector4() } })
        const joints = ['Hips', 'FootL', 'FootR', 'ToeL', 'ToeR'].map(name => rig.actor.getObjectByName(name))
        let t = 0
        const frame = input => {
          p.move(input, 1 / hz, t += 1 / hz)
          // Exercise the normal simulation/visibility handoff with the
          // loaded player GLB, rather than sampling only Walker's eye.
          rig.contactPose(p, t)
          rig.update(p, t, true)
          return joints.map(j => j.getWorldPosition(new T.Vector3()))
        }
        frame(idle)
        assert(p.jump(t))
        for (let i = 0; i < hz * (0.68 + 1.9 * p.climb.period); i++) frame(up)
        assert(p.jump(t))
        const swing = p.climb.hang.duration
        for (let i = 0; i < hz * (swingRelease ? 0.5 * swing + 0.03 : swing + 0.72); i++) frame(idle)
        assert(p.jump(t) && p.airborne)
        let previous, landed = false
        for (let i = 0; i < 2 * hz; i++) {
          const points = frame(idle)
          if (!p.airborne && previous) {
            for (let j = 0; j < joints.length; j++) {
              // A fresh support must not snap the whole rig upwards by
              // the former hang height on impact or during recovery.
              assert(points[j].y - previous[j].y < 4.5 / hz,
                `${joints[j].name} jumped on landing: palm ${index}, ${hz}Hz, swing=${swingRelease}`)
            }
            landed = true
          }
          previous = points
        }
        assert(landed && !p.airborne && !p.climb)
        assert(Math.abs(previous[0].y - standingHeight(p) - 0.92) < 0.1)
        rig.dispose()
      }
    }
  }
})

test('low and rapid releases clear the trunk padding and allow walking away', () => {
  for (const o of [straightTree(), ...env.colliders]) {
    for (const delay of [0.02, 2]) {
      const p = approach(o, o === env.colliders[1] ? Math.PI : 0)
      assert(p.jump(0))
      p.move(idle, 1, 1)
      assert(p.jump(1))
      p.move(idle, delay, 1 + delay)
      assert(p.jump(1 + delay) && !p.jump(1 + delay))
      p.move(idle, 1, 2 + delay)
      assert(!p.climb && !p.airborne && !p.lift)
      const { x, z } = p
      p.move(down, 1, 3 + delay)
      assert(Math.hypot(p.x - x, p.z - z) > 0.85)
    }
  }
})

test('let go finds the rock under the new side or transitions into deep water', () => {
  for (const water of [false, true]) {
    const o = straightTree(), p = approach(o)
    assert(p.jump(0))
    p.move(up, 7, 7)
    p.move({ forward: 0, side: 1 }, 2.6, 9.6)
    const orbit = p.climb.orbit
    assert(p.jump(9.6))
    p.move(idle, 1, 10.6)
    assert.equal(p.climb.orbit, orbit)
    const y = land(p.x, p.z) + 0.41
    const rock = { ...trunk(p.x, p.z, 0, 0, 0.34, y, 'rock'), shape: { height: () => y } }
    let impacts = 0
    if (water) {
      p.surface = () => y + 1
      p.impact = () => impacts++
    } else p.colliders = [o, rock]
    const sole = standingHeight(p)
    assert(p.jump(10.6))
    assert(Math.abs(standingHeight(p) + p.lift - sole) < 1e-6)
    p.move(idle, 1, 11.6)
    assert(!p.airborne && !p.climb)
    if (water) assert(p.swimming && impacts === 1)
    else assert(p.support === rock && standingHeight(p) === y)
  }
})

test('a second trunk blocks the short swing, not the far side of a leaning palm', () => {
  const o = env.colliders[1]
  function mount() {
    const p = approach(o, Math.PI)
    assert(p.jump(0))
    p.move(up, 4.5, 4.5)
    return p
  }
  const open = mount()
  assert(open.jump(4.5))
  const { turn, duration } = open.climb.hang
  open.move(idle, duration * 0.5, 5)
  const block = trunk(open.x, open.z, 0, 0, 0.09, open.y + 1, 'tree')
  open.move(idle, 2, 7)
  const p = mount()
  p.colliders = [o, block]
  assert(p.jump(4.5))
  assert(p.climb.hang.turn * turn < 0)
  for (let i = 1; i <= 180; i++) {
    p.move(idle, 1 / 60, 4.5 + i / 60)
    assert(Math.hypot(p.x - block.x, p.z - block.z) >= 0.27)
  }
  assert(p.climb.pelvis.distanceTo(open.climb.pelvis) < 0.001)
})

test('the contextual stone button plants the feet, lets go and launches away from the current side', () => {
  for (const [index, o] of env.colliders.entries()) {
    const hz = [30, 60, 144][index]
    const p = approach(o, index === 1 ? Math.PI : 0)
    const u = { soles: { value: new T.Vector4() }, focus: { value: new T.Vector4() } }
    const rig = traveler(new T.Scene(), { material: () => new T.MeshBasicMaterial() }, { traveler: model }, u)
    const point = name => rig.actor.getObjectByName(name).getWorldPosition(new T.Vector3())
    const camera = new T.PerspectiveCamera(64, 16 / 9, 0.035, 425)
    const follow = followCamera(camera, u)
    assert(p.jump(0))
    const r = p.climb
    p.move(up, 0.68 + r.period * 0.61, 2)
    p.move({ forward: 0, side: 1 }, 1.02, 3.02)
    // The camera can even be looking away from the tree on takeoff.
    p.yaw += Math.PI * 0.73
    const { x, y, z, yaw } = p
    const bark = trunkAt(o.stem, r.pelvis.y)
    const out = new T.Vector2(x - bark.x, z - bark.z).normalize()
    rig.update(p, 3.02, true)
    follow.update(p, 3.02)
    const eye = camera.position.clone()
    assert(p.drop() && !p.pebble && !p.drop())
    assert(!p.jump(3.02))
    const pins = []
    let low = y, legs = 0, frames = 0
    for (let i = 1; i <= hz && p.climb; i++) {
      const time = 3.02 + i / hz
      p.move(up, 1 / hz, time)
      rig.update(p, time, true)
      follow.update(p, time)
      low = Math.min(low, p.y)
      assert(camera.position.distanceTo(eye) * hz < 6.2)
      eye.copy(camera.position)
      if (!p.climb || r.push.age < 0.14) continue
      for (const [k, side] of ['L', 'R'].entries()) {
        const ankle = point('Foot' + side)
        pins[k] ??= ankle
        assert(ankle.distanceTo(pins[k]) < 0.003)
        const gap = Math.hypot(ankle.x - trunkAt(o.stem, ankle.y).x, ankle.z - trunkAt(o.stem, ankle.y).z)
        assert(gap < trunkAt(o.stem, ankle.y).r + 0.12)
      }
      const reach = point('ThighL').distanceTo(point('FootL'))
      if (!frames++) legs = reach
      if (r.push.age > 0.29) {
        assert(reach > legs + 0.16)
        assert(r.limbs[0].open > 0.8 && r.limbs[1].open > 0.8)
      }
    }
    assert(frames >= 4 && low < y - 0.045)
    assert(!p.climb && p.airborne && p.kickStem === o.stem)
    assert(p.vy > 2 && p.vx * out.x + p.vz * out.y > 3)
    assert(p.jumps === 1 && !p.jump(3.4))
    assert.equal(p.yaw, yaw)
    p.move(idle, 0.21, 3.57)
    assert(p.vy < 0.5 && p.y > y + 0.3)
    assert((p.x - x) * out.x + (p.z - z) * out.y > 0.8)
    p.move(idle, 2.5, 6.07)
    assert(!p.climb && !p.airborne && !p.kickStem && p.lift === 0)
    assert(Math.abs(p.y - standingHeight(p) - 1.62) < 0.015)
  }
})

test('an obstructed push keeps the grip and the player can move around to push off', () => {
  const o = straightTree(), p = approach(o)
  assert(p.jump(0))
  p.move(idle, 1, 1)
  const block = trunk(o.x, o.z + 1.15, 0, 0, 0.14, o.top, 'tree')
  p.colliders = [o, block]
  assert(!p.drop() && p.climb.pushBlocked)
  assert(!p.jumps && !p.airborne)
  p.move({ forward: 0, side: -1 }, 1.5, 2.5)
  assert(p.drop() && !p.climb.pushBlocked)
  p.move(up, 0.7, 3.2)
  assert(p.airborne && p.vx < -2 && !p.climb)
  p.reset()
  assert(!p.kickStem && !p.airborne && !p.climb)
})

test('pushing from the crown drops onto a rock or into deep water without another grab', () => {
  for (const water of [false, true]) {
    const o = straightTree(), p = approach(o)
    assert(p.jump(0))
    p.move(up, p.climb.duration + 0.2, 14)
    assert(p.climb.atTop)
    const rock = trunk(o.x, o.z + 3.3, 0, 0, 1.6, o.stem.bottom + 1, 'rock')
    rock.shape = { height: (x, z) => Math.hypot(x - rock.x, z - rock.z) < 1.6 ? rock.top : -Infinity }
    const splashes = []
    if (water) {
      p.surface = () => o.stem.bottom + 2.35
      p.impact = (...args) => splashes.push(args)
    } else p.colliders = [o, rock]
    assert(p.drop())
    p.move(idle, 0.38, 14.38)
    assert(p.airborne && p.lift > 1.8 && p.kickStem === o.stem)
    for (let i = 1; i < 180 && p.airborne; i++) p.move(idle, 1 / 90, 14.38 + i / 90)
    assert(!p.airborne && !p.kickStem && !p.climb && p.jumps === 1)
    if (water) assert(p.swimming && splashes.length === 1)
    else assert(p.support === rock && standingHeight(p) === rock.top && p.landingSpeed > 4)
  }
})

test('releasing a hanging palm into deep water preserves the whole skinned pose through flotation', () => {
  for (const o of [env.colliders[0], env.colliders[1]]) {
    for (const hz of [30, 60, 144]) {
      for (const release of ['now', 'swing', 'settled']) {
        const p = approach(o, o === env.colliders[1] ? Math.PI : 0)
        const rig = traveler(new T.Scene(), { material: () => new T.MeshBasicMaterial() },
          { traveler: model }, { soles: { value: new T.Vector4() } })
        const joints = ['Hips', 'Head', 'HandL', 'HandR', 'KneeL', 'KneeR', 'FootL', 'FootR', 'ToeL', 'ToeR']
        let t = 0, impacts = 0
        const frame = input => {
          p.move(input, 1 / hz, t += 1 / hz)
          rig.contactPose(p, t)
          rig.update(p, t, true)
          return joints.map(n => rig.actor.getObjectByName(n).getWorldPosition(new T.Vector3()))
        }
        let previous = frame(idle)
        assert(p.jump(t))
        for (let i = 0; i < hz * (release === 'settled' ? 2.1 : 5.4); i++)
          previous = frame({ forward: 1, side: 0.3, fast: true })
        assert(p.jump(t))
        const duration = p.climb.hang.duration
        const wait = release === 'now' ? 0 : release === 'swing' ? duration * 0.5 + 0.03 : duration + 0.64
        for (let i = 0; i < hz * wait; i++) previous = frame(idle)
        // Exercise a fixed deep pool below this release point rather
        // than depending on the tide at any particular palm location.
        const level = land(p.x, p.z) + 1.8
        p.surface = () => level
        p.impact = () => impacts++
        assert(p.jump(t) && !p.jump(t))
        let floated = false
        for (let i = 0; i < hz * 2.5; i++) {
          const row = frame(idle)
          assert(!p.climb)
          floated ||= p.swimming
          assert(row[0].distanceTo(previous[0]) * hz < 7, 'pelvis popped on pool entry: ' + hz)
          for (let j = 1; j < row.length; j++)
            assert(row[j].distanceTo(previous[j]) * hz < 17, joints[j] + ' snapped on pool entry: ' + hz)
          previous = row
        }
        assert(floated && p.swimming && !p.airborne && impacts >= 1 && impacts <= 2)
        rig.dispose()
      }
    }
  }
})


function steepPalm() {
  const selected = [
    ...trees.slice().sort((a,b) => b[2]-a[2]).slice(0,4),
    ...trees.slice().sort((a,b) => Math.hypot(b[3],b[4])/b[2]-Math.hypot(a[3],a[4])/a[2]).slice(0,4),
  ]
  const fixture = { colliders: [], material() {}, add() { return {} }, swash: { brush() {} } }
  palms(fixture, selected, rng(778), [], sections)
  return fixture.colliders.at(-1)
}

test('a high-side instant palm release slides clear without a kick or a stuck landing', () => {
  const o = steepPalm()
  const names = ['Hips', 'Chest', 'Head', 'KneeL', 'KneeR', 'FootL', 'FootR', 'HandL', 'HandR']
  for (const hz of [30, 60, 144]) {
    for (const delay of [0, 0.03]) {
      for (const mode of ['sand', 'rock', 'water']) {
        const p = approach(o, Math.PI)
        const rig = traveler(new T.Scene(), { material: () => new T.MeshBasicMaterial() },
          { traveler: model }, { soles: { value: new T.Vector4() } })
        const point = n => rig.actor.getObjectByName(n).getWorldPosition(new T.Vector3())
        let t = 0, impacts = 0
        const frame = input => {
          p.move(input, 1 / hz, t += 1 / hz)
          rig.contactPose(p, t)
          rig.update(p, t, true)
          return names.map(point)
        }
        let last = frame(idle)
        assert(p.jump(t))
        for (let i = 0; i < 5.4 * hz; i++)
          last = frame({ forward: 1, side: 0.3, fast: true })
        assert(p.jump(t) && p.climb.hang.duration > 1)
        for (let i = 0; i < hz * delay; i++) last = frame(idle)
        const x = p.x, z = p.z
        if (mode === 'rock') {
          const y = Math.min(land(x,z)+0.36, standingHeight(p)-0.2)
          const rock = trunk(x,z,0.16,0.22,0.75,y+0.3,'rock')
          rock.bottom = y-0.5
          rock.shape = { height: (u,v) => Math.hypot(u-x,v-z)<0.75 ? y + 0.18*(u-x)/0.75 : -Infinity }
          p.colliders = [...p.colliders,rock]
          indexObstacles(p.colliders)
        } else if (mode === 'water') {
          const level = land(x,z)+1.8
          p.surface = () => level
          p.impact = () => impacts++
        }
        assert(p.jump(t) && !p.jump(t) && p.airborne && p.hangSlide)
        assert.equal(p.x,x)
        assert.equal(p.z,z)
        assert.equal(p.launchSpeed,0)
        assert.equal(p.vy,0)
        let near = Infinity
        for (let i = 0; i < hz * 2.8; i++) {
          const row = frame(idle)
          assert(!p.climb && !p.kickStem)
          assert(Math.hypot(p.x-x,p.z-z) < 0.48, 'release should not turn into a leap')
          for (let j = 0; j < row.length; j++) {
            const q = row[j]
            if (j < 3 && q.y >= o.stem.bottom && q.y <= o.stem.top) {
              const bark = trunkAt(o.stem, q.y)
              near = Math.min(near, Math.hypot(q.x-bark.x,q.z-bark.z)-bark.r)
            }
            assert(q.distanceTo(last[j])*hz < (j < 3 ? 8 : 14), names[j]+' snapped')
          }
          last = row
        }
        assert(near > 0.07, 'body crossed lower bark during release')
        assert(!p.airborne && !p.hangSlide && p.swimming === (mode === 'water'))
        assert.equal(impacts, mode === 'water' ? 1 : 0)
        // Restoring the ordinary broad collision envelope must not trap
        // the player against it after a valid, measured release.
        const bark = trunkAt(o.stem,p.y-0.8)
        const fromX = p.x, fromZ = p.z
        p.yaw = Math.atan2(bark.x-p.x,bark.z-p.z)
        for (let i = 0; i < hz*0.65; i++) frame(up)
        assert(Math.hypot(p.x-fromX,p.z-fromZ) > (mode==='water' ? 0.25 : 0.6), 'could not move away from landing')
        assert(!p.climb)
        rig.dispose()
      }
    }
  }
})


test('steering on a high-side drop restores the ordinary airborne collider immediately', () => {
  const p = approach(steepPalm(), Math.PI)
  let t = 0
  assert(p.jump(t))
  for (let i = 0; i < 324; i++) p.move({ forward: 1, side: 0.3, fast: true }, 1/60, t += 1/60)
  assert(p.jump(t) && p.jump(t) && p.hangSlide)
  p.move({ forward: 0, side: 1 }, 1/60, t += 1/60)
  assert(!p.hangSlide && p.airborne && !p.climb && !p.kickStem && p.launchSpeed === 0)
  assert(!p.jump(t))
  p.reset()
  assert(!p.hangSlide && !p.airborne && !p.climb)
})
