import test from 'node:test'
import assert from 'node:assert/strict'
import { soundScene } from '../src/sound-scene.js'
import { callGape, riverCall, riverNote } from '../src/river-calls.js'

const rate = 24000
const context = {
  createBuffer(channels, samples, hz) {
    assert.equal(channels, 1)
    const data = new Float32Array(samples)
    return { duration: samples / hz, getChannelData: () => data }
  },
}

test('each call has a distinct temporal signature and the jaw follows the pitched syllables', () => {
  for (const [species, mode, kind, count] of [
    ['kiskadee', null, 'kiskadee', 3], ['kiskadee', 'alarm', 'protest', 1],
    ['kingfisher', null, 'kingfisher', 2], ['kingfisher', 'alarm', 'rattle', 5],
  ]) {
    const b = { species, x: 0, y: 0, z: 0 }
    riverCall(b, 2, mode)
    assert.equal(b.voice.kind, kind)
    const data = riverNote(context, kind, rate).getChannelData(0)
    assert(data.every(v => Number.isFinite(v) && Math.abs(v) < 1))
    const peaks = []
    let open = false
    for (let i = 0; i < data.length; i += 4) {
      const mouth = callGape(b, 2 + i / (rate * b.voice.pitch))
      const peak = Math.abs(data[i])
      if (mouth && !open) peaks.push(0)
      if (mouth) peaks[peaks.length - 1] = Math.max(peaks.at(-1), peak)
      else assert(peak < 0.04)
      open = !!mouth
    }
    assert.equal(peaks.length, count)
    assert(peaks.every(v => v > 0.05))
    if (kind === 'kiskadee') assert(peaks[0] > peaks[1] && peaks[2] > peaks[1])
  }
})

test('creek calls and a fishing splash pan independently, once, without replay on return', () => {
  const p = { x: 0, y: 1.62, z: -5, yaw: 0, effort: 0 }
  const birds = [
    { species: 'kingfisher', x: -2, y: 1.1, z: -5 },
    { species: 'kiskadee', x: 2, y: 2.2, z: -5 },
    { species: 'kiskadee', x: 120, y: 2.2, z: -5 },
  ]
  const splash = { x: -1, z: -5, y: 0.1, at: 0.05, power: 0.2 }
  const view = {
    camera: { position: p }, riverBirds: { birds, splash }, colliders: [],
    swash: { cells: [], spring: { index: () => -1 }, level: () => 0, sample: () => 1 },
    water: { wash: { ledges: [] }, wavelets: { wake: { pose: { strength: 0.7 } } } },
  }
  const cues = []
  const audio = soundScene(view, p, {
    play: (...args) => cues.push(args), loop() {}, immerse() {}, follow() {},
  }, 7)
  audio.update(0, 12)
  for (const b of birds) riverCall(b, 0.045)
  audio.update(0.08, 12)
  audio.update(0.16, 12)
  riverCall(birds[1], 0.4, 'alarm')
  audio.update(0.8, 12)
  const spatial = cues.filter(c => c[5]?.point)
  assert.deepEqual(spatial.map(c => c[0]), ['kingfisher', 'kiskadee', 'drop3'])
  assert(spatial[0][3] < 0 && spatial[1][3] > 0 && spatial[2][3] < 0)
})
