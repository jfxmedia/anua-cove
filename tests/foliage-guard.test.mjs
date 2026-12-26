import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { BrushField } from '../src/brush.js'
import { land } from '../src/coast.js'
import { Walker } from '../src/physics.js'
import { traveler } from '../src/traveler.js'

const bytes = await readFile('public/assets/traveler.glb')
const model = (await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '')).scene

function makeRig(brush) {
  return traveler(
    new T.Scene(),
    { brush, material: () => new T.MeshBasicMaterial() },
    { traveler: model },
    { soles: { value: new T.Vector4() } },
  )
}

test('the shader interval includes distant IDs through contact, recoil and reset', () => {
  const brush = new BrushField()
  const bounds = brush.activeHinges
  const fingertip = new T.Vector3(0, 1, 0.05)
  const touch = [{ a: fingertip, b: fingertip, radius: 0.08 }]
  for (let i = 0; i < 390; i++) {
    const id = brush.register(0, 0, 0)
    if (i === 0 || i === 389) brush.sample(id, 0, 1, 0, 0.05)
  }
  function check() {
    for (let id = 1; id < brush.hinges.length; id++) {
      if (id >= bounds.x && id <= bounds.y) continue
      assert(!brush.active.has(brush.hinges[id]))
      const offset = 4 * id
      assert.deepEqual(Array.from(brush.data.subarray(offset, offset + 4)), [0, 0, 0, 1])
    }
  }
  assert(bounds.x > bounds.y)
  brush.step(touch, 0)
  assert.deepEqual(bounds.toArray(), [1, 390])
  assert.equal(brush.active.size, 2)
  brush.rotations.onUpdate()
  brush.step([], 1 / 30)
  assert.deepEqual(bounds.toArray(), [1, 390])
  check()
  for (let i = 2; i <= 90; i++) brush.step([], i / 30)
  assert(bounds.x > bounds.y)
  check()
  brush.step(touch, 3.1)
  assert.equal(brush.active.size, 2)
  brush.reset()
  assert(bounds.x > bounds.y)
  check()
  brush.dispose()
})

test('only blades on a reachable chest or face path invite a guard', () => {
  const brush = new BrushField()
  const p = { x: 1, z: 3, heading: 0 }
  const out = new T.Vector3()
  const id = brush.register(0.6, 1, 2)
  for (const site of [
    [0.8, 1.7, 2],
    [0.8, 3, 2],
    [1.55, 2.4, 2],
    [0.85, 2.4, 3.3],
  ])
    brush.sample(id, ...site, 0.065)
  assert.equal(brush.obstruction(p, 1, 2, out), 0)
  brush.sample(id, 0.85, 2.45, 1.6, 0.065)
  assert.equal(brush.obstruction(p, 1, 0.5, out), 0, 'a slow walker waits until nearer')
  assert(brush.obstruction(p, 1, 3.5, out) > 0.35)
  assert(out.distanceTo(new T.Vector3(-0.15, 1.45, 1.4)) < 1e-6)
  assert.equal(brush.active.size, 0, 'anticipation alone cannot move a blade')
  brush.dispose()
})

test('the open left hand reaches before body contact, sweeps foliage aside and returns to gait', () => {
  const brush = new BrushField()
  const x = -8.25,
    z = 5.25,
    branch = x + 1.9,
    y = land(branch, z)
  const id = brush.register(branch, y + 0.6, z - 0.72)
  brush.sample(id, branch, y + 1.45, z - 0.15, 0.08)
  const leaf = brush.hinges[id]
  const blade = new T.Vector3(0, 0.85, 0.57)
  for (const hz of [30, 60, 144]) {
    brush.reset()
    const p = new Walker(
      [],
      () => {},
      undefined,
      () => -12,
    )
    Object.assign(p, { x, z, yaw: -Math.PI / 2, heading: -Math.PI / 2 })
    const rig = makeRig(brush)
    const point = (name) =>
      rig.actor.getObjectByName(name).getWorldPosition(new T.Vector3()).sub(rig.actor.position)
    let hand,
      contact = false,
      outward = 0
    for (let i = 0; i <= 2 * hz; i++) {
      const t = i / hz
      if (i) p.move({ forward: 1, side: 0, fast: hz === 60 }, 1 / hz, t)
      rig.update(p, t, hz === 60)
      brush.step(rig.body, t)
      const wrist = point('HandL')
      if (hand) assert(wrist.distanceTo(hand) * hz < 7, 'bounded wrist velocity')
      hand = wrist
      if (leaf.angle.length() && !contact) {
        contact = true
        assert(branch - p.x > 0.55, 'leaf moves before the trunk reaches it')
        assert(wrist.x > 0.38 && wrist.y > 1.25)
        assert(point('FingersL').y > wrist.y + 0.05, 'upturned palm')
        assert(point('ElbowL').z < wrist.z && point('ElbowL').y < wrist.y)
        assert(point('HandR').y < wrist.y - 0.1, 'right arm keeps swinging')
        rig.update(p, t, true)
        assert(
          wrist.distanceTo(point('HandL')) < 1e-6,
          'stationary clock and camera switch preserve grip',
        )
      }
      if (branch - p.x > 0.22)
        outward = Math.max(outward, blade.z - blade.clone().applyQuaternion(leaf.rotation).z)
    }
    assert(contact && outward > 0.025, 'hand parts the blade before the torso arrives')
    assert(hand.y < 1.1 && leaf.angle.length() < 0.005, 'both arm and blade settle')
    rig.dispose()
  }
  brush.dispose()
})

