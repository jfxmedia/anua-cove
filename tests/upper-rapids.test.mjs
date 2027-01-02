import assert from 'node:assert/strict'
import test from 'node:test'
import { columnFraction, course, stationAt, upperAt, upperDischarge } from '../src/upper-course.js'
import { obstacles } from '../src/upper-obstacles.js'
import { wood } from '../src/upper-wood.js'
import { rapidField, rapids, touchesWood } from '../src/upper-rapids.js'
import { stageDrop, stageSpeed } from '../src/upper-grade.js'
import { flowFraction } from '../src/rain-cycle.js'
import { rapidSpray } from '../src/rapid-spray.js'

function section(p, side) {
  return { ...p, side, centerDepth: p.depth, depth: p.depth * columnFraction(side / p.width, p.skew) }
}

test('the same discharge crosses glides, bends, rocks and grounded trunks', () => {
  // Use an independent sample spacing through the central and flanking jets.
  const samples = 47
  const points = course.filter((_, i) => i % 15 === 0)
  for (const b of obstacles)
    for (const d of [-1.5, -.6, 0, .6, 1.5]) points.push(stationAt(b.s + d * b.r))
  for (const b of wood) {
    const a = upperAt(b.ax, b.az), end = upperAt(b.bx, b.bz)
    for (let i = 0; i <= 16; i++) points.push(stationAt(a.s + (end.s - a.s) * i / 16))
  }
  for (const p of points) {
    let discharge = 0, low = 0, partial = 0
    const dry = stageDrop(p.level, .16), middle = stageDrop(p.level, .52)
    for (let i = 0; i < samples; i++) {
      const q = section(p, p.width * ((2 * i + 1) / samples - 1))
      const a = rapids(q)
      const flux = -(a.vx * q.tx + a.vz * q.tz) * 2 * q.width / samples
      discharge += q.depth * flux
      low += Math.max(0, q.depth - dry) * flux * stageSpeed(a.hydraulicDepth, dry, .16)
      partial += Math.max(0, q.depth - middle) * flux * stageSpeed(a.hydraulicDepth, middle, .52)
      assert.ok(Math.hypot(a.vx, a.vz) < 4.7)
      assert.ok(Math.abs(a.lift) <= .56 * q.depth)
      assert.ok(a.air >= 0 && a.air <= 1 && a.foam >= 0 && a.foam <= 1)
      assert.ok(Math.abs(a.swirl) <= 1)
      assert.ok(Math.max(Math.abs(a.vx), Math.abs(a.vz)) < 127 / 30, 'wake chart velocity range')
      if (p.width > 1.1 && p.slope < .035) assert.equal(a.foam, 0)
    }
    assert.ok(Math.abs(discharge - upperDischarge) < .003, `${discharge} at ${p.s}m`)
    assert.ok(Math.abs(low - upperDischarge * .16) < .0006, `${low} at ${p.s}m`)
    assert.ok(Math.abs(partial - upperDischarge * .52) < .003, `${partial} at ${p.s}m`)
  }
})

test('gravel slows both margins and the surface turns with each changing bank', () => {
  const open = rapidField([])
  for (const s of [51, 54]) {
    const p = stationAt(s)
    const widening = stationAt(s - .15).width - stationAt(s + .15).width
    const center = open(section(p, 0))
    for (const sign of [-1, 1]) {
      const edge = open(section(p, sign * p.width * .96))
      const shear = open(section(p, sign * p.width * .88))
      assert.ok(Math.hypot(edge.vx, edge.vz) < .2 * Math.hypot(center.vx, center.vz))
      assert.ok(shear.swirl * sign < -.2)
      assert.ok((edge.vz * p.tx - edge.vx * p.tz) * sign * widening > 0)
      assert.equal(open(section(p, sign * p.width * 1.05)).swirl, 0)
    }
  }
})

