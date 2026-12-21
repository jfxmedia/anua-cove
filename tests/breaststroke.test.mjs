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
const file = await readFile('public/assets/strokes.glb')
const { animations: strokes } = await new GLTFLoader().parseAsync(Uint8Array.from(file).buffer, '')
const input = { forward: 1, side: 0 }
function setup(surface = () => 0, impact = () => {}, clips = strokes) {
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
    { traveler: model, strokes: clips },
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

test('both baked actions target only limbs and close exactly at the physics seam', () => {
  assert.deepEqual(
    strokes.map((clip) => clip.name),
    ['Surface', 'Dive'],
  )
  const names = ['Clavicle', 'Arm', 'Elbow', 'Hand', 'Fingers', 'Tips', 'Thigh', 'Knee', 'Foot', 'Toe']
  const expected = new Set(
    names.flatMap((name) => ['L', 'R'].map((side) => name + side + '.quaternion')),
  )
  for (const clip of strokes) {
    assert(clip.validate())
    assert(Math.abs(clip.duration - 1.6) < 1e-6)
    assert.equal(clip.tracks.length, expected.size)
    assert.deepEqual(new Set(clip.tracks.map((track) => track.name)), expected)
    for (const { times, values } of clip.tracks) {
      assert.equal(times.length, 65)
      assert.deepEqual(values.slice(-4), values.slice(0, 4))
      const q = new T.Quaternion()
      for (let i = 0; i < times.length; i++) {
        q.fromArray(values, 4 * i)
        assert(Math.abs(q.length() - 1) < 1e-6)
      }
    }
  }
})

test('the baked pose follows absolute phase, blends at depth and releases to the live rig', () => {
  const fallback = setup(undefined, undefined, null)
  const live = setup()
  const modified = strokes.map((clip) => clip.clone())
  const track = modified[1].tracks.find((t) => t.name === 'KneeR.quaternion')
  const q = new T.Quaternion().fromArray(track.values, 32 * 4)
  q.multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(1, 0, 0), 0.2)).toArray(
    track.values,
    32 * 4,
  )
  const edited = setup(undefined, undefined, modified)
  for (const depth of [0, 0.5, 1, 1, 0]) {
    for (const { p } of [live, edited, fallback]) {
      Object.assign(p, { submersion: depth, swimTilt: -1.38 - 0.13 * depth, y: 0.18 - 1.54 * depth })
    }
    const base = live.frame(0.5)
    const changed = edited.frame(0.5)
    const reference = fallback.frame(0.5)
    assert(base.knee.distanceTo(reference.knee) < 0.005)
    assert(base.chin.distanceTo(changed.chin) < 1e-7)
    const distance = base.foot.distanceTo(changed.foot)
    assert(Math.abs(distance - depth * 0.089) < 0.005)
    assert(live.frame(0.8).foot.distanceTo(edited.frame(0.8).foot) < 1e-6)
  }
  for (const fixture of [live, fallback]) fixture.p.swimBlend = 0
  assert(live.frame(0.5).hand.distanceTo(fallback.frame(0.5).hand) < 1e-7)
})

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
  const whip = frame(0.692)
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

test('knees load before the feet open at the surface and at depth', () => {
  for (const deep of [0, 1]) {
    const { p, rig, frame, point } = setup()
    if (deep) Object.assign(p, { diving: true, submersion: 1, y: -1.36, swimTilt: -1.51 })
    const glide = frame(0)
    const gather = frame(0.42)
    const tuck = frame(0.525)
    const sweep = frame(0.69)
    const close = frame(0.87)
    assert(gather.knee.z < glide.knee.z - 0.115)
    assert(gather.foot.x < gather.knee.x - 0.08)
    assert(tuck.knee.z < glide.knee.z - 0.22)
    assert(tuck.knee.x > 0.235 && tuck.foot.x < 0.125)
    assert(sweep.knee.x < tuck.knee.x - 0.06)
    assert(sweep.foot.x > 0.385 && sweep.foot.z > tuck.foot.z + 0.29)
    assert(close.foot.x < 0.075 && close.foot.z > sweep.foot.z)
    if (deep) {
      const crest = frame(0.35)
      assert(crest.chin.y > tuck.chin.y + 0.075)
      assert(tuck.hips.y < close.hips.y - 0.026)
    }

    // Track actual toe travel as well as ankle rotation. A fast turn
    // of the foot alone would pass a simple left/right symmetry check.
    const ankle = rig.actor.getObjectByName('FootR')
    const hz = 300
    frame(0)
    let toe = point('ToeR')
    const prev = ankle.quaternion.clone()
    for (let i = 1; i <= 480; i++) {
      frame(i / 480)
      const tip = point('ToeR')
      assert(tip.distanceTo(toe) * hz < 4.1)
      assert(ankle.quaternion.angleTo(prev) * hz < 6.3)
      toe = tip
      prev.copy(ankle.quaternion)
    }
  }
})

