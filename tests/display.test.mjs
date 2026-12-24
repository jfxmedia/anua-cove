import test from 'node:test'
import assert from 'node:assert/strict'
import { createDisplay, gamePoint } from '../src/display.js'

test('phone viewport coordinates invert a clockwise screen turn', () => {
  for (const [x, y] of [
    [0, 0],
    [844, 390],
    [54, 248],
    [633, 106],
  ]) {
    assert.deepEqual(gamePoint(390 - y, x, true, 390), { x, y })
    assert.deepEqual(gamePoint(x, y, false, 844), { x, y })
  }
})

test('native lock follows fullscreen, physical rotation cancels fallback, Back releases lock', async (t) => {
  const calls = []
  const w = new EventTarget(),
    d = new EventTarget()
  let turn, redraws = 0
  d.body = {
    classList: {
      toggle(name, enabled) {
        assert.equal(name, 'turned')
        turn = enabled
      },
    },
  }
  d.documentElement = {
    async requestFullscreen() {
      calls.push('fullscreen')
      d.fullscreenElement = d.documentElement
      d.dispatchEvent(new Event('fullscreenchange'))
    },
  }
  const orientation = {
    async lock(mode) {
      assert(d.fullscreenElement)
      calls.push(mode)
      assert(turn)
      globalThis.innerWidth = 844
      globalThis.innerHeight = 390
      w.dispatchEvent(new Event('resize'))
    },
    unlock() {
      calls.push('unlock')
    },
  }
  for (const [key, value] of Object.entries({
    window: w,
    document: d,
    screen: { orientation },
    innerWidth: 390,
    innerHeight: 844,
  })) {
    const prev = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true })
    t.after(() => {
      if (prev) Object.defineProperty(globalThis, key, prev)
      else delete globalThis[key]
    })
  }
  const landscape = {},
    fullscreen = {
      setAttribute() {},
      querySelector() {
        return this
      },
    }
  const display = createDisplay({ mobile: true, landscape, fullscreen, resize() { redraws++ }, note: assert.fail })
  assert.equal(landscape.hidden, false)
  w.dispatchEvent(new Event('resize'))
  d.dispatchEvent(new Event('fullscreenchange'))
  assert.equal(redraws, 0)
  await landscape.onclick()
  assert.deepEqual(calls, ['fullscreen', 'landscape'])
  assert.equal(turn, false)
  assert.equal(redraws, 2) // fallback mapping, then physical rotation
  w.dispatchEvent(new Event('resize'))
  d.dispatchEvent(new Event('fullscreenchange'))
  assert.equal(redraws, 2)
  assert.deepEqual([display.width, display.height], [844, 390])
  assert.deepEqual(display.point(40, 115), { x: 40, y: 115 })
  assert.equal(landscape.hidden, true)
  d.fullscreenElement = null
  d.dispatchEvent(new Event('fullscreenchange'))
  assert.deepEqual(calls, ['fullscreen', 'landscape', 'unlock'])
  globalThis.innerWidth = 390
  globalThis.innerHeight = 844
  w.dispatchEvent(new Event('resize'))
  assert.equal(landscape.hidden, false)
  assert.deepEqual([display.width, display.height], [390, 844])
  assert.equal(turn, false)
  assert.equal(redraws, 3)
})
