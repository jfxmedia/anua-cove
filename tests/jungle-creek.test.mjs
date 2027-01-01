import test from 'node:test'
import assert from 'node:assert/strict'
import { creekAt, creekPath, discharge, falls, pool, landing, fallsView, plungeCut, sprayBedCeiling } from '../src/jungle-creek.js'
import { blocks } from '../src/falls-rock.js'
import { creekWater, creekRows, creekTop } from '../src/creek-water.js'
import { entryProfile } from '../src/entry-flow.js'
import { land } from '../src/coast.js'
import { Walker } from '../src/physics.js'
import { freshPoolImpact, seaAxes, waterTile } from '../src/water.js'

function setup() {
  const image = { width: 516, height: creekRows, data: new Uint8Array(516 * creekRows * 4) }
  const updateRects = new Map()
  const field = creekWater({ image, userData: { updateRects } })
  return { field, image, updateRects }
}

test('the spray shortcut always bounds the surveyed creek bed, never a cliff or bank', () => {
  assert.ok(sprayBedCeiling(landing, falls.z) < falls.y)
  assert.equal(sprayBedCeiling(falls.x - .12, falls.z), Infinity)
  assert.equal(sprayBedCeiling(falls.x, falls.z), Infinity)
  assert.equal(sprayBedCeiling(pool.x, pool.z + pool.rz + .4), Infinity)
  for (let j = 0; j <= 120; j++) for (let i = 0; i <= 150; i++) {
    const x = 4 + i * .085, z = 14 + j * .1
    const bound = sprayBedCeiling(x, z)
    if (bound === Infinity) continue
    assert.ok(land(x, z) <= bound, `exposed gravel at ${x}, ${z}`)
  }
})

test('a fresh ring lands at the same crossing on a sloping pool, not at the end of the frame', () => {
  const d = { x: pool.x, y: falls.y, z: pool.z, vx: 1.7, vy: .92, vz: .6 }
  const level = (x, z) => falls.y + .023 * (x - pool.x) + .035 * (z - pool.z)
  const time = 2 * (d.vy - .023 * d.vx - .035 * d.vz) / 9.81
  const x = d.x + time * d.vx, z = d.z + time * d.vz
  const obstacles = [], reads = []
  const creek = { inPool: () => true, cascade: { obstacles },
    level(a, b) { reads.push([a, b]); return level(a, b) } }
  const swash = { creek, rocks: { at: () => null } }
  function step(age, previous) {
    reads.length = 0
    const a = d.x + age * d.vx, b = d.z + age * d.vz
    return freshPoolImpact(swash, { ...d, lastAge: previous }, age, a,
      d.y + age * (d.vy - 4.905 * age), b, d.vy - 9.81 * age, level(a, b))
  }
  for (const dt of [1 / 60, 1 / 30, 1 / 15, 11 / 60]) {
    const hit = step(time + .6 * dt, time - .4 * dt)
    assert.ok(Math.hypot(hit.x - x, hit.z - z) < 1e-9)
    assert.equal(reads.length, 2, 'an already known endpoint needs no new sample')
  }
  assert.equal(step(time + .02, time + .01), undefined, 'no correction through an already submerged segment')
  assert.equal(step(time - .02, 0), undefined)
  obstacles.push({ x, y: level(x, z), z, rx: .05, ry: .05, rz: .05 })
  assert.equal(step(time + .03, time - .01), undefined)
  obstacles.length = 0
  swash.rocks.at = () => [.2, .65]
  assert.equal(step(time + .03, time - .01), undefined)
  swash.rocks.at = () => null
  creek.inPool = a => a !== x && Math.abs(a - x) > .001
  assert.equal(step(time + .03, time - .01), undefined)
})

