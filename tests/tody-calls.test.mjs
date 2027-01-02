import test from 'node:test'
import assert from 'node:assert/strict'
import { todyCalls } from '../src/tody-calls.js'
import { riverNote } from '../src/river-calls.js'
import { soundScene } from '../src/sound-scene.js'

const player = { x: 0, y: 1.62, z: -5, yaw: 0, effort: 0 }
const pair = gap => [0, 1].map(id => ({
  id, state: 'watch', active: true, x: id * gap, y: 1.3, z: -5, alarmAt: -Infinity,
}))

function listen(hour, gap) {
  const birds = pair(gap), calls = todyCalls(birds)
  const events = []
  for (let i = 0; i < 600 * 60; i++) {
    const t = i / 60
    calls.step(t, player, hour)
    for (const b of birds) if (b.voice?.at === t) events.push({ id: b.id, ...b.voice })
  }
  return events
}

test('tody bouts stay short and sparse, more often ticking when separated', () => {
  const dawn = listen(6.5, 2), apart = listen(6.5, 13)
  const ticks = events => events.filter(e => e.kind === 'todyTick').length
  assert(ticks(apart) > ticks(dawn) && ticks(dawn) > 0)
  assert(dawn.length > listen(12, 2).length)
  assert.equal(listen(20, 2).length, 0)
  for (const events of [dawn, apart]) {
    let count = 1
    for (let i = 1; i < events.length; i++) {
      const { at, kind, id } = events[i], last = events[i - 1]
      const gap = at - last.at
      if (gap >= 17) {
        count = 1
        continue
      }
      assert.equal(last.id, id)
      assert.equal(last.kind, kind)
      const tick = kind === 'todyTick'
      assert(++count <= (tick ? 4 : 2))
      assert(tick ? gap >= 1 / 3 && gap < 1 : gap > 0.9 && gap < 1.1)
    }
  }
})

test('the pitched trill and tick buffers open the bill on each pulse, even muted', () => {
  const birds = pair(2), calls = todyCalls(birds)
  const notes = new Map(listen(6.5, 2).map(e => [e.kind, e]))
  assert.equal(notes.size, 3)
  for (const [kind, e] of notes) {
    const data = riverNote({
      createBuffer(_, n) {
        const samples = new Float32Array(n)
        return { getChannelData: () => samples }
      },
    }, kind, 24000).getChannelData(0)
    assert(data.every(v => Number.isFinite(v) && Math.abs(v) < 0.6))
    calls.reset(e.at)
    const b = birds[e.id]
    b.voice = e
    let opened = false, count = 0
    for (let i = 0; i < data.length; i += 12) {
      calls.step(e.at + i / (24000 * e.pitch), player, 7)
      if (b.gape && !opened) count++
      opened = !!b.gape
      if (!opened) assert(Math.abs(data[i]) < 0.04)
    }
    assert.equal(count, kind === 'todyTick' ? 1 : 7)
    assert(Math.max(...data) > 0.1)
  }
})

test('a direct flush interrupts both partners, with recovery and no catch-up burst', () => {
  const birds = pair(13), calls = todyCalls(birds)
  const quiet = () => birds.every(b => !b.voice && !b.gape)
  calls.step(20, player, 7)
  const caller = birds.find(b => b.voice)
  assert(caller)
  const note = caller.voice
  calls.step(20, player, 7)
  assert.equal(caller.voice, note)
  birds.find(b => b !== caller).alarmAt = 20.01
  for (let i = 1; i <= 600; i++) {
    calls.step(20 + i / 60, player, 7)
    assert(quiet())
  }
  calls.step(100, player, 7)
  assert.equal(birds.filter(b => b.voice).length, 1)
  calls.reset()
  assert(quiet())
  for (const b of birds) b.alarmAt = -Infinity
  calls.step(20, player, 7)
  assert.deepEqual(caller.voice, note)
  calls.step(20.02, { ...player, x: 200 }, 7)
  assert(quiet())
  Object.assign(birds[0], { state: 'feed' })
  Object.assign(birds[1], { active: false })
  calls.step(100, player, 7)
  assert(quiet())
})

test('the scene pans each nearby call once, skipping stale and distant sources', () => {
  const birds = pair(2), view = {
    camera: { position: player }, todies: { birds }, colliders: [],
    swash: { cells: [], spring: { index: () => -1 }, level: () => 0 },
    water: { wash: { ledges: [] }, wavelets: { wake: {} } },
  }
  const cues = []
  const scene = soundScene(view, player, {
    play: (...args) => cues.push(args), loop() {}, follow() {}, immerse() {},
  }, 7)
  for (const [i, x] of [2, -8, 27, 1].entries()) {
    birds[0].voice = { at: i, kind: 'todyTick', pitch: 1, source: { ...player, x } }
    scene.update(i + (i === 3 ? 0.3 : 0.02), 7)
    scene.update(i + 0.4, 7)
  }
  const shots = cues.filter(c => c[0] === 'todyTick')
  assert.equal(shots.length, 2)
  assert(shots[0][3] > 0 && shots[1][3] < 0 && shots[0][1] > shots[1][1])
})
