import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { barriers, bearing, gate, sampleBand, streamPower } from '../src/sound-field.js'
import { soundScene } from '../src/sound-scene.js'
import { creekPath, falls, landing, pool } from '../src/jungle-creek.js'
import { section } from '../src/spring-layout.js'
import { rng } from '../src/coast.js'
import { soundSettings } from '../src/sound.js'
import { banks } from '../src/sound-mixer.js'
import { clips } from '../src/sound-clips.js'
import { entryProfile } from '../src/stone-entry.js'

test('stereo turns with the listener and tall rocks screen just the intervening segment', () => {
  const p = { x: 0, y: 1.6, z: 0, yaw: 0 }
  const wall = (top) => barriers([{ x: 0, z: -2, rx: 1, rz: 0.7, a: 1.2, top, kind: 'rock' }])
  assert.equal(bearing(p, 5, 0, 0).pan, 1)
  assert.equal(bearing(p, 0, -4, 0, wall(2)).block, 1)
  assert.equal(bearing(p, 0, -4, 0, wall(0.4)).block, 0)
  assert.equal(bearing(p, 0, 4, 0, wall(2)).block, 0)
  assert.equal(bearing(p, 0, 0, 0).pan, 0)
  assert.equal(bearing({ ...p, yaw: Math.PI }, 5, 0, 0).pan, -1)
})

test('the static sound index is exactly the full ellipse scan across shoreline and cliff', () => {
  const random = rng(1531)
  const rocks = barriers(Array.from({ length: 420 }, (_,i) => ({
    x: i < 320 ? 380 + 220 * random() : -20 + 40 * random(),
    z: i < 320 ? -120 + 350 * random() : -20 + 40 * random(),
    rx: .46 + 9 * random(), rz: .07 + 5 * random(), a: 6.28 * random(),
    top: .3 + 8 * random(), kind: 'rock',
  })))
  const reference = [...rocks] // ordinary caller, without the prepared index
  for (let i = 0; i < 512; i++) {
    const east = i % 3 === 0 ? 470 : 0
    const p = { x: east + (random()-.5)*50, z: (random()-.5)*50, y: .2+8*random(), yaw: 6.28*random() }
    const x = p.x + (random()-.5)*65, z = p.z + (random()-.5)*65, h = .2+8*random()
    assert.deepEqual(bearing(p,x,z,h,rocks), bearing(p,x,z,h,reference), 'same unrounded attenuation')
  }
})

test('a breaker requires a new rising edge after a quiet interval', () => {
  const fire = gate(0.45, 2)
  assert.equal(fire(1, 0), false)
  assert.equal(fire(0.1, 0.1), false)
  assert.equal(fire(0.6, 0.2), true)
  assert.equal(fire(0.2, 0.3), false)
  assert.equal(fire(0.6, 0.8), false)
  assert.equal(fire(0.05, 2), false)
  assert.equal(fire(0.6, 2.3), true)
  assert.equal(fire(0.7, 6), false)
})

test('advancing waves, wet rock impacts and draining water have separate positions and strengths', () => {
  const band = { cells: Float32Array.of(0, 0, 0, 0, 1, 2, -1, 0) }
  const swash = {
    previousHeight: [0.1, 0.2],
    current: [128, 190, 255, 0, 128, 140, 0, 255],
    data: [0, 220, 0, 0, 0, 160, 0, 0],
    surge: [0, 0.32],
  }
  sampleBand(band, swash)
  assert(band.power > 0.45 && band.attack > 0.068)
  assert.deepEqual([band.waveX, band.hitX, band.wash], [0, 2, 0])
  swash.current = [128, 80, 0, 0, 128, 92, 0, 0]
  sampleBand(band, swash)
  assert(band.wash > 0.2 && band.power === 0 && band.attack === 0)
  swash.previousHeight = [0, -0.2]
  assert.equal(sampleBand(band, swash).wash, 0)
})

test('creek mouth quiets under reversed flow and dry probes go silent', () => {
  const water = { model: { u: [0], v: [-0.32], depth: [0.17] }, shear: [0.05] }
  const point = { i: 0, z: 1 }
  const fresh = streamPower(water, point)
  water.model.v[0] *= -1
  assert(streamPower(water, point) < fresh / 2)
  water.model.depth[0] = 0
  assert.equal(streamPower(water, point), 0)
})

