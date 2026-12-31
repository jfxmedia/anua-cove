import test from 'node:test'
import assert from 'node:assert/strict'
import { BoxGeometry } from 'three'
import { land } from '../src/coast.js'
import { indexRunup, holdRunup, maxRimWidth, rimWidth } from '../src/runup-edge.js'
import { Swash } from '../src/swash.js'
import { FoamTrails } from '../src/foam-trails.js'
import { tide } from '../src/surf.js'
import { Walker } from '../src/physics.js'
import { SurfaceMemory } from '../src/impressions.js'
import { rockSpray } from '../src/spray.js'

test('a breaker wets sand and rock, sheen drains first and midday dries sooner', () => {
  const s = new Swash()
  const cell = s.cells.find((m) => Math.abs(m.x) < 0.12 && m.y > 0.125 && m.y < 0.15)
  const { x, y, z, i } = cell
  s.cells = [cell]
  const sample = (hour) => {
    s.reset()
    s.update(0, hour)
    assert(tide(x, z, 0) > y)
    assert.equal(s.film[i], 1)
    for (let j = 1; j <= 20; j++) s.update(j / 10, hour)
    assert(tide(x, z, 2) < 0)
    assert(s.wet[i] > 0.8 && s.film[i] < 0.2)
    assert(s.runup[i] > 0.13 && s.drain[i] < 0)
    assert(Math.abs(s.front[4 * i + 1] / 255 - 0.34 - s.runup[i]) < 0.002)
    return s.wet[i]
  }
  const dawn = sample(6.6),
    midday = sample(12)
  assert(dawn > midday + 0.04)
  for (let j = 21; j <= 30; j++) s.update(j / 10, 12)
  assert.equal(s.wet[i], 1)
  assert.equal(s.film[i], 1)
})
test('the foam footprint fits the water column on both shoreline grids', () => {
  // A 20% depth gradient supports a 1 cm fringe for 2 mm of water.
  // Once the lip fills, extra water behind it cannot widen the fringe.
  for (const step of [48 / 512, 136 / 512]) {
    const width = (depth) => rimWidth(depth, step * 0.2 - depth, step)
    assert.equal(width(0), 0)
    assert(Math.abs(width(0.002) - 0.01) < 1e-6)
    assert(Math.abs(width(0.006) - 0.03) < 1e-6)
    assert(width(0.012) > width(0.006))
    assert(width(0.012) < 0.012 / 0.2)
    assert.equal(width(0.016), width(0.012))
  }
  assert.equal(rimWidth(0.01, 0.001, 0.26), maxRimWidth)
})

test('only the furthest foamy lip holds while the sheet drains down the beach', () => {
  const s = {
    w: 8,
    spring: {},
    cells: [0, 1, 2, 3].map((i) => ({ i, x: 0.1 * i, y: 0.05 + 0.01 * i })),
    sectors: { ranges: [{ start: 0, count: 4 }] },
    flow: {},
    data: new Uint8Array(16),
    front: new Uint8Array(16),
    previousHeight: new Float64Array(4),
    foam: new Float32Array(4),
  }
  indexRunup(s)
  let time = 0
  const step = (height, air = 0.2) => {
    s.front.fill(0)
    s.previousHeight.fill(height)
    s.foam.fill(air)
    holdRunup(s, time + 0.1, time)
    time += 0.1
    return [3, 7, 11, 15].map((i) => s.front[i])
  }
  step(0.04)
  const clear = [0, 0, 0, 0]
  assert.deepEqual(step(0.052), clear)
  assert.deepEqual(step(0.065), clear)
  assert.deepEqual(step(0.074), clear)
  step(0.074)
  const peak = step(0.074)
  // Decode the two samples like the ground shader. The edge reached
  // 4 cm beyond the last wet point. No foam can extend past that line.
  const total = peak[2] + peak[3]
  const reach = (0.1 * peak[3]) / total
  const width = (maxRimWidth * total) / 255
  assert(Math.abs(reach - 0.04) < 0.0005)
  assert(Math.abs(width - 0.04) < 0.0005)
  assert(peak[2] > peak[3] && peak[3] > 0)
  assert.deepEqual(peak.slice(0, 2), [0, 0])
  // Even aerated backwash cannot draw another line on the two lower rows.
  for (const h of [0.071, 0.065, 0.055, 0.04]) assert.deepEqual(step(h), peak)
  for (let j = 0; j < 5; j++) assert.deepEqual(step(0.04, 0), peak)
  // A dense patch still has air at one second. Each survivor can
  // disappear only once, even when foam flows past it on the return.
  for (let j = 0; j < 2; j++) step(0.04, 0)
  const dense = step(0.04, 0)[2]
  assert(dense > 0 && dense < peak[2])
  let remaining = dense
  for (let j = 0; j < 7; j++) {
    const amount = step(0.04)[2]
    assert(amount <= remaining)
    remaining = amount
  }
  assert.equal(remaining, 0)
  // Hit the same mark with less air. Later backwash cannot refill it.
  step(0.074, 0.02)
  step(0.074, 0.02)
  assert.deepEqual(step(0.074, 0.02), peak)
  for (let j = 0; j < 9; j++) step(0.04)
  const sparse = step(0.04)[2]
  assert(sparse > 0 && sparse < dense)
  for (let j = 0; j < 3; j++) step(0.04)
  assert.deepEqual(step(0.04), clear)
  assert.deepEqual(step(0.064, 0), clear)
  step(0.04)
  step(0.064)
  assert(step(0.064)[1] > 0)
  assert.deepEqual(step(0.09), clear)
})
function strandedLip() {
  const s = {
    w: 8,
    spring: {},
    cells: [0, 1].map((i) => ({ i, x: i * 0.25, y: 0.05 + i * 0.05 })),
    sectors: { ranges: [{ start: 0, count: 2 }] },
    flow: {},
    data: new Uint8Array(8),
    front: new Uint8Array(8),
    previousHeight: new Float64Array(2),
    foam: new Float32Array(2),
  }
  indexRunup(s)
  return (tick, height, air) => {
    s.front.fill(0)
    s.previousHeight.fill(height)
    s.foam.fill(air)
    holdRunup(s, tick / 10, (tick - 1) / 10)
    return s.front[3] + s.front[7]
  }
}

