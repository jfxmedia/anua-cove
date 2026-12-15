import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { Walker } from '../src/physics.js'
import { traveler } from '../src/traveler.js'
import { drive } from '../src/breaststroke.js'
import { WakeInput } from '../src/wake-input.js'

const bytes = await readFile('public/assets/traveler.glb')
const model = (await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '')).scene
const input = { forward: 1, side: 0 }
function setup(surface = () => 0, impact = () => {}) {
  const p = new Walker([], impact, () => {}, surface)
  Object.assign(p, {
    x: 0,
    z: -18,
    heading: 0,
    yaw: 0,
    pitch: 0,
    y: 0.18,
    swimming: true,
    effort: 1,
    swimBlend: 1,
    swimTilt: -1.38,
  })
  const rig = traveler(
    new T.Scene(),
    { material: () => new T.MeshBasicMaterial() },
    { traveler: model },
    { soles: { value: new T.Vector4() } },
  )
  const point = (name, y = 0, z = 0) =>
    new T.Vector3(0, y, z).applyMatrix4(rig.actor.getObjectByName(name).matrixWorld)
  function frame(t) {
    p.stroke = t
    rig.update(p, t, true)
    return {
      hand: point('HandR'),
      foot: point('FootR'),
      elbow: point('ElbowR'),
      knee: point('KneeR'),
      tip: point('TipsR'),
      hips: point('Hips'),
      chin: point('Head', -0.055, -0.12),
    }
  }
  return { p, rig, point, frame }
}

test('the skinned rig pulls with high elbows, gathers below the chin, then kicks and glides', () => {
  const { frame, point, rig } = setup()
  const glide = frame(0)
  const catchPose = frame(0.24)
  assert(catchPose.hand.x > 0.46 && catchPose.elbow.y > catchPose.hand.y + 0.2)
  assert(catchPose.foot.z > catchPose.hips.z + 0.78)
  const breath = frame(0.36)
  assert(breath.chin.y > glide.chin.y + 0.075)
  assert(breath.hand.y < breath.chin.y && breath.tip.x < 0.08)
  const tuck = frame(0.555)
  assert(tuck.hand.z < tuck.hips.z - 0.87 && tuck.foot.z < tuck.hips.z + 0.4)
  assert(tuck.foot.y > tuck.knee.y + 0.32)
  const whip = frame(0.64)
  assert(whip.foot.x > whip.knee.x + 0.18)
  const close = frame(0.84)
  assert(close.foot.x < 0.1 && close.foot.z > close.hips.z + 0.78)
  let previous = glide
  for (let i = 1; i <= 240; i++) {
    const pose = frame(i / 240)
    for (const side of ['Hand', 'Foot', 'Knee', 'Elbow']) {
      // Compare in the rotating shoulder or hip frame. A small body
      // roll changes world coordinates even for a simultaneous pull.
      const parent = rig.actor.getObjectByName(side === 'Knee' || side === 'Foot' ? 'Hips' : 'Chest')
      const l = parent.worldToLocal(point(side + 'L')),
        r = parent.worldToLocal(point(side + 'R'))
      l.x = -l.x
      assert(l.distanceTo(r) < 0.012, side + ' at ' + i + ' differs by ' + l.distanceTo(r))
    }
    assert(pose.tip.x > 0.019 && pose.foot.x > 0.05)
    assert(pose.chin.y > 0.032)
    for (const part in pose) assert(pose[part].distanceTo(previous[part]) < 0.06, part + ' at ' + i)
    previous = pose
  }
  for (const part in glide) assert(previous[part].distanceTo(glide[part]) < 1e-6)
})

test('the surface stroke clears waves under the chin and eye, then dives and returns at 30/60/144 Hz', () => {
  const wave = (x, z, t) => 0.106 * Math.sin(4.6 * t + 2 * z) + 0.067 * Math.sin(3.6 * t - 3 * z)
  for (const hz of [30, 60, 144]) {
    const { p, rig, point } = setup(wave)
    let t = 0
    function advance(sec, surface, forward = 1) {
      for (let i = 0; i < sec * hz; i++) {
        t += 1 / hz
        p.move({ ...input, forward, fast: hz === 60 }, 1 / hz, t)
        rig.update(p, t, true)
        if (surface) {
          const chin = point('Head', -0.055, -0.12)
          assert(chin.y - wave(chin.x, chin.z, t) > 0.032)
          assert(p.y - wave(p.x, p.z, t) > 0.07)
        }
      }
    }
    advance(6, true)
    advance(2, true, 0)
    assert(p.jump(t))
    advance(2, false)
    assert(p.diving && point('Head').y < p.waterY - 0.4)
    assert(p.jump(t))
    advance(3, false, 0)
    assert(!p.diving && !p.submersion)
    advance(2, true)
  }
})

test('hand disturbances are paired, two drive peaks conserve mean speed and currents do not steer the body', () => {
  const hits = []
  const { p } = setup(
    () => 0,
    (...a) => hits.push(a),
  )
  let mean = 0
  for (let i = 0; i < 1000; i++) mean += drive(i / 1000) / 1000
  assert(Math.abs(mean - 1) < 0.00001 && drive(0.635) > drive(0.27) && drive(0.27) > drive(0.88))
  p.move(input, 0.48, 0.48)
  assert.equal(p.strokes, 1)
  assert.equal(hits.length, 2)
  assert(hits[1][0] - hits[0][0] > 0.95)
  assert.equal(hits[1][1], hits[0][1])
  assert.equal(hits[1][2], hits[0][2])
  p.z = -39
  p.move(input, 2, 2.48)
  assert(p.vz > 0 && Math.abs(p.heading) < 0.001)
  p.move({ forward: 0, side: 0 }, 1, 3.48)
  assert(Math.abs(p.heading) < 0.001)
})

test('the two hand loads and the delayed foot loads occur on opposite ends of the wake patch', () => {
  const { p } = setup()
  function stamps(phase) {
    const field = new WakeInput(),
      sources = []
    field.stamp = (x, z, r, fx, fz, power, side) => sources.push({ x, z: z - p.z, side, power })
    p.stroke = phase
    field.follow(p, 0)
    p.z -= 0.02
    field.follow(p, 1 / 60)
    field.step(1 / 60)
    return sources
  }
  const pull = stamps(0.27),
    kick = stamps(0.635),
    rest = stamps(0.9)
  assert.equal(pull.length, 2)
  assert(pull.every((v) => v.z < -0.4 && Math.abs(v.x) > 0.35))
  const feet = kick.filter((v) => v.z > 0.4)
  assert.equal(feet.length, 2)
  assert(Math.abs(feet[0].x + feet[1].x) < 0.001)
  assert.equal(rest.length, 2)
  assert(rest[0].power < pull[0].power)
})
