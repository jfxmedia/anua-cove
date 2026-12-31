import assert from 'node:assert/strict'
import test from 'node:test'
import { cascadeFlow, rate, rows, strands, trajectory } from '../src/cascade.js'
import { creekWater, creekRows } from '../src/creek-water.js'
import { receiver } from '../src/cascade-contact.js'
import { ledgeHeight } from '../src/falls-rock.js'
import { discharge, falls, pool, landing } from '../src/jungle-creek.js'

const flat = () => falls.y
const ignore = () => {}

test('pressure against a high fracture redirects water along the face', () => {
  const x = 15.063, z = 22.544
  const from = { x, z, y: ledgeHeight(0, x, z) + .03 }
  const s = { ...from, z: z + .014, vx: -1, vy: -.1, vz: .84, stage: 0, run: true }
  assert(ledgeHeight(0, s.x, s.z) - from.y > .2)
  receiver(s, flat, from)
  assert.equal(s.y, from.y)
  assert.equal(s.vz, 0)
  assert.equal(s.vx, -1)
})

function coupled() {
  const flow = cascadeFlow(413993)
  flow.enableFluid()
  flow.advance(0, flat, ignore)
  return flow
}

test('the airborne pressure curtain predicts the next isolated tick without moving wet shelves', () => {
  const flow = coupled(), p = flow.row(0)[0], dt = 1 / rate
  Object.assign(p.live, { x: 13, y: 1.42, z: falls.z, vx: -1, vy: -2, vz: .6, stage: 2 })
  p.stage = 2
  const start = { ...p.live }
  const mid = trajectory({}, p, dt / 2), end = trajectory({}, p, dt)
  assert.equal(mid.y, start.y + dt / 2 * (start.vy - 9.81 * dt / 4))
  assert.equal(mid.vy, start.vy - 9.81 * dt / 2)
  assert.deepEqual(p.live, start)
  for (const supported of [{ stage: 1, run: true }, { stage: 3, run: false }]) {
    const q = { stage: supported.stage, live: { ...start, run: supported.run } }
    const pose = trajectory({}, q, dt)
    assert.equal(pose.vy, start.vy)
    assert.equal(pose.y, start.y + dt * start.vy)
  }
  flow.advance(1, flat, ignore)
  for (const k of ['x', 'y', 'z', 'vy']) assert(Math.abs(end[k] - p.live[k]) < 1e-12, k)
})

test('a pressure jet delivers motion at the pool crossing, not the end of the tick', () => {
  const flow = coupled(), p = flow.row(0)[0]
  // Keep this jet clear of the pressure neighbours so the incoming
  // velocity is known. The pool slopes away along both components.
  const launch = { x: 13, y: .51, z: falls.z, vx: -1, vy: -2, vz: .6, stage: 2 }
  Object.assign(p.live, launch)
  Object.assign(p, { stage: 2, volume: .001, rough: 1 })
  const level = (x, z) => falls.y + .003 + .12 * (x - launch.x) - .05 * (z - launch.z)
  const impulses = []
  flow.advance(1, level, (x, z, momentum, rough, air, mx, mz, volume) => {
    if (volume === p.volume) impulses.push({ x, z, momentum })
  })
  const strikes = flow.strikes.filter(e => e.volume === p.volume)
  assert.equal(strikes.length, 1)
  const { t, x, y, z, vy } = strikes[0]
  assert(t > 0 && t < 1 / rate)
  assert.equal(y, level(x, z))
  assert(Math.abs(x - launch.x - t * launch.vx) < 1e-10)
  assert(Math.abs(z - launch.z - t * launch.vz) < 1e-10)
  assert(Math.abs(y - launch.y - t * (launch.vy - 4.905 * t)) < 1e-10)
  assert(Math.abs(vy - launch.vy + 9.81 * t) < 1e-10)
  assert.deepEqual(impulses, [{ x, z, momentum: -p.volume * vy }])
  assert(flow.events.some(e => e.t === t && e.x === x && e.z === z && e.y === y + .014))
})

