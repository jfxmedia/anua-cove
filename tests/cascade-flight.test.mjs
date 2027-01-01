import assert from 'node:assert/strict'
import test from 'node:test'
import { rate } from '../src/cascade.js'
import { cascadeFlight } from '../src/cascade-flight.js'
import { sampleCascade, showDrop } from '../src/cascade-packet.js'
import { cascadeSheet } from '../src/cascade-sheet.js'
import { cascadeSkin } from '../src/cascade-skin.js'
import { falls } from '../src/jungle-creek.js'

const tick = 60
const packet = (side, age, x = 14.45) => ({
  x, y: 1.44, z: falls.z + side, vx: -.12, vy: -.75 - 9.81 * age, vz: 0,
  airborne: age, born: 30, stage: 0, volume: .000012, rough: .29, froth: .25,
})
function flow(points, samples = []) {
  const channels = points.map(p => ({ points: [p] }))
  return { tick, samples, film: { channels }, obstacles: [], events: [], crowns: [] }
}

// Count connected regions using actual shared indices, excluding the inlet.
function topology(skin, state, spray = true) {
  skin.update(tick / rate, state, spray)
  const { index, drawRange, attributes: { position, path } } = skin.geometry
  const parent = new Map()
  function root(i) {
    while (parent.has(i) && parent.get(i) !== i) i = parent.get(i)
    return i
  }
  let beads = 0, welds = 0, width = 0
  for (let j = 0; j < drawRange.count; j += 3) {
    const ids = [index.getX(j), index.getX(j + 1), index.getX(j + 2)]
    if (path.getY(ids[0]) === 4) { beads++; continue }
    if (ids.every(i => path.getY(i) >= 0)) continue
    if (ids.some(i => path.getY(i) >= 0)) welds++
    const a = root(ids[0])
    for (const i of ids) {
      parent.set(root(i), a)
      width = Math.max(width, Math.abs(position.getZ(i) - falls.z))
    }
  }
  return { regions: new Set([...parent.keys()].map(root)).size, beads, welds, width }
}

test('a deflected curtain covers both shoulders of its narrow tip without masking dry corners', () => {
  const chart = cascadeSheet()
  // Align a vertical jet with a cell centre and bend its footprint left
  // and right. Three rows from the centre only a short chord remains.
  const ds = .029, dz = falls.width / 50
  const x = 14.4, z = falls.z + dz / 2
  const y = falls.y + falls.drop + (falls.x - x) - 62.5 * ds
  for (const side of [-1, 1]) {
    const sample = [x, y, z, 0, -3, 1.5 * side, 0, 0, 0, .4, 0, .013, 0]
    chart.reconstruct(1, flow([], sample))
    for (const end of [-1, 1]) {
      const h = y - end * 3 * ds, step = end * side * dz
      for (const k of [2, 3, 4]) assert(chart.exposure(x, h, z + k * step) < .01)
      for (const k of [-1, 6]) assert(chart.exposure(x, h, z + k * step) > .99)
    }
  }
})

test('detached drops keep their volume as they accelerate', () => {
  const skin = cascadeSkin(), state = flow([])
  const { drawRange, index, attributes: { path, position } } = skin.geometry
  const drop = { x: 13, y: 1.3, z: falls.z, t: .95, vx: 0, vz: 0, r: .003, remaining: .2 }
  while (!showDrop(drop.t, drop.r)) drop.r += .00001
  state.events.push(drop)
  for (const speed of [1, 4, 9]) {
    drop.vy = -speed
    skin.update(1, state, true)
    let length = 0, radius = 0
    const center = drop.y + .05 * (drop.vy - 4.905 * .05)
    for (let j = 0; j < drawRange.count; j++) {
      const id = index.getX(j)
      if (path.getY(id) !== 4) continue
      length = Math.max(length, Math.abs(position.getY(id) - center))
      radius = Math.max(radius, Math.abs(position.getX(id) - drop.x))
    }
    assert(length > radius && length < 2 * radius)
    assert(Math.abs(radius * radius * length / (2.46 * drop.r) ** 3 - 1) < .001)
  }
})

test('runoff keeps the same ballistic neck and bead pose across the next tick', () => {
  const flight = cascadeFlight(), dt = 1 / rate
  for (const age of [.012, .18]) {
    const p = packet(0, age)
    while (!showDrop(p.born / rate, p.volume)) p.born++
    const state = flow([p]), skin = cascadeSkin()
    const t = (tick + 1) / rate
    function sample(lag) {
      let result
      function read(a) {
        result = [a.x, a.y, a.z, a.vy, a.speed, a.radius, a.reach]
      }
      flight(state, lag, read, read)
      assert(result)
      return result
    }
    const projected = sample(dt)
    skin.update(t, state, true)
    const { attributes, index, drawRange } = skin.geometry
    const end = Math.max(...index.array.subarray(0, drawRange.count)) + 1
    assert(end > 0)
    const pose = () => ['position', 'surfaceAxis'].map(k => attributes[k].array.slice(0, end * 3))
    const before = pose()
    state.tick++
    p.x += p.vx * dt
    p.y += dt * (p.vy - .5 * 9.81 * dt)
    p.vy -= 9.81 * dt
    p.airborne += dt
    assert.deepEqual(projected, sample(0))
    skin.update(t, state, true)
    assert.deepEqual(pose(), before)
  }
})

