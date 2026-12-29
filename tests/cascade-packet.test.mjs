import assert from 'node:assert/strict'
import test from 'node:test'
import { fallsObstacles } from '../src/cascade-contact.js'
import { packCascade, unpackCascade } from '../src/cascade-packet.js'
import { cascadeSkin } from '../src/cascade-skin.js'
import { cascadeFlow, rate } from '../src/cascade.js'
import { falls } from '../src/jungle-creek.js'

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
