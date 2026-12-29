import assert from 'node:assert/strict'
import test from 'node:test'
import { cascadeFlow, rate, rows, trajectory } from '../src/cascade.js'
import { fallsObstacles, firstContact, sweepBodies } from '../src/cascade-contact.js'
import { cascadeSkin } from '../src/cascade-skin.js'
import { creekWater, creekRows } from '../src/creek-water.js'
import { discharge, falls, pool } from '../src/jungle-creek.js'

const rock = { id: 'stone', x: 14.405, y: 1.247, z: 21.967, rx: .15, ry: .15, rz: .15 }
const flat = () => falls.y, ignore = () => {}
const distance = (x, y, z) => Math.hypot(x - rock.x, y - rock.y, z - rock.z)

test('a swept obstacle intercepts a bead even when both endpoint samples miss', () => {
  const moving = sweepBodies([{ ...rock, x: 14.21 }], [{ ...rock, x: 14.6 }])
  const point = { x: 14.4, y: rock.y, z: rock.z }
  const hit = firstContact(point, point, moving, .01)
  assert(hit && hit.u > 0 && hit.u < .1 && hit.nx > .99)
  assert.equal(firstContact(point, point, sweepBodies([], [{ ...rock, x: 14.6 }]), .01), null)
})

test('a new rock splits existing jets, moves the pool impacts and releases the downstream wake', () => {
  const f = cascadeFlow(), clear = cascadeFlow(), skin = cascadeSkin()
  const point = {}
  let left = 0, right = 0, center = 0, normal = 0, contact = 0
  let inflight = 0
  const start = 12, stop = start + rate * 3
  for (let i = 0; i <= stop + rows; i++) {
    const blocked = i >= start && i < stop
    for (const p of f.row(i)) assert(!p.live || p.stage === 3, 'no active particle overwritten')
    f.advance(i, flat, ignore, blocked ? [rock] : [])
    clear.advance(i, flat, ignore)
    if (i === start) {
      assert(f.strikes.some(e => e.i === i && e.obstacle))
      assert(f.row(i - 40).some(p => p.live) || f.strikes.some(e => e.obstacle && e.speed > 1))
    }
    if (i === stop) {
      assert(!f.strikes.some(e => e.i === i && e.obstacle))
      assert(Array.from({ length: rows }, (_, k) => f.row(i - k)).some(layer =>
        layer.some(p => p.live && p.stage !== 3)), 'existing redirected particles retain momentum')
    }
    // Deflection changes transit time. Count water still above the pool
    // at both ends of the one-second measurement.
    if (i === stop - rate - 1 || i === stop - 1) {
      const sign = i === stop - 1 ? -1 : 1
      for (let k = 0; k < rows; k++) for (const p of f.row(i - k))
        if (p.stage !== 3) inflight += sign * p.volume
      for (const c of f.film.channels) {
        inflight += sign * c.pending
        for (const p of c.points) inflight += sign * p.volume
      }
    }
    if (i < stop - rate || i >= stop) continue
    for (const e of f.strikes) {
      if (e.i !== i) continue
      if (e.obstacle) {
        assert(e.speed > 0 && Math.abs(Math.hypot(e.nx, e.ny, e.nz) - 1) < 1e-6)
        contact++
      } else if (e.stage === 2) {
        if (e.z < rock.z - .1) left += e.volume
        else if (e.z > rock.z + .1) right += e.volume
        else center += e.volume
      }
    }
    for (const e of clear.strikes)
      if (e.i === i && e.stage === 2 && Math.abs(e.z - rock.z) <= .1) normal += e.volume
    if (i % 15) continue
    skin.update(i / rate, f, true)
    const { index, attributes: { position }, drawRange } = skin.geometry
    for (let k = 0; k < drawRange.count; k++) {
      const j = index.getX(k)
      assert(distance(position.getX(j), position.getY(j), position.getZ(j)) > rock.rx - .0001)
      const next = index.getX(k % 3 === 2 ? k - 2 : k + 1)
      assert(Math.hypot(position.getX(j) - position.getX(next), position.getY(j) - position.getY(next),
        position.getZ(j) - position.getZ(next)) < .09, 'seating a film on the rock cannot stretch a spike')
    }
    for (let k = 0; k < rows; k++) for (const p of f.row(i - k)) {
      if (p.stage === 3) continue
      const { x, y, z } = trajectory(point, p, k / rate)
      assert(distance(x, y, z) >= rock.rx)
    }
  }
  assert(contact > 60 && left > .025 && right > .025)
  assert(normal > .02 && center < normal * .2)
  assert(Math.abs(left + right + center - discharge - inflight) < 1e-9)
  assert.deepEqual(f.strikes, clear.strikes)
})

