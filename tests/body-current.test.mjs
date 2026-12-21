import test from 'node:test'
import assert from 'node:assert/strict'
import { Walker } from '../src/physics.js'
import { pushWater } from '../src/body-current.js'
import { WakeInput } from '../src/wake-input.js'
import { TidePool } from '../src/tide-pool.js'
import { sandBounds } from '../src/wave-layout.js'
import { land } from '../src/coast.js'

function channel(speed = 0) {
  const b = new TidePool({ at: () => null }, false, sandBounds)
  b.time = 0
  b.model.bed.fill(-0.25)
  b.model.reset()
  b.model.u.fill(speed)
  return b
}

test('body transfers momentum to wet cells and raises a bow without creating water', () => {
  const b = channel()
  const { model: m } = b
  const p = { x: -1, z: -2, depth: 0.25, lift: 0, vx: 1.7, vz: 0, steering: true }
  const volume = m.volume()
  pushWater(p, b, p.vx, 0, 1 / 100)
  const gain = m.u.reduce((q, u, i) => q + u * m.depth[i], 0) * 1000 * b.dx ** 2
  assert(gain > 0.4)
  assert(Math.abs((1.7 - p.vx) * 76 - gain) < 1e-10)
  m.advance(b.dt)
  assert(m.depth[b.index(-0.9, -2)] > 0.25)
  assert(m.depth[b.index(-1.1, -2)] < 0.25)
  assert(Math.abs(m.volume() - volume) < 1e-10)
})

test('wading resists an opposing current, planted feet brace and lifted feet clear the flow', () => {
  const cross = (flow, side, lift = 0) => {
    const b = channel(flow)
    const p = new Walker([], () => {}, undefined, (x, z) => land(x, z) + 0.44, () => b)
    Object.assign(p, { x: -1, z: -2, yaw: 0, lift, airborne: !!lift })
    for (let i = 1; i <= (lift ? 12 : 30); i++) {
      p.move({ forward: 0, side }, 1 / 60, i / 60)
      b.model.advance(b.dt)
      b.model.advance(b.dt)
    }
    return p
  }
  assert(cross(-0.82, 1).x < cross(0.82, 1).x - 0.01)
  const braced = cross(-0.82, 0)
  assert.equal(braced.x, -1)
  assert(braced.currentX < -0.4 && braced.surge > 0)
  const up = cross(-0.82, 0, 0.8)
  assert.equal(up.currentX, 0)
})

test('offshore swimming follows the wave slope and weakens under a dive', () => {
  function drift(slope, dive) {
    const p = new Walker([], () => {}, undefined, (x) => slope * x)
    Object.assign(p, {
      x: 0,
      z: -22,
      yaw: 0,
      swimming: true,
      diving: dive,
      diveDepth: 1,
      y: dive ? -1 : 0.2,
    })
    p.move({ forward: 0, side: 0 }, 0.8, 0.8)
    return p.x
  }
  const left = drift(0.08, false)
  assert(left < -0.015 && drift(-0.08, false) > 0.015)
  assert(Math.abs(drift(0.08, true)) < -left * 0.65)
})

test('relative slip drives a wake around planted legs and cancels when drifting with the water', () => {
  function flow(v) {
    const w = new WakeInput()
    const p = { x: 0, z: 0, lift: 0, depth: 0.3, currentX: 0.8, strideMetres: 0 }
    w.follow(p, 0)
    w.step(0)
    p.x += v / 60
    w.follow(p, 1 / 60)
    w.step(1 / 60)
    return w
  }
  const still = flow(0)
  assert(still.active && still.pose.ux < 0)
  assert.equal(still.pose.vx, 0)
  assert(!flow(0.8).active)
})

test('reversing a cross-current leaves the wake sources under the same planted legs', () => {
  const wake = new WakeInput()
  const p = { x: 1, z: 2, depth: 0.3, lift: 0, heading: 0, gaitDistance: 0.4 }
  const contacts = []
  wake.stamp = (x, z, r, fx) => contacts.push([x, z, fx])
  wake.follow(p, 0)
  for (const sign of [1, -1]) {
    p.currentX = sign * 0.8
    const t = sign > 0 ? 1 / 60 : 2 / 60
    wake.follow(p, t)
    wake.step(t)
    assert.deepEqual(contacts.splice(0), [[1 - 0.118, 2, -sign], [1 + 0.118, 2, -sign]])
  }
})