test('a raised stone splits a rapid, lifts the bow and leaves distinct, converging foam tails', () => {
  const p = stationAt(54)
  const b = { s: p.s, side: 0, r: .18, top: p.level + .18 }
  const live = rapidField([b]), open = rapidField([])
  const buried = rapidField([{ ...b, top: p.level - p.depth - .1 }])
  function sample(d, c, field = live) {
    const q = section(stationAt(p.s - d * b.r), c * b.r)
    const a = field(q)
    const along = -q.tx * a.vx - q.tz * a.vz, cross = q.tx * a.vz - q.tz * a.vx
    return { ...a, along, cross }
  }
  const nose = sample(-1.2, 0), unbroken = sample(-1.2, 0, open)
  assert.ok(nose.lift > .02 && nose.air > unbroken.air + .3 && nose.along < unbroken.along)
  assert.deepEqual(sample(-1.2, 0, buried), unbroken)
  assert.deepEqual(sample(-1.2, 0), nose)
  const wake = sample(1.9, 0)
  assert.ok(wake.along < 0)
  for (const sign of [-1, 1]) {
    const flank = sample(-.85, sign * .9), trail = sample(1.9, sign * .83)
    assert.ok(flank.cross * sign > .2 && flank.along > nose.along)
    assert.ok(trail.cross * sign < 0 && trail.along > wake.along && trail.foam > wake.foam + .25)
    assert.ok(trail.swirl * sign > .5)
    assert.deepEqual(sample(5.1, sign * .8), sample(5.1, sign * .8, open))
  }
})

test('split jets refill a trough and kick up a standing wave where they meet', () => {
  function probe(s, rise, side = 0) {
    const r = .18, field = rapidField([{ s, side, r, top: stationAt(s).level + rise }])
    return (d, c = 0) => {
      const p = section(stationAt(s - d * r), side + c * r)
      const a = field(p)
      return { lift: a.lift, cross: p.tx * a.vz - p.tz * a.vx }
    }
  }
  const high = probe(54, .18), low = probe(54, .005)
  assert.ok(high(1.3).lift < -.02 && high(3.1).lift > .025)
  for (const sign of [-1, 1]) {
    assert.ok(high(2.8, sign * .8).cross * sign < -.2)
    // Overtopping shortens the separation pocket. The flanks of
    // the crest arrive farther downstream than its centre.
    assert.ok(low(3.1, sign * .6).lift > low(3.1).lift)
    const bank = probe(54, .18, sign * .24)
    assert.ok(bank(3.1).lift < high(3.1).lift)
    assert.ok(bank(3.1, sign * .6).lift > bank(3.1, -sign * .6).lift)
  }
  assert.ok(low(2.3).lift > high(2.3).lift + .02)
  assert.ok(low(3.1).lift < high(3.1).lift - .01)
  assert.ok(probe(89, .18)(3.1).lift < .002, 'a slow pool cannot support the crest')
})

function wetLog() {
  const b = wood.find(log => Math.abs(upperAt(log.bx, log.bz).s - 102) < 1)
  const x = b.ax + .78 * (b.bx - b.ax), z = b.az + .78 * (b.bz - b.az)
  const p = upperAt(x, z), length = Math.hypot(b.bx - b.ax, b.bz - b.az)
  const sign = Math.sign((b.bx - b.ax) * p.tz - (b.bz - b.az) * p.tx)
  return { b, p, x, z, nx: sign * (b.az - b.bz) / length, nz: sign * (b.bx - b.ax) / length }
}