test('a moving jump or throw takes priority even in continuous foliage', () => {
  const brush = new BrushField()
  const p = new Walker(
    [],
    () => {},
    undefined,
    () => -12,
  )
  p.heading = p.yaw = 0
  const id = brush.register(p.x - 0.6, p.y - 1, p.z)
  for (let d = 0.45; d < 5; d += 0.2)
    brush.sample(id, p.x - 0.15, land(p.x, p.z - d) + 1.45, p.z - d, 0.08)
  const guard = makeRig(brush),
    clear = makeRig()
  const hand = (rig) => rig.actor.getObjectByName('HandL').getWorldPosition(new T.Vector3())
  for (let i = 0; i <= 106; i++) {
    if (i === 30) p.drop()
    if (i === 84) assert(p.jump(i / 60))
    if (i) p.move({ forward: 1, side: 0 }, 1 / 60, i / 60)
    guard.update(p, i / 60, true)
    clear.update(p, i / 60, true)
    if (i === 29 || i === 83) assert(hand(guard).distanceTo(hand(clear)) > 0.3)
    if (i === 52 || i === 106) assert(hand(guard).distanceTo(hand(clear)) < 0.002)
  }
  clear.dispose()
  guard.dispose()
  brush.dispose()
})

test('both hands part opposing leaves, but an isolated blade only recruits its side', () => {
  for (const sides of [[1], [-1], [-1, 1]]) {
    const brush = new BrushField()
    const x = -8.25, z = 5.25, branch = x + 1.9
    const y = land(branch, z)
    const leaves = sides.map((s) => {
      const id = brush.register(branch, y + 0.6, z + s * 0.72)
      brush.sample(id, branch, y + 1.45, z + s * 0.15, 0.08)
      return brush.hinges[id]
    })
    const p = new Walker([], () => {}, undefined, () => -12)
    Object.assign(p, { x, z, yaw: -Math.PI / 2, heading: -Math.PI / 2 })
    const rig = makeRig(brush)
    const wrist = (s) => rig.actor.getObjectByName(s < 0 ? 'HandL' : 'HandR')
      .getWorldPosition(new T.Vector3()).sub(rig.actor.position)
    let raised = false, swept = false
    for (let i = 0; i <= 100; i++) {
      if (i) p.move({ forward: 1, side: 0 }, 1 / 60, i / 60)
      rig.update(p, i / 60, true)
      brush.step(rig.body, i / 60)
      if (p.x < branch - 0.4 && sides.every(s => wrist(s).y > 1.25 && wrist(s).x > 0.37)) {
        raised = true
        if (sides.length === 1) assert(wrist(-sides[0]).y < 1.16)
      }
      if (p.x < branch - 0.23 && leaves.every((leaf, j) => {
        const s = sides[j]
        const offset = new T.Vector3(0, 0.85, -s * 0.57).applyQuaternion(leaf.rotation)
        return s * offset.z + 0.57 > 0.018
      })) swept = true
    }
    assert(raised && swept, 'palms reach and displace leaves before the chest')
    assert(wrist(1).y < 1.1 && wrist(-1).y < 1.1)
    rig.dispose()
    brush.dispose()
  }
})
