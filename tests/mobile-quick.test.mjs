import assert from 'node:assert/strict'
import test from 'node:test'
import { quickGI, quickResolution } from '../src/mobile-quick.js'
import {
  superResolution, readResolution, readSuperResolution, startPercent, saveResolution,
  readReconstructionProfile, saveReconstructionProfile, readReconstruction, saveReconstruction,
} from '../src/resolution.js'

function fixture(mode = 'native', saved, blocked = false, disabled = []) {
  const values = new Map(saved ? [['anua.lastTemporalMode', saved]] : [])
  const storage = {
    getItem: key => values.get(key),
    setItem: (key, value) => values.set(key, value),
  }
  const menu = {
    value: mode,
    options: [...Object.keys(superResolution), 'custom'].map(value => ({ value, disabled: disabled.includes(value) })),
  }
  const button = { setAttribute(name, value) { this[name] = value } }
  const calls = []
  const quick = quickResolution(button, menu, storage, (scale, name) => {
    menu.value = name
    calls.push([scale, name])
  }, blocked)
  return { quick, button, menu, values, calls }
}

test('the mobile quick switch restores Automatic by default and switches off to native, not a manual guess', () => {
  const { quick, button, menu, calls } = fixture('custom')
  assert.equal(button['aria-pressed'], 'false')
  assert.equal(button.title, undefined)
  quick.toggle()
  assert.equal(menu.value, 'automatic')
  assert.equal(button['aria-pressed'], 'true')
  assert.equal(button.title, undefined)
  quick.toggle()
  assert.equal(button['aria-pressed'], 'false')
  assert.deepEqual(calls, [['auto', 'automatic'], [100, 'native']])
})

test('Graphics changes and reloading while disabled preserve the chosen temporal mode', () => {
  const { quick, button, menu, values, calls } = fixture('quality')
  for (const [key, value] of [
    ['anua.effectScale', 'economy'],
    ['anua.reflections', 'adaptive'],
    ['anua.reconstructionProfile', 'classic'],
  ]) values.set(key, value)
  quick.toggle()
  assert.equal(values.get('anua.lastTemporalMode'), 'quality')
  menu.value = 'balanced'
  quick.sync()
  assert.equal(button['aria-pressed'], 'true')
  quick.toggle()
  quick.toggle()
  assert.deepEqual(calls.at(-1), [67, 'balanced'])
  assert.equal(values.get('anua.effectScale'), 'economy')
  assert.equal(values.get('anua.reflections'), 'adaptive')
  assert.equal(values.get('anua.reconstructionProfile'), 'classic')
  const reload = fixture('native', values.get('anua.lastTemporalMode'))
  reload.quick.toggle()
  assert.deepEqual(reload.calls, [[67, 'balanced']])
})

test('Automatic with Neural spatial and surface tracking reloads through the native quick switch', () => {
  const values = new Map([['anua.lastTemporalMode', 'quality']])
  const storage = { getItem: key => values.get(key), setItem: (key, value) => values.set(key, value) }
  assert(saveResolution(storage, 'auto', 'automatic'))
  assert(saveReconstructionProfile(storage, 'neural'))
  assert(saveReconstruction(storage, 42, true))
  // Use the real storage readers on every boot; don't feed the menu a
  // fabricated saved mode. The quick switch only saves resolution.
  function boot() {
    const percent = readResolution(storage, true, true)
    const menu = {
      value: readSuperResolution(storage, percent),
      options: [...Object.keys(superResolution), 'custom'].map(value => ({ value })),
    }
    const button = { setAttribute(name, value) { this[name] = value } }
    const quick = quickResolution(button, menu, storage, (scale, name) => {
      menu.value = name
      assert(saveResolution(storage, scale, name))
    }, false)
    function saved(expected, scale, start) {
      assert.equal(menu.value, expected)
      assert.equal(button['aria-pressed'], String(expected !== 'native'))
      assert.equal(readResolution(storage, true, true), scale)
      assert.equal(readSuperResolution(storage, scale), expected)
      assert.equal(startPercent(expected, scale, true), start)
      assert.equal(readReconstructionProfile(storage), 'neural')
      assert.deepEqual(readReconstruction(storage), { sharpness: 42, tracking: true })
      assert.equal(values.get('anua.lastTemporalMode'), 'automatic')
      assert(!values.has('anua.effectScale'), 'Quick switch may not persist implicit effects')
    }
    return { quick, saved }
  }
  let visit = boot()
  visit.saved('automatic', 'auto', 75)
  visit.quick.toggle()
  visit.saved('native', 100, 100)
  visit = boot()
  visit.saved('native', 100, 100)
  visit.quick.toggle()
  visit.saved('automatic', 'auto', 75)
  boot().saved('automatic', 'auto', 75)
})

