import assert from 'node:assert/strict'
import test from 'node:test'
import { columnFraction, course, stationAt, upperAt, upperDischarge } from '../src/upper-course.js'
import { obstacles } from '../src/upper-obstacles.js'
import { rapidField, rapids } from '../src/upper-rapids.js'
import { rapidSpray } from '../src/rapid-spray.js'

function section(p, side) {
  return { ...p, side, centerDepth: p.depth, depth: p.depth * columnFraction(side / p.width, p.skew) }
}

test('the same discharge crosses glides, bends and rock constrictions', () => {
  // Use an independent sample spacing through the central and flanking jets.
  const samples = 47
  const points = course.filter((_, i) => i % 15 === 0)
  for (const b of obstacles)
    for (const d of [-1.5, -.6, 0, .6, 1.5]) points.push(stationAt(b.s + d * b.r))
  for (const p of points) {
    let discharge = 0
    for (let i = 0; i < samples; i++) {
      const q = section(p, p.width * ((2 * i + 1) / samples - 1))
      const a = rapids(q)
      discharge -= q.depth * (a.vx * q.tx + a.vz * q.tz) * 2 * q.width / samples
      assert.ok(Math.hypot(a.vx, a.vz) < 4.7)
      assert.ok(Math.abs(a.lift) <= .56 * q.depth)
      assert.ok(a.air >= 0 && a.air <= 1 && a.foam >= 0 && a.foam <= 1)
      if (p.width > .95) assert.equal(a.foam, 0)
    }
    assert.ok(Math.abs(discharge - upperDischarge) < .003, `${discharge} at ${p.s}m`)
  }
})

test('a raised stone splits a rapid, lifts the bow and leaves distinct, converging foam tails', () => {
  const p = stationAt(50)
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
  for (const sign of [-1, 1]) {
    const flank = sample(-.85, sign * .9), trail = sample(1.9, sign * .83)
    assert.ok(flank.cross * sign > .2 && flank.along > nose.along)
    assert.ok(trail.cross * sign < 0 && trail.along > wake.along && trail.foam > wake.foam + .25)
    assert.deepEqual(sample(5.1, sign * .8), sample(5.1, sign * .8, open))
  }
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
  assert.equal(frame(200).n, 0, 'low discharge')
  assert.equal(frame(8, { x: -4, z: 2 }).n, 0, 'distant beach')
  const full = frame(12, eye, 13, 10)
  assert.equal(full.n, 13)
  assert.equal(full.r[9], 0, 'leave the existing spray buffer intact')
  assert.deepEqual(frame(8), a, 'a seek reconstructs the same particles')
})
