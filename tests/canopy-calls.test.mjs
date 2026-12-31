import test from 'node:test'
import assert from 'node:assert/strict'
import { canopyCalls, canopyNote } from '../src/canopy-calls.js'
import { soundScene } from '../src/sound-scene.js'
import { land } from '../src/coast.js'
import { route } from '../src/mountain.js'

const birds = () => ['tanager', 'tanager', 'trogon', 'trogon'].map((species, id) => ({
  id, species, x: 10 * id, y: 12, z: 0, state: 'watch',
}))
const listener = { x: 0, y: 1.62, z: 0, yaw: 0, effort: 0 }
function listen(hour, seconds = 300) {
  const flock = birds(), calls = canopyCalls(flock)
  const events = []
  for (let i = 0; i < seconds * 60; i++) {
    const t = i / 60
    calls.step(t, listener, hour)
    for (const b of flock) if (b.voice?.at === t) events.push({ id: b.id, ...b.voice })
  }
  return events
}

test('steady trogon whistles, alternating tanager notes and quieter hours', () => {
  const dawn = listen(7), dusk = listen(17), noon = listen(12)
  const trogon = dawn.filter(e => e.kind === 'kew')
  const burst = trogon.filter(e => e.at - trogon[0].at < 9)
  assert(burst.length >= 15 && burst.length <= 20)
  for (let i = 1; i < burst.length; i++) {
    const dt = burst[i].at - burst[i - 1].at
    assert(dt >= 1 / 3 && dt <= 0.5)
    assert.equal(burst[i].id, burst[0].id)
  }
  const tanagers = dawn.filter(e => e.id < 2)
  assert.deepEqual(tanagers.slice(0, 2).map(e => e.kind), ['seet', 'suu'])
  assert(tanagers.some(e => e.kind === 'twitter'))
  assert(tanagers.some((e, i) => i && e.id !== tanagers[i - 1].id && e.at - tanagers[i - 1].at < 1.2))
  assert(dawn.some(e => e.kind === 'chup'))
  assert(dawn.length > 1.5 * noon.length && dusk.length > 1.5 * noon.length)
  assert.equal(listen(22, 60).length, 0)
})

test('original notes are bounded, finite, silent at the edges and in time with the jaw', () => {
  const ctx = {
    createBuffer(channels, n, rate) {
      assert.equal(channels, 1)
      const data = new Float32Array(n)
      return { duration: n / rate, getChannelData: () => data }
    },
  }
  const notes = new Map()
  for (const note of listen(8)) notes.set(note.kind, note)
  assert.equal(notes.size, 5)
  const flock = birds(), calls = canopyCalls(flock)
  for (const { kind, pitch, id } of notes.values()) {
    const clip = canopyNote(ctx, kind, 24000)
    const data = clip.getChannelData(0)
    assert(data.every(n => Number.isFinite(n) && Math.abs(n) < 0.4))
    assert(Math.max(...data) > 0.1)
    assert.equal(data[0], 0)
    assert(Math.abs(data.at(-1)) < 0.0001)
    const b = flock[id]
    calls.reset()
    b.voice = { at: 0, kind, source: listener, pitch }
    calls.step(clip.duration * 0.4 / pitch, listener, 7)
    assert.equal(b.gape, 1)
    calls.step(clip.duration / pitch, listener, 7)
    assert(b.gape < 0.001)
  }
})

test('alarms interrupt a song once, sleep and leaving the range silence active voices', () => {
  const flock = birds(), calls = canopyCalls(flock)
  const first = listen(7, 30).find(e => e.kind === 'kew')
  const b = flock[first.id]
  calls.step(first.at, listener, 7)
  assert.equal(b.voice.kind, 'kew')
  b.state = 'fly'
  calls.alarm(b, first.at + 0.2)
  const last = b.voice
  calls.alarm(b, first.at + 0.3)
  assert.equal(last, b.voice)
  assert.equal(last.kind, 'chup')
  calls.step(first.at + 0.4, listener, 7)
  assert.equal(b.voice, null)
  b.state = 'watch'
  calls.step(first.at + 1, listener, 7)
  assert.equal(b.voice, null)
  calls.reset()
  calls.step(first.at, { ...listener, x: 500 }, 7)
  assert(flock.every(b => !b.voice && !b.gape))
  calls.reset()
  calls.step(first.at, listener, 7)
  assert(b.voice)
  calls.step(first.at + 0.05, listener, 19)
  assert(flock.every(b => !b.voice && !b.gape))
  calls.reset()
  b.carry = 'fig'
  calls.alarm(b, 2)
  calls.step(2.03, listener, 7)
  assert(flock.every(b => !b.voice && !b.gape))
})

test('the slope screens distant notes, overhead pan is narrow and stale events never replay', () => {
  const [x, z, h] = route[642]
  const p = { ...listener, x, z, y: h + 1.62 }
  const flock = birds()
  const view = {
    camera: { position: p }, canopyBirds: { birds: flock }, colliders: [],
    swash: { cells: [], spring: { index: () => -1 }, level: () => 0 },
    water: { wash: { ledges: [] }, wavelets: { wake: {} } },
  }
  const cues = []
  const audio = soundScene(view, p, {
    play: (...args) => cues.push(args), follow() {}, immerse() {}, loop() {},
  }, 1)
  // From the shorter trail, the next fold screens only the lower call.
  const low = land(510, 112) + 7
  for (const [i, source] of [
    { x: x + 1.9, y: h + 14, z }, { x: x + 200, y: h + 7, z },
    { x: 510, y: low, z: 112 }, { x: 510, y: low + 24, z: 112 },
  ].entries()) {
    flock[i].voice = { at: 0.5, source, pitch: 1, kind: i < 2 ? 'suu' : 'kew' }
  }
  audio.update(0.51, 12)
  audio.update(0.59, 12)
  assert.equal(cues.length, 3)
  const [near, behind, above] = cues
  assert(near[3] > 0 && near[3] < 0.2 && behind[3] < 0)
  assert(behind[4] < above[4] && behind[1] < above[1])
  assert(behind[5].delay > 0.1 && near[5].delay < 0.04)
  flock[2].voice.at = 1
  audio.update(1.3, 12)
  assert.equal(cues.length, 3)
})
