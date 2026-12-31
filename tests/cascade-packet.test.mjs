import assert from 'node:assert/strict'
import test from 'node:test'
import { fallsObstacles } from '../src/cascade-contact.js'
import { packCascade, unpackCascade } from '../src/cascade-packet.js'
import { cascadeSkin } from '../src/cascade-skin.js'
import { cascadeFlow, rate } from '../src/cascade.js'
import { falls } from '../src/jungle-creek.js'
import { ledgeFront } from '../src/falls-rock.js'

test('transferred cascade samples reproduce the full mesh at the same fractional tick', () => {
  const flow = cascadeFlow(), direct = cascadeSkin(), remote = cascadeSkin()
  const pebble = { x: 14.28, y: 1.3, z: 21.94, radius: .14, id: { height() {} } }
  let buffer, previous, sawSpray = false
  for (let j = 0; j < 5; j++) {
    const arm = { from: { name: 'forearm' }, radius: .055,
      a: { x: 14, y: 1.22, z: 21.86 + .05 * j }, b: { x: 14.33, y: 1.14, z: 22.12 } }
    const bodies = j ? fallsObstacles({ pebble }, [arm]) : []
    flow.advance(73 + j, () => falls.y, () => {}, bodies)
    const t = (flow.tick + j * .19) / rate, spray = j !== 2
    const packet = packCascade(t, flow, spray, buffer)
    if (buffer) assert.equal(packet.buffer, buffer)
    assert.equal(packet.obstacles.length, bodies.length)
    assert(packet.obstacles.every(b => !('id' in b)))
    assert(packet.events < flow.events.length)
    if (!spray) assert.equal(packet.events + packet.crowns, 0)
    if (packet.events && packet.crowns) sawSpray = true
    const received = structuredClone(packet, { transfer: [packet.buffer] })
    assert.equal(packet.buffer.byteLength, 0)
    const decoded = unpackCascade(received, previous)
    if (previous) assert.equal(decoded, previous)
    previous = decoded
    direct.update(t, flow, spray)
    remote.update(received.t, decoded, received.spray)
    const a = direct.geometry, b = remote.geometry
    assert.deepEqual(a.drawRange, b.drawRange)
    assert.deepEqual(a.index.array, b.index.array)
    for (const name in a.attributes)
      assert.deepEqual(a.attributes[name].array, b.attributes[name].array, name)
    buffer = structuredClone(received.buffer, { transfer: [received.buffer] })
  }
  assert(sawSpray)
})

test('a returning rim drop disappears in a rising pool and stays retired after it recedes', () => {
  const flow = cascadeFlow(), skin = cascadeSkin()
  let y = falls.y + .06
  const step = i => flow.advance(i, () => y, () => {})
  step(0)
  // At this launch time the middle drop is selected. Its centre starts
  // 1.6 mm above the raised water and crosses before tick 1.
  const crown = { stage: 2, x: 13, y: falls.y, z: falls.z, t: -.147,
    vx: -1, vz: 0, lift: 1, width: .27, bias: 0, knots: 2 }
  flow.crowns.push(crown)
  function visible(t, source) {
    skin.update(t, source, true)
    const { drawRange, index, attributes: { path } } = skin.geometry
    for (let j = 0; j < drawRange.count; j++) {
      const i = index.getX(j)
      if (path.getY(i) === 4 && path.getW(i) === Math.fround(crown.t)) return true
    }
    return false
  }
  function check(t, expected) {
    const remote = unpackCascade(packCascade(t, flow, true))
    assert.equal(visible(t, flow), expected)
    assert.equal(visible(t, remote), expected)
  }
  check(0, true)
  check(.8 / rate, false)
  check(0, true) // a fractional draw never advances the simulation
  step(1)
  y = falls.y
  step(2)
  assert(flow.crowns.includes(crown), 'the parent fan is still alive')
  check(2 / rate, false)
})

test('a moving obstruction retires only the rim drop it catches, including on ascent', () => {
  const flow = cascadeFlow()
  const advance = (i, bodies) => flow.advance(i, () => falls.y, () => {}, bodies)
  advance(0)
  const c = { stage: 2, x: 13, y: falls.y, z: falls.z, t: -.025,
    vx: -1, vz: 0, lift: 1, width: .56, bias: 0, knots: 7 }
  flow.crowns.push(c)
  const t = 1 / rate - c.t
  advance(1, [{ id: 1, x: c.x - t, y: c.y + t * (1.14 - 4.905 * t), z: c.z,
    rx: .009, ry: .009, rz: .009 }])
  advance(2)
  assert.equal(c.knots, 5)
})

test('a rising rim catches the underside of the lip without touching its open-water neighbour', () => {
  const flow = cascadeFlow(), z = falls.z - 1
  const advance = i => flow.advance(i, () => falls.y, () => {})
  advance(0)
  const c = { stage: 2, x: ledgeFront(1, z) + .09, y: falls.y, z, t: 0,
    vx: 0, vz: 0, lift: 4, width: .56, bias: 0, knots: 2 }
  const free = { ...c, x: c.x - .3 }
  flow.crowns.push(c, free)
  for (let i = 1; i <= 7; i++) advance(i)
  assert.equal(flow.rimMask(c, 7.5 / rate), 0)
  assert.equal(c.knots, 2, 'a fractional draw cannot retire a live tip')
  for (let i = 8; i <= 16; i++) advance(i)
  assert.equal(c.knots, 0, 'the tip cannot emerge above the stone')
  assert.equal(free.knots, 2)
})