test('a jet can hit an exposed rock but not a rock beyond its first contact with water', () => {
  for (const [y, height] of [[.469, .51], [.483, .51], [.469, .499]]) {
    const flow = coupled(), p = flow.row(0)[0]
    const stone = { id: 'rock', x: 13, y, z: falls.z, rx: .008, ry: .008, rz: .008 }
    Object.assign(p.live, { x: stone.x, y: height, z: stone.z, vx: 0, vy: -2, vz: 0, stage: 2 })
    Object.assign(p, { stage: 2, volume: .001, radius: .014 })
    flow.advance(1, flat, ignore, [stone])
    const hits = flow.strikes.filter(e => e.volume === p.volume)
    assert.equal(hits.length, 1)
    assert.equal(!!hits[0].obstacle, y + stone.ry + p.radius > falls.y)
    if (height <= falls.y) assert.equal(hits[0].t, 0)
  }
})

test('a rising jet leaves the surface without a splash and lands once on its return', () => {
  const flow = coupled()
  const layer = flow.row(0)
  // The last jet stays covered for a full tick before emerging.
  const depths = [0, .001, .007]
  for (const [j, depth] of depths.entries()) {
    const p = layer[j]
    Object.assign(p.live, { x: 13, y: falls.y - depth, z: falls.z + j * .4, vx: 0, vy: .4, vz: 0, stage: 2 })
    Object.assign(p, { stage: 2, volume: .001 })
  }
  const strikes = () => flow.strikes.filter(e => e.volume === .001)
  flow.advance(1, flat, ignore)
  assert.equal(strikes().length, 0)
  for (let i = 2; i <= 7; i++) flow.advance(i, flat, ignore)
  assert.equal(strikes().length, depths.length)
  for (const e of strikes()) {
    const depth = depths[Math.round((e.z - falls.z) / .4)]
    const speed = Math.sqrt(.4 ** 2 - 2 * 9.81 * depth)
    assert(Math.abs(e.vy + speed) < 1e-10)
    assert(Math.abs(e.t - (.4 + speed) / 9.81) < 1e-10)
  }
})

test('a lateral impulse changes a neighboring falling parcel before either reaches the rock', () => {
  const still = coupled(), pushed = coupled()
  const middle = Math.floor(strands / 2)
  const neighbor = flow => flow.row(0)[middle + 1].live
  assert.equal(neighbor(pushed).vz, neighbor(still).vz)
  pushed.row(0)[middle].live.vz += .6
  for (const flow of [still, pushed]) flow.advance(1, flat, ignore)
  assert(Math.abs(neighbor(pushed).vz - neighbor(still).vz) > 1e-7)
})

function storage(flow) {
  let volume = 0
  for (let k = 0; k < rows; k++) {
    for (const p of flow.row(flow.tick - k)) if (p.stage < 3) volume += p.volume
  }
  for (const groove of flow.film.channels) {
    volume += groove.pending
    for (const p of groove.points) volume += p.volume
  }
  return volume
}

