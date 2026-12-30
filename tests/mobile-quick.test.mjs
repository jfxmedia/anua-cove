import assert from 'node:assert/strict'
import test from 'node:test'
import { quickResolution } from '../src/mobile-quick.js'
import { superResolution } from '../src/resolution.js'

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
  quick.toggle()
  assert.equal(menu.value, 'automatic')
  assert.equal(button['aria-pressed'], 'true')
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