test('a continuously wet, winding creek reaches a shallow jungle pool on both meshes', () => {
  const { field } = setup()
  const end = creekPath.at(-1)
  // Measure to the spring beneath the slab, including the crossing of
  // the pool. The old highland sites should be dry forest again.
  const length = end.s + Math.hypot(falls.x - end.x, falls.z - end.z) + 1.6
  assert.ok(Math.abs(length - 50 * .3048) < .03)
  assert.ok(end.x > creekPath[0].x && end.s > Math.hypot(end.x - creekPath[0].x, end.z - creekPath[0].z))
  for (const [x, z] of [[17.9, 39], [38.4, 60], [44, 60]]) {
    assert.equal(creekAt(x, z), null)
    assert.equal(field.level(x, z, 0), 0)
    assert.ok(land(x, z) > 0)
  }
  const grids = [seaAxes(false), seaAxes(true)]
  let last = 0, bed
  for (const { x, z, level } of creekPath) {
    assert.ok(level >= last)
    last = level
    for (const { xs, zs } of grids)
      assert.ok(waterTile(xs.find(u => u >= x), zs.find(v => v >= z)))
    if (z < 17.5) continue
    const surface = field.level(x, z, 0)
    assert.ok(Math.abs(surface - level) < .012)
    const y = land(x, z)
    assert.ok(surface - y > .18 && surface - y <= .3048 + plungeCut(x, z))
    if (bed !== undefined) assert.ok(Math.abs(y - bed) < .05)
    bed = y
  }
  const { x, z } = falls
  assert.equal(falls.width, .82)
  assert.equal(discharge, .12)
  // Integrated depth times normal speed at the brink and at the outlet.
  let crest = 0, outlet = 0
  for (let i = -150; i <= 150; i++) {
    const u = i * .01
    const a = creekAt(x, z + u), b = creekAt(7 + u, 17.5)
    crest -= .01 * a.vx * Math.max(0, a.level - land(x, z + u))
    outlet -= .01 * b.vz * Math.max(0, b.level - land(7 + u, 17.5))
  }
  assert.ok(Math.abs(crest - discharge) < .01 && Math.abs(outlet - discharge) < .01)
  assert.ok(Math.abs(field.level(x, z, 0) - field.level(x - .03, z, 0) - 1.83) < .001)
  for (let i = 0; i <= 30; i++) {
    const upstream = x + .05 * i
    assert.ok(land(upstream, z) < field.level(upstream, z, 0))
  }
  assert.ok(land(x + 1.75, z) > field.level(x + 1.75, z, 0))
  assert.ok(creekAt(x + .2, z).vx < -1)
  assert.equal(field.level(-4, 3, .23), .23)
})

test('jets share a scoured hollow, leaving the approach shallow and rock foundations buried', () => {
  const { field } = setup()
  let deepest = 0
  for (let i = -45; i <= 40; i++) {
    for (let j = -36; j <= 36; j++) {
      const x = pool.x + i * .1, z = pool.z + j * .1
      const depth = field.level(x, z, 0) - land(x, z)
      deepest = Math.max(deepest, depth)
      assert.ok(depth <= .58)
      if (x < landing - 3.12 || Math.abs(z - falls.z) > 1.88) assert.ok(depth <= .3048)
      if (plungeCut(x, z) > 0) {
        assert.ok(Math.abs(depth - creekAt(x, z).depth) < .023)
        assert.ok(Math.abs(depth - (falls.y - field.poolBed(x, z))) < .07)
      }
    }
  }
  assert.ok(deepest > .535)
  let previous = plungeCut(landing - .55, pool.z)
  for (let step = 6; step <= 31; step++) {
    const cut = plungeCut(landing - step * .1, pool.z)
    assert.ok(cut <= previous && previous - cut < .019)
    previous = cut
  }
  assert.ok(previous < .0001)
  assert.ok(falls.y - land(landing, pool.z) > .44)
  assert.ok(falls.y - land(landing - .4, pool.z) > .53)
  assert.ok(falls.y - land(landing + .19, pool.z + .22) > .37)
  for (const b of blocks.filter(b => b.stage === 1)) {
    for (const [j, s] of b.sections.entries()) {
      const z = b.center + b.width * (2 * j / b.count - 1)
      assert.ok(land(s.wall[0].x, z) > b.base)
    }
  }
})

