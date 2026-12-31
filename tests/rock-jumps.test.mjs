import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three'
import { readFile } from 'node:fs/promises'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { traveler } from '../src/traveler.js'
import { land } from '../src/coast.js'
import { indexObstacles } from '../src/collisions.js'
import { Walker } from '../src/physics.js'
import { standingHeight } from '../src/rock-floor.js'
import { rockShape } from '../src/rock-shape.js'

const base = land(0, 10)
function rock(z, height, width = 2) {
  const g = new T.BoxGeometry(width, height, 2)
  return {
    kind: 'rock',
    x: 0,
    z,
    top: base + height,
    a: 0,
    rx: width / 2,
    rz: 1,
    shape: rockShape(g, 0, base + height / 2, z, 1, 0),
  }
}

function leap(hz, gap, rise, width, obstruction) {
  const source = rock(10, 1.4),
    target = rock(8 - gap, 1.4 + rise, width)
  const colliders = [source, target]
  if (obstruction) colliders.push(obstruction)
  indexObstacles(colliders)
  const p = new Walker(
    colliders,
    () => {},
    () => {},
    () => -10,
  )
  // Full stride just 2 cm before the edge. The countermovement lasts
  // longer than this runway, so the final toe plant must be retained.
  Object.assign(p, {
    x: 0,
    z: 9.02,
    y: source.top + 1.62,
    yaw: 0,
    heading: 0,
    vz: -3.54,
    support: source,
    supportY: source.top,
  })
  assert(p.jump(0) && p.launchIn > 0)
  let t = 0
  const soles = () => standingHeight(p) + p.lift
  function tick(forward = 1) {
    const height = soles(),
      eye = p.y,
      x = p.x,
      z = p.z
    t += 1 / hz
    p.move({ forward, side: 0, fast: true }, 1 / hz, t)
    assert(Math.abs(soles() - height) * hz < 9, 'feet teleport')
    assert(Math.abs(p.y - eye) * hz < 9, 'eye teleport')
    assert(Math.hypot(x - p.x, z - p.z) * hz < 6, 'horizontal ejection')
    assert(t < 10)
  }
  while (p.launchIn > 0) tick()
  assert(p.airborne && p.launchSpeed > 3)
  return { p, source, target, tick }
}

test('a jump retains momentum over open ground and lands on the actual shelf, even after releasing forward', () => {
  for (const hz of [30, 60, 144]) {
    for (const rise of [-0.25, 0, 0.32]) {
      const { p, target, tick } = leap(hz, 1.23, rise)
      let overGap = false
      while (p.airborne) {
        tick(0)
        overGap ||= !p.departed && !p.support
      }
      assert(overGap)
      assert(!p.climb && p.support === target)
      assert(Math.abs(standingHeight(p) - target.top) < 1e-5)
    }
  }
})

test('a high face interrupts the jump with one grip, carries the body over the rim and restores walking', () => {
  for (const hz of [30, 60, 144]) {
    for (const [rise, kind] of [
      [0.86, 'step'],
      [1.56, 'mantle'],
      [2.95, 'wall'],
    ]) {
      const { p, target, tick } = leap(hz, 1.5, rise)
      while (p.airborne) tick()
      const r = p.climb
      assert.equal(r?.kind, kind)
      assert(r.catchDuration > 0 && r.rock === target)
      assert.equal(p.jumps, 1)
      assert(!p.jump(1))
      while (p.climb) tick(0)
      assert.equal(p.support, target)
      assert(Math.abs(standingHeight(p) - target.top) < 1e-5)
      const end = p.z
      tick()
      assert(p.z < end)
    }
  }
})

test('faster routes retain the jump catch and traverse the whole contact track in both directions', () => {
  for (const rise of [0.86, 1.56, 2.95]) {
    const { p, tick } = leap(60, 1.5, rise)
    while (p.airborne) tick()
    const r = p.climb
    const end = r.tracks[0].at(-1)[0]
    assert(Math.abs(r.duration / end - (r.kind === 'step' ? 0.9 : 0.835)) < 1e-5)
    r.sample(r.catchDuration * 0.75)
    assert(Math.abs(r.clipTime - r.catchDuration * 0.75) < 1e-6)
    r.sample(r.press)
    const atPress = r.clipTime
    for (const t of [r.press - 0.12, r.press + 0.06]) {
      r.sample(t)
      if (r.kind !== 'step') assert(Math.abs(r.clipTime - atPress - (t - r.press)) < 1e-6)
    }
    r.sample(r.duration)
    assert(Math.abs(r.clipTime - end) < 1e-6)
    r.sample(0)
    assert.equal(r.clipTime, 0)
  }
})

