import test from 'node:test'
import assert from 'node:assert/strict'
import { Scene } from 'three'
import { stationAt } from '../src/upper-course.js'
import { obstacles } from '../src/upper-obstacles.js'
import { upperWater } from '../src/upper-water.js'
import { jumpStrength, wakePair } from '../src/stream-rollers.js'

test('a fast shallow tongue needs matching tailwater to expose a jump', () => {
  const tongue = stationAt(50.36), tail = stationAt(50.02)
  const strong = jumpStrength(tongue, tail, 1)
  assert.ok(strong > .8)
  assert.ok(jumpStrength(tongue, tail, .16) < strong / 2)
  assert.equal(jumpStrength(tongue, tongue, 1), 0)
  assert.equal(jumpStrength(tail, tongue, 1), 0)
  assert.equal(jumpStrength(tongue, { ...tail, depth: tail.depth * 4 }, 1), 0)
})

test('paired cells return water up the lee and shed it along opposite shoulders', () => {
  const q = {}
  for (const side of [-1, 1]) {
    wakePair(2.15, side * .23, q)
    assert.ok(q.along < 0)
    wakePair(2.15, side * .85, q)
    assert.ok(q.along > 0)
    wakePair(1.6, side * .54, q)
    assert.ok(side * q.across > 0)
    wakePair(2.75, side * .54, q)
    assert.ok(side * q.across < 0)
    wakePair(3.5, side * .54, q)
    assert.ok(!q.along && !q.across && !q.bias && !q.swing)
  }
})

test('foam turns, dives and resurfaces on the surveyed creek at a shared simulation time', () => {
  const scene = new Scene()
  const flow = upperWater(scene, {}).userData.rollers
  const { rows, field, live } = flow
  const strips = scene.children.map(mesh => mesh.geometry.attributes.turn)
  const columns = field.length / (4 * rows.length)
  const span = columns * 4
  const rockCells = new Set()
  for (const rock of obstacles) {
    for (let r = 0; r < rows.length; r++) {
      const p = rows[r]
      if (Math.abs(p.s - rock.s) >= rock.r) continue
      for (let i = 0; i < columns; i++) {
        const side = (i - (columns - 1) / 2) * p.ds
        if (Math.hypot(p.s - rock.s, side - rock.side) < rock.r) rockCells.add(r * span + 4 * i)
      }
    }
  }
  assert.ok(rockCells.size > 0)
  const jumpNear = s => rows.reduce((peak, p) =>
    p.s >= s && p.s <= s + 6 ? Math.max(peak, p.jump ?? 0) : peak, 0)
  const seen = new Map()
  let returned = 0, escaped = 0, resurfaced = 0
  for (let frame = 0; frame <= 60; frame++) {
    flow.advance(8 + frame / 30)
    for (const k of rockCells) {
      assert.ok(field[k] === 0 && field[k+1] === 0 && field[k+2] === 0 && field[k+3] === 0)
    }
    if (frame === 6) {
      assert.ok(jumpNear(49) > .8) // chute
      assert.equal(jumpNear(89), 0) // glide
      assert.equal(jumpNear(173.5), 0) // fast around the rocks, no jump
    }
    for (const p of live) {
      let track = seen.get(p)
      if (track?.born !== p.born) {
        track = { born: p.born, start: p.row }
        seen.set(p, track)
      }
      if (!track.turned && p.row > track.start + .5) {
        track.turned = true
        returned++
      }
      if (track.turned && !track.released && p.row < track.start - 1) {
        track.released = true
        escaped++
      }
      if (p.depth > .01 && track.dive === undefined) track.dive = p.row
      if (track.dive !== undefined && !track.rose && !p.depth && p.row < track.dive - .5) {
        track.rose = true
        resurfaced++
      }
    }
  }
  assert.ok(returned > 100 && escaped > 30 && resurfaced > 30)
  for (let i = 1; i < strips.length; i++) {
    assert.deepEqual(strips[i-1].array.subarray(-span), strips[i].array.subarray(0, span))
  }
  const wet = field.slice(), peak = live.length, version = strips[0].version
  flow.advance(10 + 1/60)
  assert.equal(strips[0].version, version)
  flow.advance(200)
  assert.ok(live.length < peak / 3)
  assert.ok(jumpNear(49) < .4)
  assert.ok(field.every(Number.isFinite))
  flow.advance(10)
  assert.ok(field.every((v, k) => v === wet[k]))
  flow.reset()
  for (let frame = 0; frame <= 120; frame++) flow.advance(8 + frame / 60)
  assert.ok(field.every((v, k) => v === wet[k]))
})
