import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera, Quaternion, Vector3 } from 'three'
import { land } from '../src/coast.js'
import { falls } from '../src/jungle-creek.js'
import { fallsMirror } from '../src/falls-mirror.js'
import { mirrorHeight } from '../src/reflection.js'

const lower = [12.5, 0.5, 22],
  upper = [16.3, 2.38, 22]
function lens(aim, aspect = 1079 / 1953) {
  const camera = new PerspectiveCamera(
    aspect < 1 ? Math.min(91, 64 / aspect ** 0.47) : 64,
    aspect,
    0.035,
    500,
  )
  camera.position.set(16.2, land(16.2, 23) + 1.62, 23)
  camera.lookAt(...aim)
  camera.updateMatrixWorld()
  return camera
}

test('the same bank can see two resting levels, but a blocking rock cannot vote for the pool', () => {
  for (const aspect of [1079 / 1953, 320 / 480, 480 / 288]) {
    const c = lens(lower, aspect)
    const local = mirrorHeight(c.position.x, c.position.z)
    assert(local > 2)
    assert.equal(fallsMirror([]).update(c, c.position, 0).height, falls.y)
    const other = lens(upper, aspect)
    assert.equal(fallsMirror([]).update(other, other.position, 0).height, local)
    const barrier = { top: 5, shape: { height: () => 5 } }
    assert.equal(fallsMirror([barrier]).update(c, c.position, 0).height, local)
  }
})

test('a missed draw holds fallback until the requested level is committed in both directions', () => {
  for (const hz of [30, 60, 144]) {
    const plan = fallsMirror([])
    let t = 0
    const c = lens(upper)
    plan.update(c, c.position, t)
    assert(plan.force)
    plan.drawn()
    for (const target of [lower, upper]) {
      c.lookAt(...target)
      c.updateMatrixWorld()
      let exchanged = 0,
        previous = plan.height
      for (let i = 0; i < hz; i++) {
        const lastWeight = plan.alpha
        plan.update(c, c.position, (t += 1 / hz))
        assert(Math.abs(plan.alpha - lastWeight) <= 1 / (hz * 0.12) + 1e-6)
        if (Math.abs(plan.height - previous) > 1) {
          exchanged++
          for (let j = 0; j < 4; j++) {
            assert.equal(plan.alpha, 0)
            assert(plan.force)
            plan.update(c, c.position, (t += 1 / hz))
          }
          assert.equal(plan.alpha, 0)
          plan.drawn()
        }
        previous = plan.height
      }
      assert.equal(exchanged, 1)
      assert.equal(plan.force, false)
      assert.equal(plan.alpha, 1)
      assert.equal(plan.height > 2, target === upper)
    }
  }
})

test('short reversals, held poses, inspection, cuts and ordinary sea views do not churn probes', () => {
  const c = lens(upper)
  let n = 0
  const plan = fallsMirror([], () => {
    n++
    return false
  })
  plan.update(c, c.position, 0)
  plan.drawn()
  const count = n
  assert(count > 0)
  for (let i = 1; i < 40; i++) plan.update(c, c.position, i / 60)
  assert.equal(n, count)
  c.lookAt(...lower)
  c.updateMatrixWorld()
  plan.update(c, c.position, 0.8)
  c.lookAt(...upper)
  c.updateMatrixWorld()
  plan.update(c, c.position, 0.94)
  assert.equal(plan.alpha, 1)
  assert(plan.height > 2)
  c.lookAt(...lower)
  c.updateMatrixWorld()
  plan.update(c, c.position, 1.1)
  plan.update(c, c.position, 1.24)
  plan.update(c, c.position, 1.28)
  assert(plan.alpha < 1)
  plan.update(c, c.position, 1.28, false)
  assert.equal(plan.alpha, 1)
  assert(plan.height > 2)
  plan.update(c, c.position, 0)
  assert.equal(plan.height, falls.y)
  plan.drawn()
  const last = n
  for (const [x, z] of [
    [0, -6],
    [6.83, 14.72],
    [-10, -28],
  ]) {
    c.position.set(x, 2, z)
    plan.update(c, c.position, 1)
    assert.equal(plan.height, mirrorHeight(x, z))
    assert.equal(plan.alpha, 1)
    plan.drawn()
  }
  assert.equal(n, last)
})

test('sweep through a mixed upper and lower view without switching back on sparse fringe rays', () => {
  const y = new Vector3(0, 1, 0)
  for (const hz of [30, 60, 144]) {
    const plan = fallsMirror([])
    let exchanges = 0
    for (let i = 0; i <= hz * 6; i++) {
      const c = lens(lower),
        u = 1 - Math.abs(i / (3 * hz) - 1)
      c.quaternion.premultiply(new Quaternion().setFromAxisAngle(y, -0.8 + 1.35 * u))
      c.updateMatrixWorld()
      const prev = plan.height
      plan.update(c, c.position, i / hz)
      if (i && Math.abs(prev - plan.height) > 1) exchanges++
      plan.drawn()
    }
    assert.equal(exchanges, 2)
    assert(plan.height > 2)
  }
})