test('an invalid or unavailable saved option falls back to supported Automatic; explicit diagnostics stay locked', () => {
  const { quick, calls } = fixture('native', 'quality', false, ['quality'])
  quick.toggle()
  assert.deepEqual(calls, [['auto', 'automatic']])
  const locked = fixture('quality', 'balanced', true)
  assert.equal(locked.button.disabled, true)
  locked.quick.toggle()
  assert.deepEqual(locked.calls, [])
  assert.equal(locked.values.get('anua.lastTemporalMode'), 'balanced')
})

test('Run selects sprint speed without issuing movement or rewriting the joystick direction', async t => {
  const { controls } = await import('../src/input.js')
  const element = () => {
    const attributes = new Map()
    return Object.assign(new EventTarget(), {
      setAttribute: (name, value) => attributes.set(name, value),
      getAttribute: name => attributes.get(name),
      classList: { add() {}, remove() {} },
      firstElementChild: { style: {} },
      setPointerCapture() {},
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 104, height: 104 }),
    })
  }
  const run = element(), stick = element(), canvas = element(), vertical = element()
  const originalWindow = globalThis.window, originalDocument = globalThis.document
  globalThis.window = new EventTarget()
  globalThis.document = Object.assign(new EventTarget(), {
    querySelector: () => stick,
    getElementById: id => id === 'run' ? run : vertical,
  })
  t.after(() => {
    globalThis.window = originalWindow
    globalThis.document = originalDocument
  })
  const player = {}
  const input = controls(canvas, player, { active: () => true, flight: () => null }, {
    mobile: true,
    point: (x, y) => ({ x, y }),
  })
  const event = (target, type, pointerId, clientX = 52, clientY = 52) =>
    target.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), {
      pointerType: 'touch', button: 0, pointerId, clientX, clientY,
    }))
  event(run, 'pointerdown', 1)
  event(run, 'pointerup', 1)
  assert.equal(run.getAttribute('aria-pressed'), 'true')
  const idle = { side: 0, forward: 0, fast: false }
  assert.deepEqual(input.read(), idle)
  event(canvas, 'pointerdown', 2)
  event(canvas, 'pointermove', 2, 104, 52)
  assert.deepEqual(input.read(), { side: 1, forward: 0, fast: true })
  for (const climb of [{ kind: 'vault' }, null]) {
    player.climb = climb
    input.syncRunMode()
    assert.equal(run.getAttribute('aria-pressed'), 'true')
    assert.deepEqual(input.read(), { side: 1, forward: 0, fast: true })
  }
  event(canvas, 'pointermove', 2, 52, 104)
  assert.deepEqual(input.read(), { side: 0, forward: -1, fast: true })
  event(canvas, 'pointermove', 2)
  assert.deepEqual(input.read(), idle)
  event(canvas, 'pointerup', 2)
  assert.deepEqual(input.read(), idle)
  assert.equal(run.getAttribute('aria-pressed'), 'true')
  input.clear()
  assert.equal(run.getAttribute('aria-pressed'), 'false')
})

test('GI gear and side buttons share one lazy load, benchmark lock, and history reset per change', async () => {
  const buttons = Array.from({ length: 2 }, () => ({ setAttribute(key, value) { this[key] = value } }))
  let loads = 0, resets = 0, locked = false
  const download = Promise.withResolvers()
  const indirect = {
    available: false, mode: 'off',
    async prepareBounce() { loads++; await download.promise; this.available = true },
    toggle() { this.mode = this.mode === 'on' ? 'off' : 'on' },
  }
  const gi = quickGI(buttons, { indirect, resetHistory() { resets++ } }, () => locked)
  function state(on, busy = false) {
    assert.equal(indirect.mode, on ? 'on' : 'off')
    for (const button of buttons) {
      assert.equal(button.disabled, busy || locked)
      assert.equal(button['aria-busy'], String(busy))
      assert.equal(button['aria-pressed'], String(on))
    }
  }
  state(false)
  assert.equal(loads, 0)
  const first = gi.toggle()
  state(false, true)
  await gi.toggle()
  assert.equal(loads, 1)
  locked = true
  gi.sync()
  download.resolve()
  await first
  await gi.toggle()
  state(false)
  assert.equal(resets, 0)
  locked = false
  gi.sync()
  state(false)
  await gi.toggle()
  state(true)
  await gi.toggle()
  state(false)
  assert.equal(loads, 1)
  assert.equal(resets, 2)
})

test('a failed GI request leaves both buttons ready to retry without activating the field', async t => {
  t.mock.method(console, 'warn', () => {})
  const buttons = Array.from({ length: 2 }, () => ({ setAttribute(key, value) { this[key] = value } }))
  const indirect = { mode: 'off', async prepareBounce() { throw Error('unavailable') } }
  const gi = quickGI(buttons, { indirect }, () => false)
  await gi.toggle()
  for (const button of buttons) {
    assert.equal(button.disabled, false)
    assert.equal(button['aria-busy'], 'false')
    assert.equal(button['aria-pressed'], 'false')
  }
})