test('a rock left in the flow survives a camera cut without delivering old pool impulses', () => {
  const f = cascadeFlow()
  for (const tick of [320, 10]) {
    let n = 0
    f.advance(tick, flat, () => n++, [rock])
    const arriving = f.strikes.filter(e => !e.obstacle && e.stage === 2)
    assert(arriving.length > 0 && arriving.length < 48 && n === arriving.length)
    assert(arriving.every(e => e.i === tick))
    // The primary jets clear the stone. A small fraction of the runoff
    // behind it can drain straight down the recessed face.
    const wake = arriving.filter(e => Math.abs(e.z - rock.z) <= .085)
    assert(wake.every(e => e.secondary && e.x > rock.x - .5))
    const volume = list => list.reduce((sum, e) => sum + e.volume, 0)
    assert(volume(wake) < volume(arriving) * .1)
  }
})

test('the creek samples player, projectile and placed rocks at simulation time', () => {
  const player = { ...pool, colliders: [{ kind: 'rock', creek: true, ...rock }] }
  assert.equal(fallsObstacles(player).length, 0)
  player.colliders.push({ kind: 'rock', x: rock.x, z: rock.z, bottom: rock.y - .15, top: rock.y + .15,
    rx: rock.rx, rz: rock.rz })
  assert.equal(fallsObstacles(player).length, 1)
  player.colliders.pop()
  assert.equal(fallsObstacles({ ...player, x: 13.6, y: 1.9 }).length, 2)
  function run(stride) {
    const image = { width: 516, height: creekRows, data: new Uint8Array(516 * creekRows * 4) }
    const field = creekWater({ image, userData: {} })
    const projectile = { x: 14.405, y: 1.247, z: 21.6, radius: .15 }
    const actor = { ...player, pebble: projectile }
    for (let i = 0; i <= rate; i += stride) {
      projectile.z = 21.6 + i / 128
      field.advance(i / rate, actor)
      field.advance(i / rate, actor)
    }
    assert(field.cascade.strikes.some(e => e.obstacle))
    return image.data
  }
  assert.deepEqual(run(1), run(2))
})

test('an entering stone keeps its moving obstacle identity until it sinks clear of the jets', () => {
  const b = { x: 13.7, z: 22, y: .67, radius: .15 }
  const airborne = fallsObstacles({ pebble: b })
  b.y = .4
  const partly = fallsObstacles({ sunkStone: b })
  assert.equal(airborne.length, 1)
  assert.equal(partly.length, 1)
  assert.equal(airborne[0].id, partly[0].id)
  b.y = .28
  assert.deepEqual(fallsObstacles({ sunkStone: b }), [])
})

test('a moving forearm sweeps the water at the wrist while leaving space around its bend', () => {
  const a = { x: 14, y: 1.1, z: 22 }, b = { x: 13.8, y: 1.4, z: 22 }
  const pose = [{ from: { name: 'ElbowL' }, a, b, radius: .058 }]
  const player = { x: 14, y: 2, z: 22 }
  const before = fallsObstacles(player, pose)
  b.x = 14.2
  const after = fallsObstacles(player, pose)
  assert.equal(before.length, 1)
  assert.equal(before[0].x, 13.9)
  const moving = sweepBodies(before, after)
  const wrist = { x: 14, y: 1.39, z: 22 }
  const clear = { x: 13.82, y: 1.13, z: 22 }
  assert.equal(firstContact(clear, clear, moving, .005), null)
  assert.equal(firstContact(wrist, wrist, sweepBodies([], after), .005), null)
  const hit = firstContact(wrist, wrist, moving, .005)
  assert(hit && hit.u > .25 && hit.u < .5)
  assert.equal(hit.obstacle.limb, 'ElbowL')
  assert(hit.obstacle.dx > .34 && hit.obstacle.dx < .4)
  const halfway = sweepBodies(before, after, 2)
  const end = sweepBodies(halfway, after)
  assert.equal(halfway[0].hx, 0)
  assert.equal(end[0].hx, after[0].hx)
  assert.equal(end[0].x, after[0].x)
  assert(Math.abs(firstContact(wrist, wrist, halfway, .005).u * .5 - hit.u) < .00001)
})