test('stranded foam drains after separation even when a lower sample stays underwater', () => {
  const step = strandedLip()
  step(0, 0.04, 0)
  step(1, 0.055, 0.25)
  step(2, 0.09, 0.02)
  step(3, 0.09, 0.02)
  const peak = step(4, 0.09, 0.02)
  assert(peak > 0)
  // A 10 cm retreat separates the lip from the sheet. Even a partial
  // return cannot refresh an older patch short of its high mark.
  let previous = peak
  for (let j = 5; j <= 19; j++) {
    const amount = step(j, j === 14 ? 0.086 : 0.07, 0.7)
    if (j === 12) assert(amount > 0 && amount < peak)
    assert(amount <= previous)
    previous = amount
  }
  assert.equal(previous, 0)
})

test('clear water touching a stranded lip cannot keep it alive or repaint its bubbles', () => {
  for (const ripple of [false, true]) {
    const step = strandedLip()
    step(0, 0.04, 0)
    step(1, 0.055, 0.25)
    // The foamy arrival is already clear by the high mark.
    step(2, 0.09, 0)
    step(3, 0.09, 0)
    const peak = step(4, 0.09, 0)
    assert(peak > 0)
    let last = peak, fading = false
    for (let j = 0; j < 30; j++) {
      // Only a centimetre of horizontal retreat, inside the strip.
      // Little rises can even nudge the high mark forward.
      const height = ripple && j % 2 ? 0.09 + j * 0.00001 : 0.088
      const amount = step(j + 5, height, 0)
      assert(amount <= last)
      if (amount > 0 && amount < peak) fading = true
      last = amount
    }
    assert.equal(last, 0)
    assert(fading)
  }
})

test('a detached mark rinses only when clear water actually reaches it', () => {
  const step = strandedLip()
  step(0, 0.04, 0)
  step(1, 0.09, 0.25)
  step(2, 0.09, 0.25)
  const peak = step(3, 0.09, 0.25)
  assert(peak > 0)
  // The lower sample stays wet through separation and re-overtaking.
  assert.equal(step(4, 0.07, 0), peak)
  assert.equal(step(5, 0.087, 0), peak)
  assert.equal(step(6, 0.091, 0), 0)
})