test('backing out of an airborne grip restores gravity instead of a floating stance', () => {
  const { p, tick } = leap(60, 1.44, 2.3)
  while (p.airborne) tick()
  assert(p.climb)
  for (let i = 0; i < 20; i++) tick(0)
  while (p.climb) tick(-1)
  assert(p.airborne && p.vy < 0)
  while (p.airborne) tick(0)
  assert(!p.climb && !p.support)
  assert.equal(standingHeight(p), land(p.x, p.z))
})

test('a spire and a blocked landing cannot be grabbed in flight', () => {
  for (const [width, tree] of [
    [0.2],
    [2, { kind: 'palm', x: 0, z: 7.23, rx: 0.36, rz: 0.36, a: 0, top: base + 5 }],
  ]) {
    const { p, tick, target } = leap(60, 1.44, 1.5, width, tree)
    while (p.airborne) tick()
    assert(!p.climb && !p.support)
    assert(p.z >= target.shape.bounds.max.z)
  }
})

test('hands and feet carry through the first frame of a midair catch', async () => {
  const bytes = await readFile('public/assets/traveler.glb')
  const model = (await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '')).scene
  for (const rise of [1.56, 2.95]) {
    const { p, tick } = leap(120, 1.5, rise)
    const rig = traveler(
      new T.Scene(),
      { material: () => new T.MeshBasicMaterial() },
      { traveler: model },
      { soles: { value: new T.Vector4() } },
    )
    const joints = ['HandL', 'HandR', 'FootL', 'FootR', 'Hips'].map((name) =>
      rig.actor.getObjectByName(name),
    )
    const before = joints.map(() => new T.Vector3())
    let t = 0
    rig.update(p, t, true)
    while (p.airborne) {
      joints.forEach((joint, i) => joint.getWorldPosition(before[i]))
      tick()
      t += 1 / 120
      rig.update(p, t, true)
    }
    assert(p.climb?.catchDuration)
    joints.forEach((joint, i) => {
      const d = joint.getWorldPosition(new T.Vector3()).distanceTo(before[i])
      assert(d < 0.085, joint.name + ' jumped ' + d + ' m at the grab')
    })
  }
})

test('reversing on first rock contact releases the reaching hand into a fall, not an instant reset', async () => {
  const bytes = await readFile('public/assets/traveler.glb')
  const model = (await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '')).scene
  for (const rise of [0.86, 1.56, 2.95]) {
    for (const hz of [30, 60, 144]) {
      const { p, tick } = leap(hz, 1.5, rise)
      const rig = traveler(
        new T.Scene(),
        { material: () => new T.MeshBasicMaterial() },
        { traveler: model },
        { soles: { value: new T.Vector4() } },
      )
      let t = 0
      function frame(forward) {
        tick(forward)
        t += 1 / hz
        rig.update(p, t, true)
      }
      while (p.airborne) frame(1)
      assert(p.climb?.catchDuration)
      // A collision on the final substep leaves the rig on the launch pose.
      if (!p.climb.time) frame(1)
      const joints = ['HandL', 'HandR', 'FootL', 'FootR', 'KneeL', 'KneeR', 'Hips'].map((name) =>
        rig.actor.getObjectByName(name),
      )
      let before
      while (p.climb) {
        before = joints.map((joint) => joint.getWorldPosition(new T.Vector3()))
        frame(-1)
      }
      assert(p.airborne && p.vy < 0)
      joints.forEach((joint, i) => {
        const d = joint.getWorldPosition(new T.Vector3()).distanceTo(before[i])
        assert(d * hz < 4, joint.name + ' jumped ' + d + ' m on release at ' + hz)
      })
      while (p.airborne) frame(0)
      assert(!p.climb && !p.support)
      assert.equal(standingHeight(p), land(p.x, p.z))
    }
  }
})