test('pool disturbances propagate out from the jets, independent of display rate', () => {
  const a = setup(), b = setup()
  let peak = 0, remote = 0
  for (let i = 0; i <= 360; i++) {
    a.field.advance(i / 60, pool)
    if (i % 2) continue
    b.field.advance(i / 60, pool)
    peak = Math.max(peak, Math.abs(a.field.level(landing, pool.z, 0) - falls.y))
    remote = Math.max(remote, Math.abs(a.field.level(pool.x, pool.z, 0) - falls.y))
  }
  assert.ok(peak > .01 && peak < .15)
  assert.ok(remote > .0002 && remote < peak / 2)
  assert.deepEqual(a.image.data, b.image.data)
  const [patch, plume] = a.updateRects.values()
  assert.equal(a.updateRects.size, 2)
  assert.ok(patch.y >= creekTop && patch.width * patch.height < 7200)
  assert.ok(plume.x >= patch.x + patch.width && plume.width * plume.height < 1800)
  a.field.splash(pool.x, pool.z, .9)
  for (const { field } of [a, b]) field.advance(6.025, pool)
  assert.ok(a.field.level(pool.x, pool.z, 0) < b.field.level(pool.x, pool.z, 0) - .002)
  a.field.reset()
  assert.equal(a.field.level(pool.x, pool.z, 0), falls.y)
})

test('the packed plume vents before the film and preserves the surveyed current through reset', () => {
  const { field, updateRects, image } = setup()
  const dry = image.data.slice()
  field.cascade.advance = (tick, level, strike) => {
    if (tick === 0) strike(landing, pool.z, .002, .55, .55, 0, 0)
  }
  field.advance(0, pool)
  const [film, plume] = updateRects.values()
  function total({ source }, channel) {
    let value = 0
    for (let j = channel; j < source.length; j += 4) value += source[j]
    return value
  }
  const gas = total(plume, 2), lift = total(plume, 3), white = total(film, 3)
  assert.ok(gas > lift && lift > 0 && white > 0)
  for (let j = 0; j < plume.height; j++) {
    const start = 4 * ((j + plume.y) * image.width + plume.x)
    for (let i = 0; i < 4 * plume.width; i++) {
      assert.equal(plume.source[4 * j * plume.width + i], image.data[start + i])
      if (i % 4 < 2) assert.equal(image.data[start + i], dry[start + i])
    }
  }
  // As the downward pressure lets go the surface rises even though
  // the cloud below it is already losing air.
  field.advance(1 / 60, pool)
  assert.ok(total(plume, 2) < gas && total(plume, 3) > lift)
  for (let i = 2; i <= 30; i++) field.advance(i / 60, pool)
  assert.ok(total(plume, 2) < .04 * gas && total(film, 3) > .4 * white)
  field.reset()
  assert.deepEqual(image.data, dry)
})

test('a jet crosses a texel edge continuously and redirects both air and pressure', () => {
  // A surveyed column centre in X and an exact cell boundary in Z.
  const dx = 1 / 11.25, x = 3 + 120.5 * dx, z = 16 + 67 * dx
  function pulse(offset, mz) {
    const { field } = setup()
    field.cascade.advance = (tick, level, strike) => {
      if (tick === 0) strike(x, z + offset, .0018, .6, .6, 0, mz)
    }
    field.advance(0, pool)
    field.advance(4 / 60, pool)
    let sum = 0, moment = 0
    for (let i = -6; i <= 6; i++) for (let j = -6.5; j <= 6.5; j++) {
      const air = field.boil(x + i * dx, z + j * dx)
      sum += air
      moment += air * j * dx
    }
    return { center: moment / sum, tilt: field.level(x, z + .1, 0) - field.level(x, z - .1, 0) }
  }
  const a = pulse(-.005, 0), b = pulse(.005, 0)
  assert.ok(Math.abs(b.center - a.center - .01) < .001)
  const left = pulse(0, -.0007), right = pulse(0, .0007)
  assert.ok(left.center < 0 && right.center > 0)
  assert.ok(left.tilt < -.002 && right.tilt > .002)
})

test('a stone entering the pool directly sends a single directional pulse, then vents', () => {
  const { field } = setup()
  field.cascade.advance = () => {}
  const { x, z } = pool
  function throwAcross(vz) {
    field.reset()
    field.advance(0, pool)
    const entry = entryProfile(0, -4, vz, .28, { radius: .06 })
    field.splash(x, z, entry.power, entry)
    field.advance(4 / 60, pool)
    const tilt = field.level(x, z + .1, 0) - field.level(x, z - .1, 0)
    assert.ok(field.boil(x, z) > .1)
    for (let i = 5; i <= 45; i++) field.advance(i / 60, pool)
    assert.ok(field.boil(x, z) < .005)
    return tilt
  }
  assert.ok(throwAcross(3) > throwAcross(-3) + .005)
})

