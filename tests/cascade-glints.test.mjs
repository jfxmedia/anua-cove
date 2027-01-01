import assert from 'node:assert/strict'
import test from 'node:test'
import { sprayGlints } from '../src/water.js'

const drop = Object.freeze({ fresh: true, t: 3, x: 12, y: .52, z: 22, vx: -2, vy: 1.7, vz: .4, r: .004 })

function sample(age, drops = [drop], obstacles = [], capacity = 3) {
  const spray = new Float32Array(3 * capacity), radii = new Float32Array(capacity)
  const flight = new Float32Array(4 * capacity)
  // The parent point has already been packed into slot zero.
  radii[0] = 1
  const count = sprayGlints(drop.t + age, drops, obstacles, spray, radii, flight, 1)
  assert.equal(radii[0], 1)
  return { count, spray, radii, flight }
}

test('fine splash glints fan out, curve under gravity and fade on the same launch clock', () => {
  const a = sample(.05), b = sample(.1)
  assert.equal(a.count, 3)
  assert.equal(b.count, 3)
  const directions = []
  for (const i of [1, 2]) {
    const [vx, vy, vz, light] = a.flight.slice(4 * i, 4 * i + 4)
    const [x, y, z] = b.spray.slice(3 * i, 3 * i + 3)
    directions.push(vz * drop.vx - vx * drop.vz)
    assert(vx * drop.vx + vz * drop.vz > 0)
    assert(Math.abs(x - drop.x - .1 * vx) < 1e-6 && Math.abs(z - drop.z - .1 * vz) < 1e-6)
    assert(Math.abs(y - a.spray[3 * i + 1] - .05 * (vy - 4.905 * .05)) < 1e-6)
    assert(Math.abs(b.flight[4 * i + 1] - vy + .05 * 9.81) < 1e-6)
    assert(a.radii[i] > 0 && a.radii[i] < .3 * drop.r)
    assert(light < sample(.001).flight[4 * i + 3])
    assert(light < sample(.14).flight[4 * i + 3])
  }
  assert(directions[0] * directions[1] < 0)
  assert.equal(sample(.25).count, 1)
  assert.deepEqual(sample(.05), a)
})

test('only surviving upward waterfall spray uses spare slots and yields to bodies', () => {
  const others = [{ hidden: true }, { fresh: false }, { stone: true }, { vy: -.7 }, { r: .001 }]
  assert.equal(sample(.05, others.map(fields => ({ ...drop, ...fields }))).count, 1)
  assert.equal(sample(-.01).count, 1)
  const body = { x: 11.9, y: .6, z: 22, rx: .12, ry: .12, rz: .12 }
  assert.equal(sample(.05, [drop], [body]).count, 1)
  const many = new Array(120).fill(drop)
  assert.equal(sample(.05, many, [], 1).count, 1)
  assert.equal(sample(.05, many, [], 6).count, 6)
  assert.equal(sample(.05, many, [], 300).count, 129)
})
