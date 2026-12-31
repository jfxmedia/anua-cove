import assert from 'node:assert/strict'
import test from 'node:test'
import { createPressure } from '../src/particle-pressure.js'

test('native upload graph and missed-frame corrections match the JavaScript solver exactly', () => {
  const wasm = createPressure(), js = createPressure(wasm.capacity, false)
  assert.equal(wasm.input.buffer, wasm.neighbors.buffer)
  assert.throws(() => wasm.prepare(wasm.capacity + 1), RangeError)
  let seed = 4552
  const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 2 ** 32
  for (const [count, width] of [[3072, 0], [174, .23], [3072, 1.3], [1, 1], [0, 0], [315, .49]]) {
    for (let i = 0; i < count; i++) {
      wasm.input.set([(random() - .5) * width, random() * width, (random() - .5) * width,
        .000005 + .00029 * random(), random(), -4 * random(), random(), 0], 8 * i)
    }
    js.input.set(wasm.input)
    wasm.prepare(count)
    js.prepare(count)
    const end = js.neighbors[count + 1]
    assert.deepEqual(wasm.neighbors.subarray(0, end), js.neighbors.subarray(0, end))
    assert.deepEqual(wasm.solve().subarray(0, 4 * count), js.solve().subarray(0, 4 * count))
  }
})

test('nearby jets exchange tangential velocity until they separate', () => {
  const p = createPressure(2)
  p.input.set([0, .5, -.03, .000125, 0, -4.5, 0, 0, 0, .5, .03, .000125, 0, -3, 0, 0])
  p.prepare(2)
  const pair = p.solve()
  assert(pair[1] > 0 && pair[5] < 0)
  assert(Math.abs(pair[1] + pair[5]) < 1e-6)
  const density = pair[3]
  p.input[10] = .15
  p.prepare(2)
  const separate = p.solve()
  assert(separate[3] < density && separate[7] < density)
  for (const i of [0, 1, 2, 4, 5, 6]) assert.equal(Math.abs(separate[i]), 0)
})

test('a compressed sheet spreads outwards and follows a uniform change of velocity', () => {
  const p = createPressure(80)
  for (let i = 0; i < 80; i++)
    p.input.set([0, 1 - .023 * (i >> 4), .051 * (i % 16 - 7.5), .00025, 0, -1.38, 0, 0], i * 8)
  p.prepare(80)
  const spread = p.solve().slice()
  assert(spread[4 * 40 + 3] > 1)
  assert(spread[4 * 32 + 2] < 0 && spread[4 * 47 + 2] > 0)
  for (let i = 0; i < 80; i++) p.input[i * 8 + 5] = -4.5
  p.prepare(80)
  const falling = p.solve()
  for (let i = 0; i < spread.length; i++) assert(Math.abs(spread[i] - falling[i]) < 1e-6)
  p.prepare(1)
  const lone = p.solve()
  assert.equal(Math.hypot(lone[0], lone[1], lone[2]), 0)
})

test('overlapping drops of unequal volume separate without adding net momentum', () => {
  // More parcels than one neighbourhood can hold. Even at saturation a
  // retained contact must exert equal and opposite impulses on both drops.
  const count = 53
  const p = createPressure(count)
  for (let i = 0; i < count; i++)
    p.input.set([-.4, .6, 0, .000005 + .00029 * i / count, 0, -3, 0, 0], i * 8)
  p.prepare(count)
  const dv = p.solve()
  let net = 0, total = 0
  for (let i = 0; i < count; i++) {
    const impulse = p.input[8 * i + 3] * dv[4 * i]
    net += impulse
    total += Math.abs(impulse)
  }
  assert(total > 0 && Math.abs(net) < total * 1e-6)
})