function scene(spring = { index: () => -1 }, birds = [], ledges = []) {
  const cues = [],
    loops = {},
    pans = {},
    under = []
  const p = { x: 0, y: 1.62, z: -5, yaw: 0, effort: 0 }
  const view = {
    camera: { position: p },
    grackle: { birds },
    colliders: [],
    swash: { cells: [], spring, level: () => 0, sample: () => 1 },
    water: { wash: { ledges }, wavelets: { wake: { pose: { strength: 0.7 } } } },
  }
  const bus = {
    play: (...args) => cues.push(args),
    loop: (id, name, level, pan) => {
      loops[id] = level
      pans[id] = pan
    },
    immerse: (on) => under.push(on),
    follow() {},
  }
  return { p, cues, loops, pans, under, audio: soundScene(view, p, bus, 7) }
}

test('the nearby falls leave the lower bend audible and both positions influence the mix', () => {
  const spring = {
    index: (_, z) => z === 8 ? 0 : -1,
    model: { u: [0], v: [-0.55], depth: [0.18] },
    shear: [0.08],
  }
  const { audio, loops, pans, p } = scene(spring)
  Object.assign(p, { x: section(8) + 1, z: 8 })
  audio.update(0, 12)
  assert(loops.stream1 > 0.15 && pans.stream1 < 0)
  Object.assign(p, { x: creekPath[0].x, z: creekPath[0].z })
  audio.update(1, 12)
  const combined = loops.stream1
  const pan = pans.stream1
  spring.model.depth[0] = 0
  audio.update(2, 12)
  assert(loops.stream1 > 0 && loops.stream1 < combined)
  assert(pans.stream1 > pan)
})

test('creek voices follow the short reach and falls without extra loops or spill at sea', () => {
  const { audio, loops, pans, p } = scene()
  audio.update(0, 12)
  const ids = Object.keys(loops)
  assert.equal(ids.length, 14)
  const bend = creekPath.find((b) => b.s >= 3)
  Object.assign(p, { x: bend.x - 1, z: bend.z })
  audio.update(1, 12)
  assert(loops.stream0 > 0.05 && pans.stream0 > 0)
  p.x = bend.x + 1
  audio.update(2, 12)
  assert(loops.stream0 > 0.05 && pans.stream0 < 0)
  Object.assign(p, { x: pool.x, z: pool.z, y: falls.y + 0.2 })
  audio.update(3, 12)
  const distant = loops.stream1
  assert(distant > loops.stream0 && pans.stream1 > 0)
  p.yaw = Math.PI
  audio.update(4, 12)
  assert(pans.stream1 < 0)
  p.x = landing
  p.z = falls.z
  audio.update(5, 12)
  assert(loops.stream1 > distant && Math.abs(pans.stream1) < 0.01)
  Object.assign(p, { x: 0, z: -5 })
  audio.update(6, 12)
  assert.equal(loops.stream0 + loops.stream1, 0)
  assert.deepEqual(Object.keys(loops), ids)
})

test('runoff keeps the same tied source and refreshes it across listener tiles', () => {
  const left = { x: -2, z: -5, y: .2, load: .7, flow: .8 }
  const right = { ...left, x: 2 }
  const far = { ...left, x: 100 }
  const { p, audio, cues } = scene(undefined, [], [left, right, far])
  audio.update(0, 12)
  assert.equal(audio.stats.drips, 1)
  assert(cues.find(c => c[0].startsWith('drop'))[3] < 0)
  p.x = 5
  audio.update(2, 12)
  assert.equal(audio.stats.drips, 2)
  // Preserve the existing world geometry and live load, not a stale
  // copy of the neighboring ledge after crossing into another tile.
  right.load = 0
  audio.update(4, 12)
  assert.equal(audio.stats.drips, 2)
  p.x = 98
  audio.update(6, 12)
  assert.equal(audio.stats.drips, 3)
  assert(cues.at(-1)[3] > 0)
})

test('one wet foot and one two-footed landing have exactly two sound attacks', () => {
  const { audio, cues } = scene()
  audio.footfall(0, -5, 0, 1, 1, 1)
  audio.impact(0, -5, 1, 0.58, { kind: 'foot' })
  audio.footfall(0, -5, 0, -1, 2, 1.36)
  audio.footfall(0, -5, 0, 1, 2, 1.36)
  audio.impact(0, -5, 2, 1.46)
  assert.equal(audio.stats.wet, 2)
  assert.equal(cues.filter((c) => !c[5]?.delay).length, 2)
})

