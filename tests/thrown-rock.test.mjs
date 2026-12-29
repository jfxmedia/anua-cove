import assert from 'node:assert/strict'
import test from 'node:test'
import { Euler, Vector3 } from 'three'
import { land } from '../src/coast.js'
import { falls, fallsView } from '../src/jungle-creek.js'
import { fallsGeology } from '../src/falls-geology.js'
import { Walker } from '../src/physics.js'

const moving = (x, z, t) => .2 + .03 * x - .05 * z + .18 * t
const close = (x, y, tolerance = 1e-5) => assert(Math.abs(x - y) < tolerance, `${x} != ${y}`)

function throwRock(hz, seed, surface = moving) {
  let hit
  const p = new Walker([], (x, z, t, power, body) => { hit = { x, z, t, body } },
    undefined, surface, undefined, seed)
  Object.assign(p, { x: 7, y: 1.62, z: -3, yaw: .46, pitch: -.26 })
  p.drop()
  const start = { ...p.pebble }
  for (let frame = 1; frame <= hz * 2 && p.pebble; frame++) {
    p.move({ forward: 0, side: 0 }, 1 / hz, frame / hz)
  }
  assert.equal(p.pebble, null)
  return { p, start, hit }
}

test('contact tracks the rotating mesh and moving surface within the flight substep', () => {
  const { start: b, hit: { x, z, t, body } } = throwRock(30, 83)
  const rotation = new Euler(b.angleX + b.spin * t, b.angleY, b.angleZ, 'YXZ')
  // Project the three ellipsoid axes onto world up independently of the solver.
  const half = new Vector3(.127 * .5114 / 2, .21 * .2258 / 2, .115 / 2)
  const support = Math.hypot(
    new Vector3(half.x, 0, 0).applyEuler(rotation).y,
    new Vector3(0, half.y, 0).applyEuler(rotation).y,
    new Vector3(0, 0, half.z).applyEuler(rotation).y,
  )
  close(body.halfHeight, support)
  close(body.radius, Math.cbrt(half.x * half.y * half.z))
  close(b.y + t * (b.vy - 4.905 * t) - support, moving(x, z, t))
  close(body.depth, moving(x, z, t) - land(x, z))
  close(body.vy, b.vy - 9.81 * t)
  close(body.slopeX, .03)
  close(body.slopeZ, -.05)
  close(body.waterVy, .18)
  close(body.relativeVy, body.vy - .18 - .03 * b.vx + .05 * b.vz)
  for (const hz of [60, 144]) {
    const { hit } = throwRock(hz, 83)
    close(hit.x, x)
    close(hit.z, z)
    close(hit.t, t)
    close(hit.body.vy, body.vy)
    close(hit.body.halfHeight, body.halfHeight)
  }
})

test('accepted throws advance the seed across player resets and replay from the same seed', () => {
  const { p, hit } = throwRock(60, 101)
  assert.deepEqual(throwRock(60, 101).hit, hit)
  assert.notEqual(throwRock(60, 102).hit.body.spin, hit.body.spin)
  p.reset()
  p.drop()
  const { seed, spin } = p.pebble
  assert.notEqual(seed, hit.body.seed)
  assert.notEqual(spin, hit.body.spin)
  p.drop()
  assert.equal(p.throwSeed, seed)
})

test('a rock reaching exposed ground does not emit a water impact', () => {
  const { p, hit } = throwRock(30, 104, () => -4)
  assert.equal(hit, undefined)
  assert.equal(p.splashes, 0)
})

test('the last shore step supplies both the rising surface and local cross-current', () => {
  const basin = {
    index: () => 0, time: 0, weight: [.8],
    model: { u: .35, v: -.21 },
    sample: field => field,
  }
  let hit, height = .24
  const p = new Walker([], (x, z, t, power, body) => { hit = { t, body } },
    undefined, () => height, () => basin)
  Object.assign(p, { x: 7, y: 1.62, z: -3, yaw: .46, pitch: -.26 })
  p.drop()
  for (let i = 1; i <= 120 && p.pebble; i++) {
    height = .24 + .28 * i / 120
    p.projectile(1 / 120, i / 120)
  }
  close(hit.body.waterVy, .28, .001)
  close(hit.body.waterVx, .8 * .35)
  close(hit.body.waterVz, -.8 * .21)
})