test('an oblique trunk builds head on the upstream face and restores flow as the gap opens', () => {
  const { b, p, x, z, nx, nz } = wetLog()
  const face = upperAt(x + 1.17 * b.r * nx, z + 1.17 * b.r * nz)
  const raised = h => rapidField([], [{ ...b, ay: b.ay + h, by: b.by + h }])
  const seated = raised(0), gap = raised(.09), high = raised(.4), open = rapidField([])
  assert.equal(touchesWood(x, p.level, z), true)
  assert.equal(touchesWood(x, p.level + .25, z), false)
  const speed = f => Math.hypot(f.vx, f.vz)
  assert.ok(speed(seated(p)) < .01 && speed(gap(p)) > .4 && speed(gap(p)) < speed(open(p)))
  assert.deepEqual(high(p), open(p))
  const hit = seated(face), clear = open(face)
  assert.ok(hit.lift > .015 && hit.air > gap(face).air + .25)
  assert.ok((hit.vx - clear.vx) * nx + (hit.vz - clear.vz) * nz > .2)
  assert.deepEqual(high(face), clear)
})

test('spray follows gravity, returns to moving caps and replays independently of draw history', () => {
  const eye = stationAt(180)
  function frame(t, p = eye, count = 256, used = 0) {
    const pos = new Float32Array(3 * count), r = new Float32Array(count), v = new Float32Array(4 * count)
    const n = rapidSpray(t, p, pos, r, v, used)
    return { pos, r, v, n }
  }
  const a = frame(8), b = frame(8 + 1 / 60)
  assert.ok(a.n > 10 && a.n <= 192)
  let arcs = 0, caps = 0
  for (let i = 0; i < a.n; i++) {
    const x = a.pos[i * 3], y = a.pos[i * 3 + 1], z = a.pos[i * 3 + 2]
    const q = upperAt(x, z), h = y - q.level - rapids(q).lift
    assert.ok(q.depth > 0 && h >= -.0001 && h < .4)
    assert.ok(!obstacles.some(o => y < o.top && (x - o.x) ** 2 + (z - o.z) ** 2 < o.r ** 2))
    assert.ok(a.v[4 * i + 3] <= -3 && a.v[4 * i + 3] >= -4)
    if (Math.abs(h - .001) < .0001) caps++
    const j = b.r.indexOf(a.r[i])
    if (j < 0 || h < .025) continue
    assert.ok(Math.abs(b.pos[3 * j] - x - a.v[4 * i] / 60) < .00003)
    assert.ok(Math.abs(b.v[4 * j + 1] - a.v[4 * i + 1] + 9.81 / 60) < .00001)
    arcs++
  }
  assert.ok(arcs > 3 && caps > 3)
  const step = stationAt(53)
  const close = frame(8, step, 8)
  assert.equal(close.n, 8)
  for (let i = 0; i < close.n; i++) {
    const p = i * 3
    assert.ok(Math.hypot(close.pos[p] - step.x, close.pos[p + 2] - step.z) < 1)
  }
  const receding = frame(78, step), supply = flowFraction(78)
  let returning = 0
  for (let i = 0; i < receding.n; i++) {
    const [x, y, z] = receding.pos.subarray(i * 3, i * 3 + 3)
    const q = upperAt(x, z)
    const level = q.level - stageDrop(q.level, supply) + supply * rapids(q).lift
    assert.ok(y >= level - .0001)
    if (Math.abs(y - level - .001) < .0001) returning++
  }
  assert.ok(returning > 0)
  assert.equal(frame(200).n, 0, 'low discharge')
  const { x, z } = wetLog()
  for (const time of [8, 200, 368]) {
    const { pos, n } = frame(time, { x, z })
    let near = 0
    for (let i = 0; i < 3 * n; i += 3) {
      assert.equal(touchesWood(pos[i], pos[i + 1], pos[i + 2]), false)
      if (Math.hypot(pos[i] - x, pos[i + 2] - z) < .25) near++
    }
    assert.equal(near > 0, time !== 200, 'wet wood spray recovers with runoff')
  }
  assert.equal(frame(8, { x: -4, z: 2 }).n, 0, 'distant beach')
  const full = frame(12, eye, 13, 10)
  assert.equal(full.n, 13)
  assert.equal(full.r[9], 0, 'leave the existing spray buffer intact')
  assert.deepEqual(frame(8), a, 'a seek reconstructs the same particles')
})