test('a receding foamy crossing splits once between the sand and the moving water', () => {
  function reverse(mode) {
    const field = (value) => new Float32Array(121).fill(value)
    const model = { n: 121, depth: field(0.01), u: field(0), v: field(0), c: field(0.1) }
    const trails = new FoamTrails(11, 11, 0.1, false)
    const basin = {
      model, trails, porous: true, weight: field(1), solid: field(0), permeability: field(0.2),
      bounds: { left: -0.55, south: -0.55 },
      shear: field(0),
    }
    const s = {
      w: 8,
      spring: {},
      cells: [0, 1].map((i) => ({ i, x: i * 0.1, z: 0, y: 0.05 + 0.01 * i, basin, poolIndex: 60 + i })),
      sectors: { ranges: [{ start: 0, count: 2 }] },
      flow: {}, data: new Uint8Array(8), front: new Uint8Array(8),
      previousHeight: new Float64Array(2), foam: new Float32Array(2).fill(0.1),
    }
    indexRunup(s)
    function tick(k, h) {
      s.front.fill(0)
      s.previousHeight.fill(h)
      holdRunup(s, k / 10, (k - 1) / 10)
      return s.front[3] + s.front[7]
    }
    tick(0, 0.04)
    tick(1, 0.055)
    tick(2, 0.055)
    const peak = tick(3, 0.055)
    assert(peak > 0 && !trails.live.length)
    model.u.fill(-0.12)
    if (mode === 'still') model.u.fill(0)
    if (mode === 'incoming') model.u.fill(0.12)
    if (mode === 'clear') model.c.fill(0)
    if (mode === 'dilute') {
      model.c.fill(0.006)
      s.foam.fill(0.006)
    }
    if (mode === 'rock') basin.solid[60] = 1
    if (mode === 'dry') model.depth[60] = 0
    if (mode === 'full') trails.limit = 0
    if (mode === 'porous') basin.permeability[60] = 1
    if (mode === 'late') {
      // The survey loses its air before the local current turns.
      // Only the width still visible on the sand can leave with it.
      s.foam.fill(0)
      for (let k = 4; k < 15; k++) tick(k, 0.0545)
      assert.equal(trails.live.length, 0)
      const partial = tick(15, 0.052)
      assert(partial > 0 && partial < peak)
      assert.equal(trails.live.length, 1)
      const p = trails.live[0]
      const area = (Math.PI / 3) * p.radius ** 2 * p.wash * (trails.dx / 3) ** 2
      const share = s.sectors.ranges[0].tips[0].released
      assert(share > 0 && Math.abs(area - share * partial / 255 * maxRimWidth * 0.1) < 0.00005)
      assert(tick(16, 0.051) < partial)
      assert.equal(trails.live.length, 1)
      return
    }
    tick(4, 0.052)
    tick(5, 0.051)
    const left = tick(6, 0.051)
    if (mode !== 'return' && mode !== 'porous' && mode !== 'dilute') {
      assert.equal(trails.live.length, 0, mode)
      assert.equal(left, peak, mode)
      return
    }
    assert.equal(trails.live.length, 1)
    assert(left > 0 && left < peak)
    assert(Math.abs(s.front[3] - s.front[7]) <= 1)
    const p = trails.live[0]
    const releasedArea = (Math.PI / 3) * p.radius ** 2 * p.wash * (trails.dx / 3) ** 2
    const removedArea = ((peak - left) / 255) * maxRimWidth * 0.1
    assert(Math.abs(removedArea - releasedArea) < 0.00005)
    const tracer = model.c.slice()
    for (let k = 0; k < 12; k++) trails.advance(basin, 1 / 60)
    assert(p.x < 5 && p.z === 5 && p.strength > 0)
    assert.deepEqual(model.c, tracer)
    return left
  }
  for (const mode of ['still', 'incoming', 'clear', 'rock', 'dry', 'full']) reverse(mode)
  reverse('late')
  const retained = reverse('return')
  assert(reverse('porous') > retained)
  assert.equal(reverse('dilute'), retained)
})

