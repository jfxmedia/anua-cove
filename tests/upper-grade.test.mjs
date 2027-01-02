import test from 'node:test'
import assert from 'node:assert/strict'
import { gradeChannel, meanDepth, stageDrop, stageSpeed, travelTimes } from '../src/upper-grade.js'
import { course, stationAt, upperDischarge as Q } from '../src/upper-course.js'
import { rapidField, rapids } from '../src/upper-rapids.js'

const speed = p => Q / (2 * p.width * meanDepth(p))
function reach(gradient, bend = 0) {
  const rows = Array.from({ length: 401 }, (_, i) => ({
    s: i / 10, level: 3, width: .53, skew: .08, bend, depth: .194,
  }))
  for (let i = 1; i < rows.length; i++)
    rows[i].level = rows[i - 1].level + gradient(rows[i].s) / 10
  gradeChannel(rows, Q)
  return rows
}

test('water gathers speed over a drop of the same width and spends its head downstream', () => {
  const glide = reach(() => .005)
  const ramp = s => s >= 19 && s <= 21 ? .2 : .005
  const step = reach(ramp), bend = reach(ramp, .3)
  // At the crest only the slope farther downstream has changed.
  assert.ok(Math.abs(speed(step[211]) - speed(glide[211])) < .0001)
  assert.ok(speed(step[190]) > 2 * speed(glide[190]))
  assert.ok(speed(step[190]) > speed(bend[190]))
  assert.ok(speed(step[189]) > speed(glide[189]))
  assert.ok(speed(step[189]) > speed(step[175]))
  for (let i = 65; i < 340; i++) {
    const p = step[i], up = step[i + 1]
    const gain = (speed(p) ** 2 - speed(up) ** 2) / (2 * 9.81)
    assert.ok(gain <= up.level - p.level + .00001, 'energy gain cannot exceed the fall')
  }
  const time = travelTimes(step.length, .1, i => step[i], Q)
  assert.ok(time[200] - time[190] < .5 * (time[240] - time[230]))
})

test('neither surface nor total head rises toward the falls at any surveyed station', () => {
  assert.equal(stageDrop(course[0].level, .16), 0)
  for (const supply of [1, .67, .28, .16]) {
    let level = -Infinity, head = -Infinity
    for (const p of course) {
      const drop = stageDrop(p.level, supply)
      assert.ok(p.level - drop >= level)
      assert.ok(p.depth - drop > .038)
      level = p.level - drop
      // Compare section means. Beside a rock, a local jet borrows flow
      // from other lanes and a lee eddy can legitimately turn upstream.
      const v = speed(p) * stageSpeed(rapids(p).hydraulicDepth, drop, supply)
      const energy = level + v * v / (2 * 9.81)
      assert.ok(energy >= head, `extra head near ${p.s} m at ${supply} supply`)
      head = energy
    }
  }
})

test('a steep tongue feeds a roller where the cut widens, which settles inside the pool', () => {
  // Remove the stones to isolate the change in grade.
  const open = rapidField([])
  const chute = stationAt(53), inlet = stationAt(49.8), pool = stationAt(47)
  for (const supply of [.16, .52, 1]) {
    function flow(p) {
      const a = open(p)
      const scale = stageSpeed(a.hydraulicDepth, stageDrop(p.level, supply), supply)
      return Math.hypot(a.vx, a.vz) * scale
    }
    assert.ok(flow(chute) > 5 * flow(pool))
    assert.ok(flow(chute) > flow(inlet) && flow(inlet) > flow(pool))
  }
  assert.ok(open(chute).air > .15)
  assert.ok(open(inlet).foam > .3 && open(inlet).air > .25)
  assert.equal(open(pool).air, 0)
  assert.equal(open(pool).foam, 0)
})
