import assert from 'node:assert/strict'
import test from 'node:test'
import { Scene, Vector3 } from 'three'
import { grackleRig } from '../src/grackle.js'
import { poseWings } from '../src/grackle-wings.js'

function sampler() {
  const { root } = grackleRig(new Scene(), {})
  const wings = root.getObjectsByProperty('name', 'Primary feathers').map((mesh) => {
    const wrist = mesh.parent,
      elbow = wrist.parent,
      shoulder = elbow.parent
    const s = Math.sign(shoulder.position.x)
    const data = mesh.geometry.attributes.position
    const tip = new Vector3()
    for (let i = 0; i < data.count; i++)
      if (s * data.getX(i) > s * tip.x) tip.fromBufferAttribute(data, i)
    return { s, shoulder, elbow, wrist, tip }
  })
  assert.deepEqual(
    wings.map((w) => w.s),
    [-1, 1],
  )
  return (cycle, options = {}) => {
    poseWings(wings, { phase: cycle * Math.PI * 2, spread: 1, tuck: 1, brake: 0, bank: 0, ...options })
    root.updateMatrixWorld(true)
    return wings.map(({ shoulder, wrist, tip }) => ({
      roll: shoulder.rotation.z,
      p: tip.clone().applyMatrix4(wrist.matrixWorld),
    }))
  }
}

test('the hand follows shoulder reversal and draws in on recovery', () => {
  const sample = sampler()
  const frames = Array.from({ length: 24 }, (_, i) => sample(i / 24)[1])
  const minimum = (fn) => frames.reduce((k, o, i) => (fn(o) < fn(frames[k]) ? i : k), 0)
  const low = minimum((o) => o.roll)
  assert(low > 12 && low < 17)
  assert(minimum((o) => o.p.y) > low)
  assert(frames[8].p.x > frames[19].p.x + 0.04)
  assert(sample(1 - 1e-6)[1].p.distanceTo(sample(1e-6)[1].p) < 0.00001)
})

test('bank reversals mirror, braking lifts the low stroke and a bound closes both hands', () => {
  const sample = sampler()
  for (let i = 0; i < 24; i++) {
    const frame = i / 24
    const a = sample(frame, { bank: 0.52 }),
      b = sample(frame, { bank: -0.52 })
    assert(a[0].p.clone().setX(-a[0].p.x).distanceTo(b[1].p) < 1e-7)
    assert(a[0].p.distanceTo(b[0].p) > 0.0001)
    const folded = sample(frame, { spread: 0 })
    const bound = sample(frame, { bound: 1 })
    for (const k of [0, 1]) {
      assert(bound[k].p.distanceTo(folded[k].p) < 1e-8)
      assert(Math.abs(folded[k].p.x) < 0.04)
    }
    for (const spread of [0, 0.2, 0.4, 0.6, 0.8, 1]) {
      const [left, right] = sample(frame, { spread, tuck: 0, brake: 1 })
      assert(left.p.x < 0 && right.p.x > 0)
      assert(left.p.y > 0.025 && right.p.y > 0.025)
    }
  }
})