test('stopping under water releases the full kick into a relaxed scull', () => {
  const { p, point, rig } = setup()
  Object.assign(p, {
    y: -1.36,
    submersion: 1,
    diving: true,
    diveDepth: 1.36,
    swimTilt: -1.51,
    stroke: 0.28,
  })
  p.move({ forward: 0, side: 0 }, 1.7, 1.7)
  rig.update(p, 1.7, true)
  const stroke = p.stroke,
    hand = point('HandR'),
    knee = point('KneeR')
  p.move({ forward: 0, side: 0 }, 0.87, 2.57)
  rig.update(p, 2.57, true)
  assert(p.diving && p.stroke === stroke)
  assert(point('HandR').distanceTo(hand) > 0.045)
  assert(point('KneeR').distanceTo(knee) < 0.09)
  p.move(input, 0.8, 3.37)
  assert(p.stroke > stroke + 0.29)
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
  assert(Math.abs(mean - 1) < 0.00001 && drive(0.685) > drive(0.27) && drive(0.27) > drive(0.88))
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
    kick = stamps(0.685),
    rest = stamps(0.9)
  assert.equal(pull.length, 2)
  assert(pull.every((v) => v.z < -0.4 && Math.abs(v.x) > 0.35))
  const feet = kick.filter((v) => v.z > 0.4)
  assert.equal(feet.length, 2)
  assert(Math.abs(feet[0].x + feet[1].x) < 0.001)
  assert.equal(rest.length, 2)
  assert(rest[0].power < pull[0].power)
})

test('turning leads with the head, banks the shoulders and redirects thrust over time', () => {
  for (const sign of [-1, 1]) {
    const { p, point, rig } = setup()
    rig.update(p, 0, true)
    p.yaw = sign * Math.PI / 2
    p.move(input, 0.06, 0.06)
    rig.update(p, 0.06, true)
    assert(-p.vz > Math.abs(p.vx), 'early thrust still follows the old heading')
    p.move(input, 0.13, 0.19)
    rig.update(p, 0.19, true)
    assert(sign * (point('ArmR').y - point('ArmL').y) > 0.025)
    assert(sign * rig.actor.getObjectByName('Head').rotation.z > 0.08)
    p.move(input, 1, 1.19)
    assert(-sign * p.vx > 0.8 && Math.abs(p.vz) < 0.2)
    rig.dispose()
  }
})

test('a rising wave loads a standing wader and the guard settles in calm water', () => {
  const { p, point, rig } = setup()
  p.reset()
  const idle = { forward: 0, side: 0 }
  const level = p.y - 1.62 + 0.42
  p.surface = (x, z, t) => level + Math.min(0.44, Math.max(0, t))
  p.move(idle, 0.45, 0.45)
  rig.update(p, 0.45, true)
  const low = point('Hips').y
  const spread = point('HandR').distanceTo(point('HandL'))
  assert(p.surge > 0.8 && !p.swimming)
  p.move(idle, 1.6, 2.05)
  rig.update(p, 2.05, true)
  assert(p.surge < 0.01 && point('Hips').y > low + 0.05)
  assert(point('HandR').distanceTo(point('HandL')) < spread - 0.18)
  rig.dispose()
})

test('falling into deep water keeps the hips above the bed as the splash starts', () => {
  const hits = []
  const { p, point, rig } = setup(() => 0, (...hit) => hits.push(hit))
  const idle = { forward: 0, side: 0 }
  p.move(idle, 0.01, 0.01)
  const lift = p.depth - 1.08
  assert(lift > 0.45)
  Object.assign(p, {
    airborne: true, swimming: false, swimBlend: 0, swimTilt: 0,
    lift, vy: -4.8, y: 0.54, launchSpeed: 3.32,
  })
  rig.update(p, 0.01, true)
  const hip = point('Hips').y
  p.move(idle, 1 / 60, 0.01 + 1 / 60)
  rig.update(p, 0.01 + 1 / 60, true)
  assert(p.swimming && !p.airborne && hits.at(-1)[3] > 0.85)
  assert(Math.abs(point('Hips').y - hip) < 0.15)
  rig.dispose()
})