test('left and right feet transfer water independently, fade on dry sand and erode under a wave', () => {
  const m = new SurfaceMemory({ sample: () => 0 })
  const p = { x: 0, z: 4, lift: 0 }
  m.step(p, 0, 10)
  m.stepAt(0, -4, 0, -1, 0)
  m.stepAt(0, 4, 0, 1, 0)
  m.stepAt(0, 4, 0, -1, 0)
  m.stepAt(0, 4, 0, -1, 0)
  // Follow the same 13.3 cm contour on the steeper beach.
  m.stepAt(-0.046875, 0.859375, 0, 1, 1.1)
  assert.equal(m.prints.length, 4)
  const [dry, wet, second] = m.prints
  assert.equal(dry.water, 0)
  assert.equal(wet.water, 1)
  assert(second.water < wet.water && second.water > 0)
  for (let i = 1; i <= 60; i++) m.step(p, i * 0.1, 10)
  // A brief first lap removes most of the relief. Repeated coverage
  // reaches this upper-shore sample by ten seconds.
  assert(m.prints[3].shape < 0.09 && m.prints[3].shape > 0)
  assert(wet.water > 0.45 && wet.film < 0.005)
  for (let i = 61; i <= 100; i++) m.step(p, i * 0.1, 10)
  assert(m.eroded === 1 && m.prints.length === 3)
  m.deposit(0, -6, 0.006, 10)
  m.deposit(0, 11, 0.006, 10)
  assert.equal(m.patches.length, 1)
  m.step(p, 12, 12)
  assert(m.patches[0].film < m.patches[0].water)
  m.reset()
  assert.equal(m.prints.length + m.patches.length, 0)
  assert.equal(m.feet[0] + m.feet[1], 0)
})
test('foot contact comes from stride distance, goes quiet in flight and resumes with paired landing', () => {
  const hits = []
  const p = new Walker(
    [],
    () => {},
    (...args) => hits.push(args),
  )
  const input = { side: 0, forward: 1, fast: false }
  // The brisk walk stamps the sand at the new 86 cm spacing.
  p.move(input, 1, 1)
  assert.deepEqual(
    hits.map((h) => h[3]),
    [-1, 1, -1],
  )
  const along = (hit) => -hit[0] * Math.sin(p.heading) - hit[1] * Math.cos(p.heading)
  for (let i = 1; i < hits.length; i++) {
    assert(Math.abs(along(hits[i]) - along(hits[i - 1]) - 0.86) < 0.027)
  }
  p.jump(1)
  p.move(input, 0.55, 1.55)
  assert.equal(hits.length, 3)
  p.move(input, 0.26, 1.81)
  assert.equal(hits.length, 5)
  assert.deepEqual(
    hits.slice(-2).map((h) => h[3]),
    [-1, 1],
  )
  assert.equal(hits[3][4], hits[4][4])
})
test('rising water strikes an exposed face but never an empty water tile', () => {
  const s = new Swash()
  s.flow.bake()
  assert.equal(rockSpray(s, false).sites.length, 0)
  s.flow.cut(new BoxGeometry(2, 1.8, 1.8), 0, 0, -1.25, 1, 0, 1)
  s.flow.bake()
  const spray = rockSpray(s, false)
  assert(spray.sites.length > 0)
  s.cells = s.cells.filter((q) => Math.abs(q.x) < 1.4 && Math.abs(q.z + 1.25) < 1.6)
  for (let j = 0; j <= 200; j++) {
    const t = j / 25
    s.update(t)
    spray.step(t, { x: 0, z: 0 }, assert.fail, (e) => {
      assert(e.y > land(e.x, e.z) - 0.02 && e.up > 0 && e.wall)
      assert(tide(e.x, e.z, t) > tide(e.x, e.z, t - 0.08))
    })
  }
  assert(spray.contacts > 0)
  spray.reset()
  assert.equal(spray.contacts, 0)
})

test('stranded bubbles open gaps first on permeable sand without moving the high mark', () => {
  const basin = { porous: true, permeability: [0, 1] }
  const s = {
    w: 8, spring: {}, sectors: { ranges: [{ start: 0, count: 4 }] },
    cells: [0, 1, 4, 5].map((i) => ({
      i, x: 0.1 * i, y: 0.05 + 0.01 * (i % 2), basin, poolIndex: i >> 2,
    })),
    flow: {}, data: new Uint8Array(24), front: new Uint8Array(24),
    previousHeight: new Float64Array(6), foam: new Float32Array(6).fill(0.25),
  }
  indexRunup(s)
  function step(k, level) {
    s.front.fill(0)
    s.previousHeight.fill(level)
    holdRunup(s, k / 10, (k - 1) / 10)
    const q = s.front
    assert(Math.abs(q[3] - q[7]) <= 1 && Math.abs(q[19] - q[23]) <= 1)
    return [q[3], q[19]]
  }
  for (let j = 0; j < 3; j++) step(j, 0.055)
  const [a, b] = step(3, 0.055)
  assert(a > 0 && a === b)
  for (let j = 4; j < 15; j++) step(j, 0.04)
  assert.deepEqual(step(15, 0.04), [a, 0])
  for (let j = 16; j <= 25; j++) step(j, 0.04)
  assert.deepEqual(step(26, 0.04), [0, 0])
})