test('stone entry is located at contact and the return jet uses the visible cavity delay', () => {
  const { audio, cues } = scene()
  audio.impact(2, -5, 3.1, 1.23, { kind: 'stone', vx: 2, vy: -4, vz: -1, depth: 0.3 })
  assert.equal(cues[0][0], 'entry')
  assert(cues[0][3] > 0)
  assert.equal(cues[0][5].delay, 2 / 343)
  assert.equal(cues[2][5].delay, 2 / 343 + entryProfile(2, -4, -1, 0.3).delay)
  assert.equal(audio.stats.stones, 1)
})

test('a skim in a thin film has no cavity sound', () => {
  const { audio, cues } = scene()
  audio.impact(2, -5, 3.1, 1.23, { kind: 'stone', vx: 3, vy: -.4, vz: -1, depth: .02 })
  assert.equal(cues[0][0], 'entry')
  assert(!cues.some(c => c[0] === 'drop11'))
})

test('the eye crosses the waterline without chatter and the clock fades the birds', () => {
  const { audio, loops, p, under } = scene()
  audio.update(0, 10)
  assert(loops.birds > 0 && loops.wake > 0)
  for (const [i, y] of [-0.1, 0.01, -0.01, 0.1].entries()) {
    p.y = y
    audio.update(i + 1, 21)
  }
  assert.equal(loops.birds, 0)
  assert.deepEqual(under, [true, false])
})

test('muted volume is retained and blocked storage is harmless', () => {
  const saved = { volume: 32, muted: true }
  assert.deepEqual(soundSettings({ getItem: () => JSON.stringify(saved) }), saved)
  assert.deepEqual(soundSettings({ getItem: () => '{' }), soundSettings())
  assert.deepEqual(
    soundSettings({
      getItem() {
        throw Error('denied')
      },
    }),
    soundSettings(),
  )
})

test('the six mono banks ship locally and each clip lies inside the contacts recording', async () => {
  const credits = await readFile('public/credits.txt', 'utf8')
  assert(credits.includes('opengameart.org/content/water-waves'))
  for (const name of banks) {
    const ogg = await readFile('public/assets/cove-' + name + '.ogg')
    assert.equal(ogg.toString('ascii', 0, 4), 'OggS')
    const header = ogg.indexOf('vorbis')
    assert.equal(ogg[header + 10], 1)
    assert.equal(ogg.readUInt32LE(header + 11), 24000)
    if (name === 'contacts') {
      const frames = Number(ogg.readBigUInt64LE(ogg.lastIndexOf('OggS') + 6))
      let end = 0
      for (const [at, length] of Object.values(clips)) {
        assert(at >= end && at + length <= frames)
        end = at + length
      }
    }
  }
})

test('a nearby call is panned at its origin once and an old call is silent on resume', () => {
  const source = { x: -2, y: 0.3, z: -6 }
  const b = { position: source, voice: { at: 0.08, kind: 'contact', pitch: 0.97, source } }
  const { audio, cues } = scene(undefined, [b])
  for (const t of [0, 0.08, 0.16, 0.25]) audio.update(t, 9)
  const notes = cues.filter(([kind]) => kind === 'contact')
  assert.equal(notes.length, 1)
  const [, gain, pitch, pan, , options] = notes[0]
  assert(gain > 0 && pitch === 0.97 && pan < 0 && options.point === source)
  b.voice = { ...b.voice, kind: 'alarm', at: 1 }
  audio.update(3, 9)
  assert(!cues.some(([kind]) => kind === 'alarm'))
})

test('the jet quiets at low flow and returns after the shower without moving the source', () => {
  const { audio, loops, pans, p } = scene()
  Object.assign(p, { x: landing, z: falls.z, y: falls.y + .2 })
  audio.update(8.2, 12)
  const full = loops.stream1, pan = pans.stream1
  audio.update(150, 12)
  assert(loops.stream1 > 0 && loops.stream1 < .5 * full)
  assert.equal(pans.stream1, pan)
  audio.update(345, 12)
  assert.equal(loops.stream1, full)
})

test('rain grows in stereo, yields to immersion and releases both voices after the shower', () => {
  const { audio, loops, pans, p } = scene()
  audio.update(275, 12)
  const fine = loops.rainLeft
  assert(fine > 0 && pans.rainLeft < 0 && pans.rainRight > 0)
  audio.update(300, 12)
  assert(loops.rainLeft > fine * 4)
  assert.equal(loops.rainRight, loops.rainLeft)
  p.y = -.1
  audio.update(301, 12)
  assert.equal(loops.rainLeft + loops.rainRight, 0)
  p.y = 1.62
  audio.update(302, 12)
  assert(loops.rainRight > 0)
  audio.update(340, 12)
  assert.equal(loops.rainLeft + loops.rainRight, 0)
})
