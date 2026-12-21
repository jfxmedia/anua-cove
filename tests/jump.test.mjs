import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { Walker } from '../src/physics.js'
import { traveler } from '../src/traveler.js'
import { land } from '../src/coast.js'

const bytes = await readFile('public/assets/traveler.glb')
const model = (await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '')).scene

function fixture(hz, running = false) {
  const p = new Walker(
    [],
    () => {},
    () => {},
    () => -10,
  )
  p.yaw = p.heading = p.pitch = 0
  const soles = new T.Vector4()
  const rig = traveler(
    new T.Scene(),
    { material: () => new T.MeshBasicMaterial() },
    { traveler: model },
    { soles: { value: soles } },
  )
  let time = 0
  const input = { forward: +running, side: 0, fast: running }
  const advance = (frames) => {
    for (let i = 0; i < frames; i++) {
      time += 1 / hz
      p.move(input, 1 / hz, time)
      rig.update(p, time, true)
    }
  }
  const point = (name) =>
    new T.Vector3().setFromMatrixPosition(rig.actor.getObjectByName(name).matrixWorld)
  rig.update(p, 0, true)
  return { p, point, advance, soles }
}

test('standing jump loads planted feet, swings both hands through and extends before landing', () => {
  for (const hz of [30, 60, 144]) {
    const { p, point, advance, soles } = fixture(hz)
    const height = point('Hips').y
    assert(p.jump(0))
    const frames = Math.round(0.06 * hz)
    advance(frames)
    assert(!p.airborne && !p.jump(frames / hz))
    assert(soles.toArray().every((v) => v !== 100))
    assert(point('Hips').y < height - 0.09)
    for (const side of ['L', 'R']) assert(point('Hand' + side).z > p.z + 0.09)
    advance(Math.round(0.36 * hz) - frames)
    assert(p.airborne)
    for (const side of ['L', 'R']) {
      assert(point('Hand' + side).z < p.z - 0.35)
      assert(point('Hand' + side).y > point('Elbow' + side).y)
    }
    advance(Math.round(0.36 * hz))
    assert(p.airborne && p.vy < 0)
    for (const side of ['L', 'R']) assert(point('Hips').y - point('Foot' + side).y > 0.74)
    advance(Math.round(0.14 * hz))
    assert(!p.airborne && point('Hips').y < height - 0.08)
    advance(Math.round(0.24 * hz))
    assert(Math.abs(point('Hips').y - height) < 0.012)
  }
})

test('running jump exchanges the lead knee and opposite driving arm with the support step', () => {
  const leads = []
  for (const frames of [56, 78]) {
    const { p, point, advance } = fixture(120, true)
    advance(frames)
    p.jump(frames / 120)
    advance(40)
    const [lead, back] = p.lead < 0 ? ['L', 'R'] : ['R', 'L']
    leads.push(lead)
    assert(point('Knee' + lead).y > point('Knee' + back).y + 0.17)
    assert(point('Hand' + back).y > point('Hand' + lead).y + 0.29)
    // Consecutive landing frames should not snap the knee back into swing.
    advance(42)
    for (let frame = 0; frame < 28; frame++) {
      const l = point('KneeL'),
        r = point('KneeR')
      advance(1)
      assert(l.distanceTo(point('KneeL')) < 0.09 && r.distanceTo(point('KneeR')) < 0.09)
    }
    assert(!p.airborne)
  }
  assert.notEqual(...leads)
})

test('a rising waterline cancels pending toe-off, and Space goes straight into a dive', () => {
  let depth = 0
  const p = new Walker(
    [],
    () => {},
    () => {},
    (x, z) => land(x, z) + depth,
  )
  p.jump(0)
  depth = 1.6
  p.move({ forward: 0, side: 0 }, 0.16, 0.16)
  assert(p.swimming && !p.airborne && !p.launchIn)
  assert(p.jump(0.16) && p.diving)
})

test('a running jump lands on the driven leg and holds its foothold into the next stride', () => {
  for (const pre of [56, 78]) {
    const { p, point, advance } = fixture(120, true)
    advance(pre)
    assert(p.jump(pre / 120))
    const lead = p.lead
    advance(40)
    for (let n = 0; n < 130 && p.airborne; n++) advance(1)
    assert(!p.airborne)
    const [front, rear] = lead < 0 ? ['L', 'R'] : ['R', 'L']
    assert.equal(p.step % 2 ? -1 : 1, lead)
    assert(point('Foot' + front).z < point('Foot' + rear).z - 0.18)
    const support = point('Foot' + front)
    advance(4)
    assert(point('Foot' + front).distanceTo(support) < 0.035)
  }
})

test('a higher vertical impact compresses the pelvis more without disturbing fixed heels', () => {
  const mild = fixture(120),
    hard = fixture(120)
  for (const [f, speed] of [
    [mild, 1.6],
    [hard, 4.2],
  ]) {
    f.p.landingSpeed = speed
    f.p.landedAgo = 0
    f.advance(12)
  }
  assert(hard.point('Hips').y < mild.point('Hips').y - 0.1)
  for (const foot of ['FootL', 'FootR']) assert(hard.point(foot).distanceTo(mild.point(foot)) < 0.006)
})

test('jumping again during recovery preserves the arm follow-through and existing knee bend', () => {
  const hz = 240
  const { p, point, advance } = fixture(hz)
  assert(p.jump(0))
  advance(hz)
  assert(!p.airborne && p.landedAgo < 0.19)
  const hand = point('HandR')
  const head = point('Head')
  assert(p.jump(1))
  advance(1)
  assert(point('HandR').distanceTo(hand) < 0.04)
  assert(point('Head').distanceTo(head) < 0.02)
})

test('releasing input preserves takeoff momentum across a dry jump', () => {
  for (const hz of [30, 60, 144]) {
    const { p, advance } = fixture(hz, true)
    advance(hz)
    assert(p.jump(1))
    advance(Math.ceil(0.1 * hz))
    assert(p.airborne && !p.jumpSource)
    const speed = -p.vz
    const z = p.z
    p.move({ forward: 0, side: 0 }, 0.3, 1.4)
    assert(p.airborne && -p.vz > 0.85 * speed)
    assert(z - p.z > 0.26 * speed)
  }
})