test('drainage changes exposed sand coverage without draining the water history twice', () => {
  const basin = { porous: true, permeability: [0, 1], solid: [0, 0], weight: [1, 1] }
  const s = {
    w: 8, spring: {}, sectors: { ranges: [{ start: 0, count: 4 }] },
    cells: [0, 1, 4, 5].map((i) => ({
      i, x: 0.1 * i, y: 0.1 + 0.01 * (i % 2), basin, poolIndex: i >> 2,
    })),
    flow: {}, data: new Uint8Array(24), front: new Uint8Array(24),
    wet: new Float32Array(6).fill(0.9), film: new Float32Array(6).fill(0.5),
    previousHeight: new Float64Array(6), foam: new Float32Array(6),
  }
  indexRunup(s)
  const history = [s.film.slice(), s.wet.slice()]
  holdRunup(s, 0.1, 0)
  assert(s.front[0] > 200 && s.front[16] < 90)
  assert(s.data[0] > s.data[16] && s.data[16] > s.front[16])
  const maps = [s.data.slice(), s.front.slice()]
  holdRunup(s, 0.2, 0.1)
  assert.deepEqual([s.data, s.front], maps)
  assert.deepEqual([s.film, s.wet], history)
  for (const skip of ['wet', 'rock', 'boundary']) {
    s.front.fill(71)
    s.data.fill(84)
    s.previousHeight.fill(skip === 'wet' ? 0.12 : 0)
    basin.solid.fill(+(skip === 'rock'))
    basin.weight.fill(+(skip !== 'boundary'))
    holdRunup(s, 0.3, 0.2)
    assert.equal(s.front[16], 71)
    assert.equal(s.data[16], 84)
  }
})

test('a new wave must reach stranded bubbles before clearing them after a dry interval', () => {
  const s = {
    w: 8, spring: {}, sectors: { ranges: [{ start: 0, count: 2 }] },
    cells: [0, 1].map(i => ({ i, x: 0.25 * i, y: 0.05 + 0.05 * i })),
    flow: {}, data: new Uint8Array(8), front: new Uint8Array(8),
    previousHeight: new Float64Array(2), foam: new Float32Array(2),
  }
  indexRunup(s)
  let tick = 0
  function step(height, air = 0) {
    s.front.fill(0)
    s.previousHeight.fill(height)
    s.foam.fill(air)
    holdRunup(s, (tick + 1) / 10, tick / 10)
    tick++
    return [s.front[3], s.front[7]]
  }
  step(0.09, 0.25)
  step(0.09, 0.25)
  const rim = step(0.09, 0.25)
  assert(rim[1] > 0)
  assert.deepEqual(step(0.04), rim)
  assert.deepEqual(step(0.055, 0.7), rim)
  assert.deepEqual(step(0.07), rim)
  assert.deepEqual(step(0.091), [0, 0])
  assert.deepEqual(step(0.04), [0, 0])
})

test('overlapping sand retains the same optical drainage but releases just one raft', () => {
  const lifted = []
  const basin = {
    porous: true, permeability: [1, 1], solid: [0, 0], weight: [1, 1],
    trails: { pickup(pool, cell) { lifted.push(cell.i); return .5 } },
  }
  const s = {
    w: 8, pageSize: 16, pages: 2, spring: {},
    sectors: { ranges: [{ start: 0, count: 2 }, { start: 2, count: 2 }] },
    // Both pages describe the same patch just inside the home survey.
    cells: [0, 1, 16, 17].map(i => ({
      i, x: 17 + .1 * (i % 2), z: -9.4, y: .05 + .01 * (i % 2), basin, poolIndex: i % 2,
    })),
    flow: {}, data: new Uint8Array(72), front: new Uint8Array(72),
    wet: new Float32Array(18).fill(.9), film: new Float32Array(18).fill(.5),
    previousHeight: new Float64Array(18), foam: new Float32Array(18).fill(.2),
  }
  indexRunup(s)
  let tick = 0
  const step = h => {
    s.previousHeight.fill(h)
    holdRunup(s, (tick + 1) / 10, tick / 10)
    tick++
  }
  step(.03)
  assert(s.front[0] > 0 && s.data[0] > 0)
  assert.equal(s.front[0], s.front[64])
  assert.equal(s.data[0], s.data[64])
  step(.055)
  const [home, outer] = s.sectors.ranges
  assert.equal(home.tips[0].hold, outer.tips[0].hold)
  step(.052)
  assert.deepEqual(lifted, [0])
})