test('a stone diverts coupled flow and the moving pool receives each arrival once', () => {
  const stone = { id: 'stone', x: 14.405, y: 1.247, z: 21.967, rx: .15, ry: .15, rz: .15 }
  const clear = coupled(), diverted = coupled()
  let stored = storage(diverted), contacts = 0, wake = 0, left = 0, right = 0
  for (let i = 1; i <= 2 * rows; i++) {
    const blocked = i >= 5 && i <= rate * 1.5
    const level = () => falls.y + .012 * Math.sin(i / 9)
    const arrivals = []
    clear.advance(i, level, ignore)
    diverted.advance(i, level, (x, z, impulse, rough, air, mx, mz) => {
      assert(impulse > 0 && Number.isFinite(x + z + impulse + rough + air + mx + mz))
      arrivals.push([x, z, impulse, mx, mz])
    }, blocked ? [stone] : [])
    let out = 0, middle = 0
    const hits = []
    for (const hit of diverted.strikes) {
      if (hit.i !== i) continue
      if (hit.obstacle) {
        assert(blocked)
        contacts++
      } else if (hit.stage === 2) {
        assert.equal(hit.y, level())
        const { x, z, volume, vx, vy, vz } = hit
        hits.push([x, z, -volume * vy, volume * vx, volume * vz])
        out += hit.volume
        if (hit.z < stone.z - .1) left += hit.volume
        else if (hit.z > stone.z + .1) right += hit.volume
        else middle += hit.volume
      }
    }
    assert.deepEqual(arrivals, hits)
    // Water redirected onto a ledge can take longer to reach the pool.
    const next = storage(diverted)
    assert(Math.abs(next - stored + out - discharge / rate) < 1e-8, 'water balance at tick ' + i)
    stored = next
    for (const hit of clear.strikes) {
      if (hit.i === i && !hit.obstacle && hit.stage === 2 && Math.abs(hit.z - stone.z) <= .1)
        middle -= hit.volume
    }
    if (blocked) wake += Math.abs(middle)
  }
  assert(contacts > 0 && left > 0 && right > 0)
  assert(wake > discharge / rate, 'the obstruction changes where water lands')
})

test('late pressure cannot leak across catch-up, resets or a replay of the same tick', async () => {
  const deferred = []
  let disposed = false
  const flow = cascadeFlow()
  flow.enableFluid({
    submit(pressure, water, intermediate, current) {
      const job = Promise.withResolvers()
      deferred.push({ ...job, current, data: pressure.solve().slice() })
      return job.promise
    },
    dispose() { disposed = true },
  })
  const sample = f => f.row(0).map(p => p.live.vz)
  const reference = coupled()
  reference.advance(1, flat, ignore)
  flow.advance(0, flat, ignore)
  flow.advance(0, flat, ignore)
  assert.equal(deferred.length, 1)
  flow.advance(1, flat, ignore)
  assert.equal(flow.fluid.stats.late, 1)
  assert(!deferred[0].current())
  assert(deferred[1].current())
  assert.deepEqual(sample(flow), sample(reference))
  flow.reset()
  flow.advance(0, flat, ignore)
  assert(!deferred[1].current())
  assert(deferred[2].current())
  deferred[0].resolve(deferred[0].data.fill(1))
  deferred[1].resolve(deferred[1].data.fill(-1))
  await Promise.all([deferred[0].promise, deferred[1].promise])
  flow.advance(1, flat, ignore, [], 2)
  assert.deepEqual(sample(flow), sample(reference))
  assert.equal(flow.fluid.stats.applied, 0)
  assert.equal(deferred.length, 3)
  flow.advance(2, flat, ignore)
  deferred[3].resolve(deferred[3].data)
  await flow.fluid.pending
  flow.advance(3, flat, ignore)
  reference.advance(2, flat, ignore)
  reference.advance(3, flat, ignore)
  assert.deepEqual(sample(flow), sample(reference))
  assert.equal(flow.fluid.stats.applied, 1)
  flow.fluid.dispose()
  assert(disposed)
})

test('the same pressure and pool wake reach 30 and 60 Hz displays, including after a seek', () => {
  function field() {
    const image = { width: 516, height: creekRows, data: new Uint8Array(516 * creekRows * 4) }
    const creek = creekWater({ image }, 12345)
    creek.cascade.enableFluid()
    return { creek, image }
  }
  const a = field(), b = field()
  a.creek.advance(11, pool)
  let peak = 0, air = 0
  for (let i = 0; i <= rate; i++) {
    a.creek.advance(i / rate, pool)
    if (i % 2) continue
    b.creek.advance(i / rate, pool)
    peak = Math.max(peak, Math.abs(a.creek.level(landing, falls.z, falls.y) - falls.y))
    air = Math.max(air, a.creek.boil(landing, falls.z))
    assert.equal(a.creek.cascade.tick, b.creek.cascade.tick)
    assert.deepEqual(a.image.data, b.image.data)
  }
  assert(peak > .001 && air > .1)
})

