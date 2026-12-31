import assert from 'node:assert/strict'
import test from 'node:test'
import { beadLife, cascadeFlow, rate, rows, trajectory } from '../src/cascade.js'
import { fallsObstacles, firstContact, sprayApproach, sweepBodies } from '../src/cascade-contact.js'
import { showDrop } from '../src/cascade-packet.js'
import { sprayHitsRock } from '../src/falls-rock.js'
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

test('jet and film strikes follow the falling stone at contact and eject spray outwards', () => {
  const f = cascadeFlow(413993)
  f.enableFluid()
  const height = tick => 1.85 - .1 * tick
  let jets = 0, films = 0, spray = 0
  for (let i = 0; i <= 11; i++) {
    f.advance(i, flat, ignore, [{ ...rock, y: height(i) }])
    for (const e of f.strikes) {
      if (e.i !== i || !e.obstacle) continue
      const tick = e.t * rate
      assert(tick >= i - 1 - 1e-9 && tick <= i + 1e-9)
      // At the recorded time the parcel centre must be on the same
      // radial line as the normal, including its finite contact radius.
      const x = e.x - rock.x, y = e.y - height(tick), z = e.z - rock.z
      const d = Math.hypot(x, y, z)
      assert(Math.hypot(x - e.nx * d, y - e.ny * d, z - e.nz * d) < 1e-7)
      if (e.secondary) assert(Math.abs(d - rock.rx - .006) < 1e-7)
      else assert(d > rock.rx && d <= rock.rx + .042 + 1e-7)
      if (tick > i - 1 + 1e-6 && tick < i - 1e-6) {
        if (e.secondary) films++
        else jets++
      }
      for (const s of f.events) {
        // Several parcels may hit at the same instant. Match the
        // launch point 14 mm outside this strike along its own normal.
        if (s.t !== e.t || Math.hypot(s.x - e.x - .014 * e.nx,
          s.y - e.y - .014 * e.ny, s.z - e.z - .014 * e.nz) > 1e-7) continue
        assert(s.vx * e.nx + s.vy * e.ny + s.vz * e.nz > 0, 'spray travels into the stone')
        spray++
      }
    }
  }
  assert(jets && films && spray, 'exercise both paths between ticks and their spray')
})

test('a sharp turn transfers bounded speed to spray without suppressing the impact', () => {
  const f = cascadeFlow(413993)
  f.enableFluid()
  // Reproduce a 30 cm wrist sweep in one tick. The pose is a kinematic
  // obstacle, not a sustained 18 m/s jet across the clearing.
  const { x, y } = rock
  const arm = z => fallsObstacles({}, [{ from: { name: 'forearm' }, radius: .068,
    a: { x, y: y - .09, z }, b: { x, y: y + .09, z } }])
  f.advance(0, flat, ignore, arm(21.82))
  f.advance(1, flat, ignore, arm(22.12))
  const times = new Set(f.strikes.filter(s => s.obstacle?.limb && s.speed > 15).map(s => s.t))
  const spray = f.events.filter(e => times.has(e.t))
  assert(spray.length && f.crowns.some(c => times.has(c.t)))
  const peak = Math.max(...spray.map(e => Math.hypot(e.vx, e.vy, e.vz)))
  assert(peak > 3 && peak < 7, 'keep an energetic splash without the pose spike')
})

test('the transfer limit preserves incoming jets, ordinary motion and thrown stones', () => {
  const body = { limb: 'forearm', dx: 2 / rate, dy: 0, dz: 0 }
  const hit = { obstacle: body, nx: 1, ny: 0, nz: 0 }
  assert.equal(sprayApproach(hit, 4, rate), 4)
  assert.equal(sprayApproach(hit, 8, rate), 6)
  assert.equal(sprayApproach({ ...hit, nx: -1 }, 8, rate), 8)
  assert.equal(sprayApproach({ ...hit, obstacle: rock }, 13, rate), 13)
  assert.equal(sprayApproach(undefined, 8, rate), 8)
})

test('shed mesh drops stay retired after striking a ledge or the moving pool', () => {
  const image = { width: 516, height: creekRows, data: new Uint8Array(516 * creekRows * 4) }
  const creek = creekWater({ image, userData: {} }, 413993)
  creek.cascade.enableFluid()
  const landed = new Set()
  let ledge = 0, water = 0, flying = 0, between = 0
  for (let i = 0; i <= 64; i++) {
    const t = i / rate
    creek.advance(t, pool)
    const frame = (i + .8) / rate
    const { events, beads } = creek.cascade
    const eligible = e => beadLife(frame, e, creek.cascade) !== undefined
    assert.deepEqual(beads.filter(eligible), events.filter(eligible))
    for (const e of events) {
      const age = t - e.t
      if (e.remaining === undefined || !showDrop(e.t, e.r)) continue
      if (beadLife(frame, e) !== undefined) {
        const dt = frame - e.t, x = e.x + e.vx * dt, z = e.z + e.vz * dt
        const y = e.y + dt * (e.vy - 4.905 * dt)
        if (sprayHitsRock(x, y, z) || y <= creek.level(x, z, falls.y)) {
          assert.equal(beadLife(frame, e, creek.cascade), undefined)
          between++
        }
      }
      if (age <= 0) continue
      const x = e.x + e.vx * age, y = e.y + age * (e.vy - 4.905 * age), z = e.z + e.vz * age
      if (!landed.has(e)) {
        if (sprayHitsRock(x, y, z)) ledge++
        else if (y <= creek.level(x, z, falls.y)) water++
        else {
          if (beadLife(t, e) !== undefined) flying++
          continue
        }
        landed.add(e)
      }
      assert.equal(beadLife(t, e), undefined, 'a landed drop can emerge beyond a ledge')
    }
  }
  assert(ledge && water && flying && between, 'exercise fractional draws, flight and both receivers')
  creek.reset()
  assert.equal(creek.cascade.beads.length, 0)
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