test('the same stone slows through the water, settles on its rotated surface and stays put', () => {
  const { p, hit } = throwRock(60, 83)
  const b = p.sunkStone
  assert.equal(hit.body.sunkStone, b)
  assert.equal(b.radius, undefined)
  assert.equal(b.resting, false)
  assert.equal(p.pebble, null)
  const x = b.x, y = b.y
  for (let i = 1; i <= 10; i++) p.projectile(1 / 120, hit.t + i / 120)
  assert(b.x < x && b.y < y)
  assert(Math.abs(b.spin) < Math.abs(hit.body.spin))
  assert(Math.abs(b.vy) < Math.abs(hit.body.vy))
  for (let i = 11; i <= 180; i++) p.projectile(1 / 120, hit.t + i / 120)
  assert(b.resting)
  assert.equal(Math.hypot(b.vx, b.vy, b.vz, b.spin), 0)
  const rot = new Euler(b.angleX, b.angleY, b.angleZ, 'YXZ')
  close(b.y - land(b.x, b.z), Math.hypot(
    new Vector3(.127 * .5114 / 2, 0, 0).applyEuler(rot).y,
    new Vector3(0, .21 * .2258 / 2, 0).applyEuler(rot).y,
    new Vector3(0, 0, .115 / 2).applyEuler(rot).y,
  ))
  const snapshot = { ...b }
  p.projectile(.01, 3)
  assert.deepEqual(p.sunkStone, snapshot)
  assert.equal(p.splashes, 1)
  p.reset()
  assert.equal(p.sunkStone, null)
})

test('a new throw can immediately replace a sinking pebble without a basin grid', () => {
  const { p } = throwRock(60, 74)
  p.basinAt = () => ({})
  p.projectile(.01, .5)
  assert.equal(p.sunkStone.resting, false)
  p.drop()
  assert(p.pebble)
  assert.equal(p.sunkStone, null)
  for (let i = 1; i <= 180 && p.pebble; i++) p.projectile(1 / 120, .5 + i / 120)
  assert.equal(p.splashes, 2)
})

test('waterfall rebounds carry the larger stone into the pool consistently across frame rates', () => {
  const colliders = []
  fallsGeology({ colliders, add: () => ({}), material: () => ({}) })
  const [x, z, yaw] = fallsView
  let first
  for (const hz of [30, 60, 144]) {
    let hit
    const p = new Walker(colliders, (x, z, t, power, body) => { hit = { x, z, body } },
      undefined, () => falls.y)
    Object.assign(p, { x, z, yaw, pitch: -.22, y: land(x, z) + 1.62 })
    p.drop()
    assert(p.pebble.vx > 0)
    for (let i = 1; i <= 2 * hz && !p.sunkStone?.resting; i++)
      p.move({ forward: 0, side: 0 }, 1 / hz, i / hz)
    const b = p.sunkStone
    assert(hit.body.vx < 0 && b.x < hit.x)
    assert(b.resting)
    close(hit.body.radius, .15)
    close(b.y - land(b.x, b.z), .15)
    first ??= hit
    close(hit.x, first.x, .0002)
    close(hit.z, first.z, .0002)
    close(b.x, first.body.sunkStone.x, .002)
    close(b.z, first.body.sunkStone.z, .002)
  }
})

test('the waterfall lip preserves the upper surface slope across a full drop', () => {
  const level = x => x < falls.x ? falls.y : falls.y + falls.drop + .058 * (x - falls.x)
  let body
  const p = new Walker([], (x, z, t, a, b) => { body = b }, undefined, level)
  Object.assign(p, { x: falls.x + .008, z: falls.z - .25, yaw: -Math.PI / 2, pitch: -.6 })
  p.drop()
  Object.assign(p.pebble, {
    x: falls.x + .008, y: level(falls.x + .008) + .04, z: falls.z,
    vx: 0, vy: -4, vz: 0,
  })
  p.projectile(1 / 60, 1)
  close(body.slopeX, .058)
  close(body.slopeZ, 0)
})
