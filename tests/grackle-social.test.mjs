import test from 'node:test'
import assert from 'node:assert/strict'
import { observePeer, peerClear, socialScore, flightConflict } from '../src/grackle-social.js'

const visible = () => true
const here = (x, y = 0, z = 0) => ({ x, y, z })
function pair() {
  function bird(x, seed) {
    return {
      seed,
      position: here(x),
      day: { roost: false },
      events: { finds: 0, fruit: 0 },
      alarm: 0,
      hunger: 0.85,
      sleep: 0,
      lastScare: -Infinity,
      state: 'scan',
      age: 0,
    }
  }
  const a = bird(0, 298)
  const b = bird(3, 126)
  a.peer = b
  b.peer = a
  return [a, b]
}

test('only a witnessed startle triggers a delayed response, once and without an echo', () => {
  const [a, b] = pair()
  b.flight = { to: here(8, 6) }
  assert.equal(observePeer(a, 0, visible).alert, 0)
  assert.equal(observePeer(a, 0.26, visible).alert, 0)
  b.lastScare = 1
  assert.equal(observePeer(a, 1, visible).flee, false)
  b.position.x = 3.5
  assert.equal(observePeer(a, 1.08, visible).alert, 0)
  const cue = observePeer(a, 1.24, visible)
  assert.ok(cue.alert > 0.2 && cue.flee)
  assert.deepEqual(cue.look, here(3))
  assert.equal(observePeer(a, 1.25, visible).alert, 0)
  a.lastScare = 1.25
  a.flight = { to: here(5, 7) }
  b.flight = null
  for (let i = 0; i < 60; i++) assert.equal(observePeer(b, 1.26 + i / 60, visible).alert, 0)
})

test('an unseen escape, a distant escape and sleep have distinct consequences', () => {
  for (const mode of ['hidden', 'sleep', 'far', 'palm']) {
    const [a, b] = pair()
    b.flight = { to: here(10, 4) }
    b.lastScare = 0
    if (mode === 'sleep') a.sleep = 1
    if (mode === 'far') b.position.x = 8
    if (mode === 'palm') a.site = { type: 'palm' }
    observePeer(a, 0, () => mode !== 'hidden')
    a.sleep = 0
    const cue = observePeer(a, 0.24, visible)
    assert.equal(cue.flee, false)
    assert.equal(cue.alert > 0, mode === 'far' || mode === 'palm')
  }
})

test('observed food draws a glance and changes nearby choices without revealing later movement', () => {
  for (const event of ['finds', 'fruit']) {
    const [a, b] = pair()
    const patch = here(4.6)
    observePeer(a, 0, visible)
    const ordinary = socialScore(a, patch, 0)
    b.events[event]++
    assert.equal(observePeer(a, 0.03, visible).look, null)
    b.position.x = 12
    const cue = observePeer(a, 0.4, () => false)
    assert.deepEqual(cue.look, here(3))
    assert.ok(socialScore(a, patch, 0.4) > ordinary)
    assert.equal(socialScore(a, patch, 17), 0)
    b.events[event]++
    observePeer(a, 18, () => false)
    assert.equal(socialScore(a, here(10), 18.5), 0)
  }
})

test('nearby roosts gain value while exact supports and arriving slots stay reserved', () => {
  const [a, b] = pair()
  b.site = { ...b.position, crown: {} }
  const other = { ...here(5), crown: b.site.crown }
  observePeer(a, 0, visible)
  assert.equal(socialScore(a, b.site, 0), -Infinity)
  const byDay = socialScore(a, other, 0)
  a.day.roost = true
  assert.ok(socialScore(a, other, 0) > byDay)
  b.flight = { to: here(7, 4) }
  assert.equal(socialScore(a, here(7.1, 4), 0), -Infinity)
  assert.ok(peerClear(a, here(7)))
  b.flight = null
  b.target = here(4)
  assert.ok(!peerClear(a, here(4.3)))
  a.peer = null
  assert.ok(peerClear(a, here(4.3)))
  assert.equal(socialScore(a, b.site, 0), 0)
  assert.equal(observePeer(a, 1, visible).look, null)
})

test('projected flights compare simultaneous positions between samples and after touchdown', () => {
  const [a, b] = pair()
  const line = (f, t) => here(f.from + f.speed * t, f.y, 0)
  const forward = { from: 0, speed: 10, duration: 1, y: 0 }
  b.position = here(10)
  b.flight = { from: 10, speed: -10, duration: 1, y: 0 }
  assert.ok(flightConflict(a, forward, line))
  b.flight.y = b.position.y = 2
  assert.ok(!flightConflict(a, forward, line))
  b.position = here(16)
  b.flight = { from: 16, speed: -5, duration: 2, y: 0 }
  assert.ok(flightConflict(a, forward, line))
  b.flight = null
  assert.ok(!flightConflict(a, forward, line))
  b.position = here(4)
  assert.ok(flightConflict(a, forward, line))
  a.peer = null
  assert.ok(!flightConflict(a, forward, line))
})
