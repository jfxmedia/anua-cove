import test from 'node:test'
import assert from 'node:assert/strict'
import { Matrix4 } from 'three'
import { hullContact } from '../src/hull-contact.js'
import { fixedContacts, skimSurface } from '../src/surface-contact.js'
import { WakeInput } from '../src/wake-input.js'

function fixture() {
  const foam = [], drops = []
  const shore = {
    w: 512, pages: 2,
    velocityX: new Float32Array(512 * 384),
    velocityZ: new Float32Array(512 * 384),
    level: () => 0,
    bubbles: (x, z, power) => foam.push({ x, z, power }),
  }
  const wake = new WakeInput()
  const hull = hullContact(shore, 0.174)
  const pose = new Matrix4().makeTranslation(-12, -0.174, -7)
  const step = (t, spray = true) => hull.step(pose, t, wake, spray ? d => drops.push(d) : null)
  step(0)
  return { shore, foam, drops, step, wake, hull, pose }
}

test('Marisol rides a uniform lift without spray or a permanent collar', () => {
  const { shore, foam, drops, step, pose, wake } = fixture()
  for (let i = 1; i <= 60; i++) {
    const y = 0.24 * Math.sin(i / 6)
    shore.level = () => y
    pose.makeTranslation(-12, y - 0.174, -7)
    step(i / 30)
  }
  assert.equal(foam.length + drops.length + wake.props.size, 0)
})

test('a rising strike loads only the upstream side, sheds air and drains after release', () => {
  const { shore, foam, drops, step, wake } = fixture()
  shore.velocityZ.fill(0.8)
  shore.level = () => 0.018
  step(1 / 30)
  assert(drops.length > 0 && drops.every(d => d.z < -7 && d.vy > 0))
  assert(foam.length && foam.every(f => f.z < -7))
  assert(wake.props.size > 0 && wake.plumes.length > 0)
  const count = drops.length
  const marks = foam.length
  step(1 / 30)
  assert.equal(foam.length, marks)
  shore.velocityZ.fill(0)
  step(2 / 30)
  assert(foam.length > marks)
  for (let i = 3; i < 90; i++) step(i / 30)
  foam.length = 0
  step(3)
  assert.equal(foam.length, 0)
  assert.equal(drops.length, count)
})

test('reverse flow follows the opposite rail with spray disabled, and seeks clear contact', () => {
  const { shore, foam, drops, step, hull } = fixture()
  shore.velocityZ.fill(-0.8)
  shore.level = () => 0.02
  step(1 / 60, false)
  assert(foam.length && foam.every(f => f.z > -7))
  assert.equal(drops.length, 0)
  foam.length = 0
  hull.reset()
  step(0)
  step(8)
  assert.equal(foam.length + drops.length, 0)
})

test('a loaded rail still releases bubbles two seconds after flow stops', () => {
  const { shore, foam, step } = fixture()
  shore.velocityZ.fill(0.85)
  shore.level = () => 0.025
  step(1 / 30)
  shore.velocityZ.fill(0)
  for (let i = 2; i <= 60; i++) step(i / 30)
  foam.length = 0
  step(61 / 30)
  assert(foam.length > 0)
})

test('a steep wave throws a taller fan without triggering again during the same push', () => {
  const { shore, drops, step } = fixture()
  shore.velocityZ.fill(0.9)
  shore.level = () => 0.026
  step(1 / 30)
  const count = drops.length
  assert(Math.max(...drops.map(d => d.vy)) > 3.8)
  shore.level = () => 0.052
  step(2 / 30)
  assert.equal(drops.length, count)
})

test('fixed posts, trunks and explicit outlines only engage in wet contact', () => {
  for (const kind of ['post', 'palm', 'tree', 'wreck', 'rock', 'wood']) {
    const { shore, wake, foam } = fixture()
    const p = { x: -12, z: -7 }
    const site = { ...p, bottom: -0.18, top: 0.38, kind, rx: 0.17, rz: 0.17, a: 0 }
    if (kind === 'wreck') site.waterOutline = [[0, -0.15, 0, -1]]
    const group = fixedContacts(shore, [site])
    shore.velocityZ.fill(0.83)
    group.step(0, p, wake)
    shore.level = () => 0.03
    group.step(1 / 30, p, wake)
    assert.equal(foam.length > 0, !['wood', 'rock'].includes(kind), kind)
    foam.length = 0
    shore.level = () => 0.42
    group.step(2 / 30, p, wake)
    shore.level = () => -0.25
    group.step(3 / 30, p, wake)
    assert.equal(foam.length, 0)
    group.reset()
    shore.level = () => 0.04
    group.step(4 / 30, p, wake)
    assert.equal(foam.length, 0)
  }
})

test('only fast skimming fins release air, with no repeated marks at pause', () => {
  const wake = new WakeInput()
  const fish = { x: 0, z: 0 }
  skimSurface(fish, wake, 0, 0.12, 1, 0.25)
  skimSurface(fish, wake, 0.1, 0, 0.14, 0.25)
  assert.equal(wake.returns.length, 0)
  for (const time of [0.2, 0.2, 0.21, 0.4]) skimSurface(fish, wake, time, 0, 1, 0.25)
  assert.equal(wake.returns.length, 2)
})