test('a dense patch of air drifts downstream and drains when the impacts stop', () => {
  const { field, updateRects } = setup()
  for (let i = 0; i <= 120; i++) field.advance(i / 60, pool)
  // Inspect the actual alpha channel supplied to the water material.
  const [{ source, width }] = updateRects.values()
  function footprint() {
    let dense = 0, fringe = 0, sum = 0, moment = 0
    for (let j = 0; j < source.length / 4; j++) {
      const air = source[4 * j + 3] / 255
      if (air > .5) dense++
      if (air > .2) fringe++
      sum += air
      moment += air * (j % width)
    }
    return { dense, fringe, sum, x: moment / sum }
  }
  const live = footprint()
  const boil = field.boil(landing, pool.z)
  assert.ok(boil > .1)
  // At 11.25 samples per metre, keep a compact turbulent core and
  // a wider fringe. Most of the gravel shelf must stay clear.
  assert.ok(live.dense > 40 && live.dense < 100)
  assert.ok(live.fringe > live.dense * 1.5 && live.fringe < 200)
  field.cascade.advance = () => {}
  for (let i = 121; i <= 150; i++) field.advance(i / 60, pool)
  assert.ok(field.boil(landing, pool.z) < .08 * boil)
  assert.ok(footprint().sum > .4 * live.sum)
  for (let i = 151; i <= 180; i++) field.advance(i / 60, pool)
  const drifting = footprint()
  assert.ok(drifting.x < live.x - 1)
  assert.ok(drifting.sum > .2 * live.sum && drifting.sum < .5 * live.sum)
  for (let i = 181; i <= 240; i++) field.advance(i / 60, pool)
  assert.equal(footprint().fringe, 0)
  field.reset()
  assert.equal(field.boil(landing, pool.z), 0)
})

test('splash fans eject groups of diverging beads and only violent strikes atomize', () => {
  const { field } = setup()
  let fans = 0, mist = 0, elevated = 0
  for (let i = 0; i < 120; i++) {
    field.advance(i / 60, pool)
    const jets = new Map()
    for (const e of field.cascade.events) {
      if (e.i !== i || e.vy <= 0) continue
      if (e.mist) {
        assert.ok(e.vy > 1.95 && (!e.plume || e.stage === 2))
        mist++
      }
      if (e.vy ** 2 / (2 * 9.81) > .25) elevated++
      const key = [e.x, e.y, e.z, e.t].join()
      if (!jets.has(key)) jets.set(key, [])
      jets.get(key).push(e)
    }
    for (const group of jets.values()) {
      if (group.length < 3) continue
      const [lead, ...beads] = group
      const cross = beads.map(b => lead.vx * b.vz - lead.vz * b.vx)
      assert.ok(Math.min(...cross) < 0 && Math.max(...cross) > 0)
      assert.ok(beads.every(b => !b.mist && !b.plume))
      fans++
    }
  }
  assert.ok(fans > 30 && elevated > 100)
  assert.ok(mist > 0 && mist < fans)
})

test('walk into the pool, wade to the falls and walk out without swimming', () => {
  const { field } = setup()
  const p = new Walker([], () => {}, () => {}, (x, z) => field.level(x, z, 0))
  const [x, viewZ] = fallsView
  const depth = field.level(x, viewZ, 0) - land(x, viewZ)
  assert.ok(depth > .1 && depth < .3048)
  const start = pool.x - pool.rx - .65, z = pool.z, yaw = -Math.PI / 2
  Object.assign(p, { x: start, z, y: land(start, z) + 1.62, yaw })
  assert.ok(land(start, z) > field.level(start, z, 0))
  let frame = 0
  let deepest = 0
  function walk(n) {
    for (let i = 0; i < n; i++) {
      p.move({ forward: 1, side: 0 }, 1 / 60, ++frame / 60)
      assert.ok(!p.swimming && !p.airborne && p.depth <= .58)
      deepest = Math.max(deepest, p.depth)
    }
  }
  walk(260)
  assert.ok(deepest > .50)
  assert.ok(p.x > landing - .6 && p.depth > .24 && p.currentX < 0)
  p.yaw = Math.PI / 2
  walk(280)
  assert.ok(p.depth === 0 && p.x < start + .25)
})
