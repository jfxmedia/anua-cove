import test from 'node:test'
import assert from 'node:assert/strict'
import {
  effectScales,
  percentages,
  readEffects,
  readResolution,
  renderSize,
  saveEffects,
  saveResolution,
} from '../src/resolution.js'

test('The PC and phone retain different local settings and can return to native', () => {
  const profile = () => {
    const map = new Map()
    return { getItem: (k) => map.get(k), setItem: (k, v) => map.set(k, v) }
  }
  const pc = profile(),
    phone = profile()
  assert.equal(readResolution(pc), 100)
  for (const percent of percentages) {
    assert.equal(saveResolution(pc, percent), true)
    assert.equal(readResolution(pc), percent)
    assert.equal(readResolution(phone), 100)
  }
  saveResolution(phone, 80)
  saveResolution(pc, 100)
  assert.equal(readResolution(phone), 80)
  assert.equal(readResolution(pc), 100)
  assert.equal(saveResolution(pc, 22), false)
})

test('effects persist independently of the view and only choose integral projector grids', () => {
  const saved = new Map()
  const storage = { getItem: (k) => saved.get(k), setItem: (k, v) => saved.set(k, v) }
  assert.equal(readEffects(storage, true), 'balanced')
  assert.equal(readEffects(storage, false), 'full')
  saveResolution(storage, 80)
  for (const [choice, preset] of Object.entries(effectScales)) {
    assert.equal(saveEffects(storage, choice), true)
    assert.equal(readEffects(storage, true), choice)
    assert.equal(readEffects(storage, false), choice)
    assert.equal(readResolution(storage), 80)
    assert.equal(preset.caustics % 8, 0)
  }
  for (const bad of ['__proto__', 'constructor', 'toString', '', null]) {
    assert.equal(saveEffects(storage, bad), false)
    assert.equal(readEffects({ getItem: () => bad }, true), 'balanced')
  }
})

test('Unavailable or malformed storage falls back safely', () => {
  const fail = () => {
    throw Error('storage denied')
  }
  for (const storage of [undefined, { getItem: fail, setItem: fail }]) {
    assert.equal(readResolution(storage), 100)
    assert.equal(saveResolution(storage, 80), false)
    assert.equal(readEffects(storage, true), 'balanced')
    assert.equal(saveEffects(storage, 'full'), false)
  }
  for (const item of ['NaN', '0', '90%', '125', null, '-75']) {
    assert.equal(readResolution({ getItem: () => item }), 100)
  }
})

test('Only the scene scales. High DPI, rotation, viewport limits and rounding keep the same field of view', () => {
  const limits = { width: 4096, height: 4096 }
  const size = (width, height, dpr, pct) => renderSize({ width, height }, dpr, limits, pct)
  assert.deepEqual(size(1280, 720, 2, 85), {
    width: 2176,
    height: 1224,
    outputWidth: 2560,
    outputHeight: 1440,
    scale: 0.85,
  })
  assert.deepEqual(size(720, 1280, 2, 85), {
    width: 1224,
    height: 2176,
    outputWidth: 1440,
    outputHeight: 2560,
    scale: 0.85,
  })
  assert.deepEqual(size(4096, 2048, 2, 75), {
    width: 3072,
    height: 1536,
    outputWidth: 4096,
    outputHeight: 2048,
    scale: 0.375,
  })
  assert.equal(size(321, 539, 1.25, 90).width, 361)
  assert.equal(size(1, 1, 1, 50).width, 2)
  assert.equal(size(1024, 700, 1, 0).width, 1024)
})
