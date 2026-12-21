import { test } from 'node:test'
import assert from 'node:assert/strict'
import { beachPacing } from '../src/telemetry.js'
import { beachStart, beachStep } from '../src/route.js'
import { Walker } from '../src/physics.js'
import { land } from '../src/coast.js'

test('walking replay crosses the waterline twice and returns at different render rates', () => {
  for (const hz of [30, 60, 76, 144]) {
    const [x, z, yaw, pitch] = beachStart
    const p = new Walker([], () => {}, undefined, () => 0)
    Object.assign(p, { x, z, yaw, pitch, y: land(x, z) + 1.62 })
    let deep = false, entries = 0
    for (let i = 1; i <= 12 * hz; i++) {
      const t = i / hz
      beachStep(p, t - 2, 1 / hz, t + 0.22)
      if (t <= 2) assert.equal(p.distance, 0)
      if (p.depth > 0.08 && !deep) {
        entries++
        deep = true
      }
      if (!p.depth) deep = false
    }
    assert.equal(entries, 2)
    assert(Math.hypot(p.x - x, p.z - z) < 0.11)
    assert(p.distance > 19)
  }
})

test('hitches use the pass median and measure onset gaps without crossing a reset', () => {
  const frames = [20, 20, ...Array(46).fill(10), 21, 100, 100, 100]
  const work = frames.map((_, i) => ({ repeat: +(i >= 49), hud: i === 0 || i === 48 }))
  work[0].commitMs = 0
  work[0].ageMs = 14
  work[1].dispatchMs = 0.4
  const p = beachPacing(frames, work, { pass1: { p50: 10 }, pass2: { p50: 100 } })
  assert.equal(p.episodes, 2)
  assert.deepEqual(p.gaps, [500])
  assert.equal(p.halfSecondGaps, 1)
  assert.equal(p.longest, 2)
  assert.equal(p.groups.hud.slow, 2)
  assert.equal(p.groups.commit.slow, 1)
  assert.equal(p.groups.dispatch.slow, 1)
  assert.equal(p.age.p95, 14)
  assert.equal(p.jumpP95Ms, 0)
})