function poolWithDriver(driver) {
  const image = { width: 516, height: creekRows, data: new Uint8Array(516 * creekRows * 4) }
  const field = creekWater({ image }, 12345)
  field.cascade.enableFluid(driver)
  return { field, image }
}

test('two GPU ticks use the same swept obstacle and publish the same full-resolution pool', async () => {
  let between = 0
  const { field, image } = poolWithDriver({
    submit(p, water, intermediate) {
      assert(water.count > 0)
      if (intermediate) between++
      return Promise.resolve(p.solve().slice())
    },
  })
  const ref = poolWithDriver()
  const stone = { id: 'stone', x: 14.405, y: 1.247, z: 21.83, radius: .15 }
  const player = { ...pool, lodgedStone: stone }
  for (let i = 0; i < 8; i++) {
    stone.z += .03
    const t = i / 30
    ref.field.advance(t, player)
    const done = field.advance(t, player, true)
    if (i) {
      assert.equal(field.cascade.tick, 2 * i - 1)
      assert.equal(await done, true)
    }
    await field.cascade.fluid.pending
    assert.equal(field.cascade.tick, 2 * i)
    assert.deepEqual(image.data, ref.image.data)
    assert.deepEqual(field.cascade.strikes, ref.field.cascade.strikes)
  }
  assert.equal(between, 7)
  assert.equal(field.cascade.fluid.stats.applied, 14)
})

test('busy GPU slots independently skip pool submissions without losing pressure or strikes', async () => {
  let busy = true
  const sent = []
  const { field, image } = poolWithDriver({
    available(intermediate) { return intermediate !== busy },
    submit(p, water, intermediate) {
      sent.push(intermediate)
      return Promise.resolve(p.solve().slice())
    },
  })
  const ref = poolWithDriver()
  for (let i = 0; i < 4; i++) {
    busy = i < 2
    ref.field.advance(i / 30, pool)
    await field.advance(i / 30, pool, true)
    await field.cascade.fluid.pending
    assert.deepEqual(image.data, ref.image.data)
    assert.deepEqual(field.cascade.strikes, ref.field.cascade.strikes)
  }
  assert.deepEqual(sent, [false, false, true, true])
})

test('a stalled intermediate readback can expire, be flushed or be cancelled on a seek', async () => {
  const waits = []
  const { field, image } = poolWithDriver({
    submit(p, water, intermediate) {
      if (!intermediate) return Promise.resolve(p.solve().slice())
      const job = Promise.withResolvers()
      waits.push(job)
      return job.promise
    },
  })
  const ref = poolWithDriver()
  for (let i = 0; i < 5; i++) {
    ref.field.advance(i / 30, pool)
    const done = field.advance(i / 30, pool, true)
    const budget = field.cascade.fluid.waitMs
    assert(budget === 1 || budget === 2, 'limit the wait before a full local solve')
    if (i === 2) field.flush()
    if (i === 4) assert.equal(done, undefined, 'repeated misses back off without losing a step')
    else if (i) assert.equal(await done, true)
    await field.cascade.fluid.pending
    assert.deepEqual(image.data, ref.image.data)
  }
  assert.equal(field.cascade.fluid.stats.late, 3)
  field.reset()
  field.advance(0, pool)
  await field.cascade.fluid.pending
  const invalid = field.advance(1 / 30, pool, true)
  field.reset()
  assert.equal(await invalid, false)
  assert.equal(waits.length, 4)
  for (const wait of waits) wait.resolve(new Float32Array(0))
  await Promise.all(waits.map(wait => wait.promise))
  assert.equal(field.cascade.tick, undefined)
  field.advance(0, pool)
  ref.field.advance(0, pool)
  assert.deepEqual(image.data, ref.image.data)
})