test('consecutive runoff feeds a round jet beyond the local neck diameter only on the same arc', () => {
  const skin = cascadeSkin(), state = flow([]), dt = 1 / rate
  const young = packet(0, .35)
  const old = { ...young, x: young.x + young.vx * dt, y: young.y + dt * (young.vy - 4.905 * dt),
    vy: young.vy - 9.81 * dt, born: young.born - 1, airborne: young.airborne + dt }
  function connected(change) {
    state.film.channels = [{ points: [{ ...old, ...change }, young] }]
    skin.update((tick + .4) / rate, state, false)
    const { drawRange, index, attributes: { path } } = skin.geometry
    for (let j = 0; j < drawRange.count; j++)
      if (path.getY(index.getX(j)) === 1.5) return true
    return false
  }
  assert(connected())
  assert(!connected({ born: old.born - 1 }))
  assert(!connected({ stage: 1 }))
  assert(!connected({ vz: 1.5 }))
  assert(connected())
})

test('one free sheet draws across channels, narrows in flight and separates at an opening', () => {
  const skin = cascadeSkin()
  const near = topology(skin, flow([-.022, .022].map(z => packet(z, .018))))
  assert.equal(near.regions, 1)
  assert.equal(near.beads, 0)
  const later = topology(skin, flow([-.022, .022].map(z => packet(z, .19))))
  assert(later.regions > 0 && later.width < near.width)
  const split = topology(skin, flow([-.061, -.045, .045, .061].map(z => packet(z, .19))))
  assert.equal(split.regions, 2)
  assert.equal(split.beads, 0)
})

test('a neck loses support progressively before shedding a separate drop', () => {
  const flight = cascadeFlight()
  const a = packet(0, .18)
  while (!showDrop(a.born / rate, a.volume)) a.born++
  const skin = cascadeSkin()
  function sample(gap) {
    let mass = 0, shed = 0
    flight(flow([a, packet(gap, .18)]), 0, (p, age, load, rough, volume) => { mass += volume },
      (p, fraction) => { shed += fraction })
    return { mass, shed }
  }
  const close = sample(.012), far = sample(.12)
  assert.equal(close.mass, 2 * a.volume)
  assert.equal(close.shed, 0)
  assert.equal(far.mass, 0)
  assert.equal(far.shed, 2)
  let neck = false, prior = close
  for (let mm = 13; mm <= 72; mm++) {
    const state = sample(mm / 1000)
    assert(state.mass <= prior.mass && state.shed >= prior.shed)
    if (state.mass > 0 && state.shed > 0) neck = true
    prior = state
  }
  assert(neck, 'the thinning neck and growing bead coexist before separation')
  const loose = topology(skin, flow([a]))
  assert(loose.beads && !loose.regions)
  assert.equal(topology(skin, flow([a]), false).beads, 0)
})

test('contact shares vertices with the curtain while a recessed fall leaves a gap', () => {
  const skin = cascadeSkin()
  const samples = []
  for (let j = -3; j <= 3; j++) {
    samples.push(14.45, 1.44 + j * .025, falls.z, .12, -1.5, 0, 0, .5, .3, .7, .3, .00013, .1)
  }
  const run = x => topology(skin, flow([.063, .079, .095].map(z => packet(z, .022, x)), samples))
  const wet = run(14.45), behind = run(14.63)
  assert(wet.welds > 0)
  assert(behind.regions > 0 && !behind.welds)
  assert.deepEqual(run(14.45), wet, 'no history dependence after moving apart and returning')
})

test('a thinning curtain margin transfers its share to one stable drop without a volume jump', () => {
  const live = { ...packet(0, .18), age: 0, run: false }
  const parcel = { live, radius: .015, load: .18, volume: .00003, rough: .35, end: 1 }
  const state = { tick, row: i => i === tick ? [parcel] : [] }
  let last = 0, partial = 0
  for (let j = 0; j <= 100; j++) {
    live.progress = j / 100
    let drop = 0, sheet = 0
    sampleCascade(tick / rate, state, (p, age, load, rough, volume) => { sheet += volume },
      (p, start, radius, fraction) => {
        assert.equal(start, tick / rate)
        assert.equal(radius, parcel.radius)
        drop += fraction
      })
    assert(Math.abs(sheet / parcel.volume + drop - 1) < 1e-12)
    assert(drop >= last)
    if (drop && sheet) partial++
    last = drop
  }
  assert(partial > 2 && last === 1)
})
