import assert from 'node:assert/strict'
import test from 'node:test'
import { Scene, SphereGeometry } from 'three'
import { waterfall } from '../src/waterfall.js'
import { cascadeFoam } from '../src/cascade-foam.js'
import { cascadeFlow, rate } from '../src/cascade.js'
import { fallsObstacles, firstContact, sweepBodies } from '../src/cascade-contact.js'
import { motionTag } from '../gpu/motion-inputs.js'
import { land, rng } from '../src/coast.js'
import { creekRows, creekWater } from '../src/creek-water.js'
import { ledgeFront, ledgeWall, ledgeHeight } from '../src/falls-rock.js'
import { falls, landing, pool } from '../src/jungle-creek.js'
import { compile } from '../tools/gpu-shaders.mjs'

function run(stride) {
  const image = { width: 516, height: creekRows, data: new Uint8Array(516 * creekRows * 4) }
  const creek = creekWater({ image, userData: { updateRects: new Map() } })
  const foam = cascadeFoam(new Scene(), new Scene(), {}, creek)
  for (let i = 0; i <= 3 * rate; i += stride) {
    creek.advance(i / rate, pool)
    foam.step(i / rate, pool, true)
  }
  return { creek, ...foam }
}

function sameFoam(reference, batched) {
  assert.deepEqual(batched.stats, reference.stats)
  for (const key of ['surface', 'suds', 'bubbles']) {
    const a = reference[key].geometry, b = batched[key].geometry
    assert.equal(a.instanceCount, b.instanceCount)
    for (const field of key === 'surface' ? ['parcel', 'shape', 'span'] : ['parcel', 'shape']) {
      const n = 4 * a.instanceCount
      assert.deepEqual(b.attributes[field].array.subarray(0, n), a.attributes[field].array.subarray(0, n))
    }
  }
}

test('live jets leave foam on both faces, push it below the moving pool and release bubbles', () => {
  const { creek, stats, surface, bubbles, suds, fine: micro } = run(1)
  assert(stats.attached > 0 && stats.dives > stats.returns && stats.returns > 0)
  assert.equal(surface.geometry.instanceCount, stats.surface)
  assert(stats.entrained > 0 && stats.surfaced > 0)
  assert.equal(bubbles.geometry.instanceCount, 4 * stats.submerged + stats.entrained)
  assert(micro.visible && micro.geometry.instanceCount === bubbles.geometry.instanceCount)
  for (const field of ['parcel', 'shape']) assert.equal(micro.geometry.attributes[field], bubbles.geometry.attributes[field])
  for (let i = 0; i < micro.geometry.instanceCount; i++)
    assert.equal(micro.geometry.attributes.shape.getW(i) > 0, i >= 4 * stats.submerged)
  const { parcel: a, shape, span } = surface.geometry.attributes
  const faces = [0, 0]
  let emitted = 0, downstream = 0
  for (let j = 0; j < surface.geometry.instanceCount; j++) {
    const x = a.getX(j), y = a.getY(j), z = a.getZ(j)
    assert(Number.isFinite(x + y + z))
    const length = Math.hypot(shape.getX(j), shape.getY(j), shape.getZ(j))
    const width = Math.hypot(span.getX(j), span.getY(j), span.getZ(j))
    const dot = shape.getX(j) * span.getX(j) + shape.getY(j) * span.getY(j) + shape.getZ(j) * span.getZ(j)
    assert(length > 1.5 * width && width > 0)
    assert(Math.abs(dot) < .00001 * length * width)
    assert(span.getW(j) > 0 && span.getW(j) <= 1)
    const level = creek.level(x, z, falls.y)
    if (y > level + 1e-5) {
      const stage = y > 1.4 ? 0 : 1
      const attached = Math.abs(x - ledgeWall(stage, y, z)) < .012
      if (y <= .7) assert(attached, 'low patches should touch the rock down to the waterline')
      if (attached) faces[stage]++
    } else {
      assert(Math.abs(y - level) < 1e-5)
      if (x < landing - .4) downstream++
      else emitted++
    }
  }
  assert(faces.every(n => n > 0) && emitted > 0 && downstream > 0)
  const b = bubbles.geometry.attributes.parcel
  let depth = 0
  for (let j = 0; j < bubbles.geometry.instanceCount; j++) {
    const x = b.getX(j), y = b.getY(j), z = b.getZ(j)
    const h = creek.level(x, z, falls.y) - y
    assert(h > 0 && y > land(x, z))
    if (j < 4 * stats.submerged) depth = Math.max(depth, h)
    else assert(h + b.getW(j) <= creek.level(x, z, falls.y) - creek.poolBed(x, z))
  }
  assert(depth > .05 && depth < .28)

  // Pool caps follow the moving water. Caps on the falling side stay
  // with the bowed patch, including where it turns onto a vertical wall.
  const g = suds.geometry, { parcel, shape: cap } = g.attributes
  let high = 0, fine = 0, ledge = 0, wall = 0
  for (let j = 0; j < g.instanceCount; j++) {
    const length = Math.hypot(cap.getX(j), cap.getY(j), cap.getZ(j))
    assert(Math.abs(length - 1) < 1e-6)
    if (cap.getW(j) < 0) {
      assert(parcel.getW(j) > 0 && parcel.getW(j) <= .00901 && cap.getW(j) >= -1)
      if (cap.getX(j) < -.6) wall++
      ledge++
      let seated = false
      for (let i = 0; i < stats.surface; i++) {
        if (shape.getW(i) < 0) continue
        const gap = Math.hypot(parcel.getX(j) - a.getX(i), parcel.getY(j) - a.getY(i), parcel.getZ(j) - a.getZ(i))
        if (gap < .78 * a.getW(i)) { seated = true; break }
      }
      assert(seated)
      continue
    }
    const y = creek.level(parcel.getX(j), parcel.getZ(j), falls.y)
    assert(Math.abs(parcel.getY(j) - y) < .00001)
    assert(cap.getY(j) > 0)
    const radius = parcel.getW(j), rise = cap.getW(j) * radius
    assert(0 < rise && rise <= radius && radius < .02)
    if (rise > .006) high++
    if (radius < .005) fine++
  }
  assert(ledge > 0 && wall > 0 && ledge <= 7 * (stats.surface - emitted - downstream))
  assert(g.instanceCount - ledge > emitted + downstream)
  assert(g.instanceCount - ledge - stats.surfaced <= 7 * (emitted + downstream))
  assert(high > 0 && fine > 0)

  const slower = run(2)
  slower.step(3, pool, true)
  sameFoam({ stats, surface, bubbles, suds }, slower)
})

test('a rock in the boil displaces foam at each water level, not just the final level of a hitch', async () => {
  const player = { ...pool, lodgedStone: { id: 'rock', x: landing, y: falls.y, z: falls.z - .033, radius: .15 } }
  function setup(driver) {
    const image = { width: 516, height: creekRows, data: new Uint8Array(516 * creekRows * 4) }
    const creek = creekWater({ image, userData: { updateRects: new Map() } }, 413993)
    creek.cascade.enableFluid(driver)
    const foam = cascadeFoam(new Scene(), new Scene(), {}, creek)
    return {
      foam,
      async draw(tick) {
        const time = tick / rate
        const parcel = foam.surface.geometry.attributes.parcel
        const version = parcel.version
        await creek.advance(time, player, !!driver)
        assert.equal(parcel.version, version, 'intermediate contacts do not upload geometry')
        foam.step(time, player, true)
        await creek.cascade.fluid.pending
      },
    }
  }
  let splits = 0
  const steady = setup(), variable = setup({
    submit(pressure, _, intermediate) {
      if (intermediate) splits++
      return Promise.resolve(pressure.solve().slice())
    },
  })
  let tick = 0
  for (const end of [0, 2, 4, 6, 9, 14, 25, 26, 28, 38]) {
    for (; tick <= end; tick++) await steady.draw(tick)
    await variable.draw(end)
    sameFoam(steady.foam, variable.foam)
  }
  assert(splits > 0)
})

test('paused flyovers and dormant dives never subscribe foam to a live water step', () => {
  const image = { width: 516, height: creekRows, data: new Uint8Array(516 * creekRows * 4) }
  const creek = creekWater({ image, userData: { updateRects: new Map() } })
  const foam = cascadeFoam(new Scene(), new Scene(), {}, creek)
  const sheet = waterfall(new Scene(), {}, creek.cascade)
  const dive = { x: 0, z: 0, y: -4, diving: true }
  function draw(tick, player, enabled = true) {
    creek.advance(tick / rate, player)
    foam.step(tick / rate, player, enabled)
    return creek.foamSteps.size
  }
  assert.equal(draw(0, pool), 1)
  assert.equal(draw(2, dive), 0)
  sheet.inspect(2 / rate, pool, true, foam, dive)
  assert(foam.surface.visible)
  assert.equal(creek.cascade.tick, undefined)
  assert.equal(creek.foamSteps.size, 0)
  assert.equal(draw(2, pool), 1)
  assert.equal(draw(3, pool, false), 0)
  assert.equal(draw(4, pool), 1)
  creek.reset()
  assert.equal(creek.foamSteps.size, 0)
  assert.equal(draw(4, pool), 1)
  foam.reset()
  assert.equal(creek.foamSteps.size, 0)
})

test('slow frames retain every jet strike and live patch through eleven water ticks', () => {
  // Hold the waterline fixed to isolate strike timing from pool motion.
  const cascade = cascadeFlow(), level = () => falls.y
  const create = () => cascadeFoam(new Scene(), new Scene(), {}, { cascade, level })
  const reference = create(), batched = create()
  let tick = 0
  for (const end of [0, 11, 21, 32, 41]) {
    for (; tick <= end; tick++) {
      cascade.advance(tick, level, () => {})
      reference.step(tick / rate, pool, true)
    }
    batched.step(end / rate, pool, true)
    assert(reference.stats.surface > 0)
    sameFoam(reference, batched)
  }
})

test('a single pool strike raises staggered domes that burst while the film drifts', () => {
  const hit = { i: 0, stage: 2, x: landing, y: falls.y, z: falls.z, vx: -1, vy: -3, vz: 0, volume: .002, rough: 1 }
  const flow = { tick: 0, strikes: [hit] }
  const { step, suds, surface } = cascadeFoam(new Scene(), new Scene(), {}, { level: () => falls.y })
  const g = suds.geometry, { position, shape } = g.attributes
  let top = 0, base = 0
  for (let i = 0; i < position.count; i++) {
    const h = position.getY(i)
    assert(h >= 0)
    if (h === 1) top++
    if (h < .00001) base++
  }
  assert(top && base)
  const counts = new Set()
  let initial, peak = 0
  for (; flow.tick <= rate * 1.23; flow.tick++) {
    step(flow.tick / rate, pool, true, flow)
    counts.add(g.instanceCount)
    if (!flow.tick) initial = shape.getW(0)
    if (suds.visible) peak = Math.max(peak, shape.getW(0))
    const version = shape.version
    step(flow.tick / rate, pool, true, flow)
    assert.equal(shape.version, version)
  }
  assert(peak > initial && counts.size > 3)
  assert(!suds.visible && surface.visible)
})

test('drifting caps gather against the wet wall without jumping into the rock at a fracture', () => {
  // Exaggerate the ripple to force the bounded correction to its last pass.
  const level = (x, z) => falls.y + .086 * Math.sin(46 * x + 8 * z)
  const { step, reset, suds, surface } = cascadeFoam(new Scene(), new Scene(), {}, { level })
  const support = {}, { parcel } = suds.geometry.attributes, film = surface.geometry.attributes.parcel
  let caps = 0, touches = 0
  for (let i = 0; i < 20; i++) {
    const z = falls.z - .55 + .06 * i, x = ledgeWall(1, falls.y, z) - .021
    const hit = { i: 0, stage: 2, x, y: falls.y, z, vx: -.15, vy: -3, vz: 0, volume: .002, rough: 1 }
    const flow = { tick: 0, strikes: [hit] }
    reset()
    for (; flow.tick <= 20; flow.tick++) {
      step(flow.tick / rate, pool, true, flow)
      for (let j = 0; j < suds.geometry.instanceCount; j++) {
        const u = parcel.getX(j), y = parcel.getY(j), v = parcel.getZ(j)
        assert(Math.abs(y - level(u, v)) < .00001)
        assert(Math.abs(u - film.getX(0)) <= 1.3 * film.getW(0) + .00001)
        const gap = ledgeWall(1, y, v, support) - u
        if (support.block) {
          assert(gap >= -.00001)
          if (gap <= parcel.getW(j)) touches++
        }
        caps++
      }
    }
  }
  assert(caps > 2400 && touches > 250, String([caps,touches]))
})

test('pool caps wrap around an entering stone and a wading limb at the actual ripple height', () => {
  const level = (x, z) => falls.y + .012 * Math.sin(16 * x + 6 * z)
  const { step, reset, suds } = cascadeFoam(new Scene(), new Scene(), {}, { level })
  for (const limb of [false, true]) {
    reset()
    const z = falls.z, y = falls.y, radius = .085
    const body = (x) => limb ? fallsObstacles({}, [{ from: { name: 'shin' }, radius,
      a: { x, y: y - .15, z }, b: { x, y: y + .2, z },
    }]) : fallsObstacles({ lodgedStone: { id: 'rock', x, y, z, radius } })
    const hit = { i: 0, stage: 2, x: landing, y, z: z - .085, vx: -.15, vy: -3, vz: 0, volume: .002, rough: 1 }
    const flow = { tick: 0, strikes: [hit] }
    let caps = 0, touches = 0
    for (; flow.tick <= 30; flow.tick++) {
      const x = landing - .14 + flow.tick * .01
      flow.obstacles = sweepBodies(body(x - .01), body(x))
      step(flow.tick / rate, pool, true, flow)
      const { parcel } = suds.geometry.attributes
      for (let i = 0; i < suds.geometry.instanceCount; i++) {
        const u = parcel.getX(i), h = parcel.getY(i), v = parcel.getZ(i)
        const gap = Math.hypot(u - x, limb ? 0 : h - y, v - z) - radius
        assert(Math.abs(h - level(u, v)) < .00001)
        assert(gap >= -.00001)
        if (gap < parcel.getW(i)) touches++
        caps++
      }
    }
    assert(caps > 185 && touches > 40)
  }
})

test('a drifting pool film follows the ripple slope and drains before its footprint collapses', () => {
  const hit = { i: 0, stage: 2, x: landing, y: falls.y, z: falls.z, vx: -4, vy: -3, vz: 1, volume: .002, rough: 1 }
  const cascade = { tick: 0, strikes: [hit] }
  const level = (x, z) => falls.y + .05 * (x - landing) - .03 * (z - falls.z)
  const { surface, step } = cascadeFoam(new Scene(), new Scene(), {}, { cascade, level })
  const { parcel, shape, span } = surface.geometry.attributes
  let previous = 1, start, x, z
  for (let tick = 0; tick <= rate; tick++) {
    cascade.tick = tick
    step(tick / rate, pool, true)
    assert.equal(surface.geometry.instanceCount, 1)
    const wet = span.getW(0)
    assert(wet > 0 && wet < previous)
    previous = wet
    if (tick === 4) start = wet
    for (const axis of [shape, span]) {
      const slope = .05 * axis.getX(0) - .03 * axis.getZ(0)
      assert(Math.abs(axis.getY(0) - slope) < 1e-6)
    }
    if (tick) assert((parcel.getX(0) - x) * shape.getX(0) + (parcel.getZ(0) - z) * shape.getZ(0) > 0)
    x = parcel.getX(0)
    z = parcel.getZ(0)
  }
  assert(previous < .5 * start && parcel.getW(0) > .01)
})

test('one shelf strike gathers extra caps at the lip and loses them individually as it drains', () => {
  for (const stage of [0, 1]) {
    function replay(offset) {
      const z = 21.95, x = ledgeFront(stage, z) + offset
      const hit = { stage, i: 0, x, y: ledgeHeight(stage, x, z), z,
        volume: .01, rough: .8, speed: 3, vx: -.54, vy: -3, vz: 0 }
      const cascade = { tick: 0, strikes: [hit] }
      const foam = cascadeFoam(new Scene(), new Scene(), {}, { cascade, level: () => falls.y })
      const counts = []
      for (let i = 0; i <= 2 * rate; i++) {
        cascade.tick = i
        foam.step(i / rate, pool, true)
        counts.push(foam.suds.geometry.instanceCount)
      }
      return counts
    }
    const lip = replay(.018), inland = replay(.22)
    const peak = Math.max(...lip)
    assert(peak > 3 && peak <= 7)
    assert(Math.max(...inland.slice(0, 9)) <= 3)
    assert(lip.slice(lip.indexOf(peak)).some(n => n > 0 && n < peak))
    assert.equal(lip.at(-1), 0)
  }
})

function returningDrops(hit) {
  const drop = {
    i: 0, secondary: true, volume: .00003, rough: 1, speed: 2.8, vx: -.54, vy: -3, vz: 0, ...hit,
  }
  const cascade = { tick: 0, strikes: new Array(100).fill(drop) }
  const { step, stats, surface } = cascadeFoam(new Scene(), new Scene(), {}, {
    cascade, level: () => falls.y,
  })
  for (let i = 0; i <= 12; i++) {
    cascade.tick = i
    step(i / rate, pool, true)
  }
  assert.equal(stats.dives, 0)
  return { stats, ...surface.geometry.attributes }
}

test('returning drops follow opposing cross slopes and graze without churning up the film', () => {
  const z = 21.95
  for (const stage of [0, 1]) {
    const x = ledgeFront(stage, z) + .22, y = ledgeHeight(stage, x, z)
    const hit = { stage, x, y, z }
    assert.equal(returningDrops({ ...hit, speed: .25 }).stats.surface, 0)
    const { stats, parcel } = returningDrops(hit)
    assert(stats.surface > 0 && stats.surface < 50)
    let drift = 0
    for (let i = 0; i < stats.surface; i++) {
      const u = parcel.getX(i), v = parcel.getZ(i)
      const height = parcel.getY(i) - ledgeHeight(stage, u, v)
      assert(u < x && height > 0 && height < .015)
      drift += v - z
    }
    assert((stage ? -drift : drift) / stats.surface > .008)
  }
})

test('fine bubbles drain down the struck face without jumping a half-metre crack', () => {
  const stage = 0, y = 1.2, z = 22.548, x = ledgeWall(stage, y, z)
  assert(ledgeWall(stage, y, z + .01) - x > .4)
  const { stats, parcel, span } = returningDrops({ stage, x, y, z, vz: 1.22, wall: true })
  assert(stats.attached > 0 && stats.attached === stats.surface)
  for (let i = 0; i < stats.surface; i++) {
    const u = parcel.getX(i), h = parcel.getY(i), v = parcel.getZ(i)
    assert(h < y && Math.abs(u - x) < .03 && Math.abs(u - ledgeWall(stage, h, v)) < .003)
    assert(parcel.getW(i) < .022 && span.getW(i) < .32)
  }
})

test('a low wall strike leaves foam on the pool when the draining film reaches it', () => {
  const stage = 1, y = falls.y + .015, z = falls.z, x = ledgeWall(stage, y, z)
  const { stats, parcel } = returningDrops({ stage, x, y, z, wall: true })
  assert(stats.surface > 0)
  for (let i = 0; i < stats.surface; i++) assert.equal(parcel.getY(i), falls.y)
})

test('bounded impact history drains in calm water and resets on cuts or a layer change', () => {
  const cascade = { tick: 0, strikes: [] }
  const { step, reset, stats, surface, bubbles, suds } = cascadeFoam(new Scene(), new Scene(), {}, {
    cascade, level: () => falls.y,
  })
  const hit = { stage: 2, x: landing, y: falls.y, z: falls.z, vx: -1, vy: -3, vz: 0, volume: .002, rough: 1 }
  function burst(tick) {
    cascade.tick = tick
    cascade.strikes = Array.from({ length: 16 }, () => ({ ...hit, i: tick }))
    step(tick / rate, pool, true)
  }
  for (let tick = 0; tick < 60; tick++) burst(tick)
  assert(stats.dives > 0 && stats.submerged > 0)
  assert(stats.surface + stats.submerged <= surface.geometry.attributes.parcel.count)
  cascade.strikes.length = 0
  for (let tick = 60; tick < 210; tick++) {
    cascade.tick = tick
    step(tick / rate, pool, true)
  }
  assert(!surface.visible && !bubbles.visible && !suds.visible)
  burst(3)
  assert(surface.visible && stats.dives === 0)
  // Outgoing pressure alone cannot pull a new patch down after the
  // jet has stopped. Old strikes can remain in the solver's history.
  cascade.tick = 9
  step(9 / rate, pool, true)
  assert.equal(stats.dives, 0)
  step(9 / rate, pool, false)
  assert(!surface.visible && !bubbles.visible && !suds.visible)
  burst(30000)
  assert(surface.visible && suds.visible && !bubbles.visible)
  // Twelve ticks exceeds the longest live interval. A fresh view only
  // seeds the last eight ticks, even when the cascade retains older hits.
  cascade.tick += 12
  cascade.strikes = [{ ...hit, i: cascade.tick - 8 }]
  step(cascade.tick / rate, pool, true)
  assert(!surface.visible && !bubbles.visible && !suds.visible)
  burst(30013)
  assert(surface.visible)
  step(cascade.tick / rate, { x: 0, z: 0 }, true)
  assert.equal(surface.geometry.instanceCount, 0)
  assert.equal(suds.geometry.instanceCount, 0)
  burst(30014)
  reset()
  assert.equal(stats.surface + stats.attached + stats.submerged + stats.dives + stats.returns, 0)
})

test('an inserted rock redirects old foam, accumulates new foam and releases it when removed', () => {
  const rock = { id: 'rock', x: 14.405, y: 1.247, z: 21.967, rx: .15, ry: .15, rz: .15 }
  const cascade = cascadeFlow(), level = () => falls.y
  const { step, surface, stats } = cascadeFoam(new Scene(), new Scene(), {}, { cascade, level })
  let attached = 0
  for (let i = 0; i <= 2 * rate; i++) {
    const blocked = i >= 30 && i < 2 * rate
    cascade.advance(i, level, () => {}, blocked ? [rock] : [])
    step(i / rate, pool, true)
    if (!blocked) assert.equal(stats.clinging, 0)
    else {
      attached += stats.clinging
      const a = surface.geometry.attributes.parcel
      for (let j = 0; j < surface.geometry.instanceCount; j++) {
        const r = Math.hypot(a.getX(j) - rock.x, a.getY(j) - rock.y, a.getZ(j) - rock.z)
        assert(r >= rock.rx - .001)
      }
    }
  }
  assert(attached > 0 && stats.surface > 0)
})

function obstacleStrike(x, y, nx, ny) {
  const rock = { id: 1, x, y, z: falls.z, rx: .15, ry: .125, rz: .2 }
  const hit = {
    i: 0, stage: 2, obstacle: { ...rock }, nx, ny, nz: 0, speed: 3,
    x: x + nx * rock.rx, y: y + ny * rock.ry, z: rock.z,
    vx: -1, vy: -3, vz: .1, volume: .002, rough: 1,
  }
  const cascade = { tick: 0, strikes: [hit], obstacles: [rock] }
  const { step, stats, surface } = cascadeFoam(new Scene(), new Scene(), {}, {
    cascade, level: () => falls.y,
  })
  const a = surface.geometry.attributes.parcel
  function sample(tick) {
    cascade.tick = tick
    step(tick / rate, pool, true)
    assert.equal(stats.surface, 1)
    return { x: a.getX(0), y: a.getY(0), z: a.getZ(0), ...stats }
  }
  return { sample, cascade, rock }
}

test('a wet patch rides the same moving rock, then falls onto a shelf when it is removed', () => {
  const { sample, cascade, rock } = obstacleStrike(14.38, 1.38, 0, 1)
  const first = sample(0)
  assert.equal(first.clinging, 1)
  assert(first.y > rock.y + rock.ry && first.y < rock.y + rock.ry + .015)
  cascade.obstacles = [{ ...rock, z: rock.z + .15 }]
  const second = sample(2)
  assert(Math.abs(second.z - first.z - .15) < .015)
  assert.equal(second.clinging, 1)
  // Replacing the obstacle at another position must not carry this patch.
  cascade.obstacles = [{ ...rock, id: 2 }]
  const loose = sample(3)
  assert.equal(loose.clinging, 0)
  assert(loose.z > rock.z + .15 && loose.y < second.y)
  const next = sample(4), after = sample(5)
  assert(Math.abs((after.y - 2 * next.y + loose.y) * rate ** 2 + 9.81) < .01)
  sample(13)
  const landed = sample(21)
  const top = ledgeHeight(1, landed.x, landed.z)
  assert(landed.y >= top && landed.y <= top + .035)
})

test('foam slides around a stationary stone and only enters the pool after falling clear', () => {
  const { sample, rock } = obstacleStrike(landing, .85, -1, 0)
  const first = sample(0), side = sample(2)
  assert(first.clinging && side.clinging)
  assert(side.x > first.x && side.y < first.y)
  const below = sample(10)
  assert(!below.clinging && below.y < rock.y - rock.ry && below.y > falls.y)
  const landed = sample(18)
  assert.equal(landed.y, falls.y)
  assert.equal(landed.dives, 0)
  assert.equal(landed.attached, 0)
})

test('foam tracks the wet end of an arm and washes away quickly', () => {
  const x = landing, y = .91, z = falls.z + .17, radius = .062
  const body = fallsObstacles({}, [{ from: { name: 'arm' }, radius,
    a: { x, y, z: z - .4 }, b: { x, y, z },
  }])
  const obstacles = sweepBodies(body, body)
  const obstacle = { id: body[0].id, limb: 'arm', x, y, z, rx: radius, ry: radius, rz: radius }
  const hit = { i: 0, stage: 2, x, y: y + radius, z, obstacle, nx: 0, ny: 1, nz: 0,
    speed: 3, vx: 0, vy: -3, vz: 0, volume: .002, rough: 1,
  }
  const cascade = { tick: 0, strikes: [hit], obstacles }
  const { step, stats, surface } = cascadeFoam(new Scene(), new Scene(), {}, { cascade, level: () => falls.y })
  step(0, pool, true)
  assert.equal(stats.clinging, 1)
  const { parcel } = surface.geometry.attributes
  assert(Math.abs(parcel.getZ(0) - z) < .01 && parcel.getY(0) > y + radius)
  assert(parcel.getW(0) < radius / 3)
  for (let i = 1; i <= .4 * rate; i++) {
    cascade.tick = i
    step(i / rate, pool, true)
  }
  assert.equal(stats.surface, 0)
})

test('clinging foam follows a translating forearm and drains downhill when it lifts', () => {
  const x = landing, y = .91, z = falls.z, radius = .062
  function wetArm(speed, tilt, stride, cross = false) {
    function pose(i) {
      const angle = tilt * i
      const end = d => ({ x, y: y + d * Math.sin(angle), z: z + speed * i + d * Math.cos(angle) })
      return fallsObstacles({}, [{ from: { name: 'arm' }, radius, a: end(-.2), b: end(.2) }])
    }
    const obstacle = { id: pose(0)[0].id, limb: 'arm', x, y, z, rx: radius, ry: radius, rz: radius,
      dx: 0, dy: 0, dz: speed }
    const hit = { i: 0, t: -.5 / rate, stage: 2, x, y: y + radius, z: z - speed * .5,
      obstacle, nx: 0, ny: 1, nz: 0, speed: 3, vx: 0, vy: -3, vz: 0, volume: .002, rough: 1 }
    const cascade = { strikes: [hit] }
    const { step, stats, surface } = cascadeFoam(new Scene(), new Scene(), {}, { cascade, level: () => falls.y })
    const { parcel } = surface.geometry.attributes
    let along
    for (let i = 0; i <= 10; i += stride) {
      cascade.tick = i
      cascade.obstacles = sweepBodies(pose(i - 1), pose(i))
      if (cross && i >= 4 && i <= 8) {
        // Another hand can cover the patch but cannot carry it away.
        const wrist = { x: x + .02, y: y + radius, z }
        cascade.obstacles.push(...fallsObstacles({}, [{ from: { name: 'hand' }, radius, a: wrist, b: wrist }]))
      }
      step(i / rate, pool, true)
      assert.equal(stats.clinging, 1)
      const dy = parcel.getY(0) - y, dz = parcel.getZ(0) - z - i * speed
      along = dy * Math.sin(i * tilt) + dz * Math.cos(i * tilt)
      assert(Math.abs(along) < .06, 'a small wet patch cannot skate the length of a forearm')
    }
    return along
  }
  const resting = wetArm(0, 0, 1)
  assert.equal(wetArm(0, 0, 1, true), resting)
  for (const speed of [-.018, .018]) for (const stride of [1, 2])
    assert(Math.abs(wetArm(speed, 0, stride) - resting) < .00001)
  assert(wetArm(0, .11, 1) < 0, 'drains away from the raised wrist')
  assert(wetArm(0, -.11, 1) > resting, 'drains towards the lowered wrist')
})

test('a collapsing limb releases an axial wet patch before reversing through it', () => {
  const x = landing, y = 1, z = falls.z, radius = .0625
  const arm = h => fallsObstacles({}, [{ from: { name: 'arm' }, radius,
    a: { x, y: y - h, z }, b: { x, y: y + h, z } }])
  const obstacles = sweepBodies(arm(0), arm(0))
  const hit = firstContact({ x, y: y + .1, z }, { x, y, z }, obstacles, 0)
  // Cancel the seeded lateral spray so the strike is exactly head-on.
  const random = rng(0)
  random()
  const a = 2 * Math.PI * random(), speed = (.15 + .19) * (1 + random())
  const strike = { ...hit, i: 0, t: (hit.u - 1) / rate, stage: 2, speed: 3, vy: -3,
    vx: -speed * Math.cos(a) / .55, vz: -speed * Math.sin(a) / .42, rough: 1, volume: .002 }
  const cascade = { strikes: [strike], tick: 0, obstacles }
  const { step, stats, surface } = cascadeFoam(new Scene(), new Scene(), {}, { cascade, level: () => falls.y })
  step(0, pool, true)
  assert.equal(stats.clinging, 1)
  const { attributes } = surface.geometry
  let last = Infinity
  for (const h of [.125, -.125, .125]) {
    cascade.obstacles = sweepBodies(cascade.obstacles, arm(h))
    step(++cascade.tick / rate, pool, true)
    assert.equal(stats.clinging, 0)
    assert.equal(surface.geometry.instanceCount, 1)
    for (const key of ['parcel', 'shape', 'span'])
      assert(attributes[key].array.subarray(0, 4).every(Number.isFinite))
    assert(attributes.parcel.getY(0) < last, 'detached film drains under gravity')
    last = attributes.parcel.getY(0)
  }
})

test('bubble batches share poles and longitude seams without changing any submitted facet', () => {
  const { bubbles, suds } = cascadeFoam(new Scene(), new Scene(), {}, {})
  for (const [mesh, source, count] of [
    [bubbles, new SphereGeometry(1, 7, 5), 30],
    [suds, new SphereGeometry(1, 9, 3, 0, 2 * Math.PI, 0, Math.PI / 2), 28],
  ]) {
    const geometry = mesh.geometry
    assert.equal(geometry.attributes.position.count, count)
    assert.equal(geometry.index.count, source.index.count)
    for (let i = 0; i < source.index.count; i++) {
      const a = 3 * source.index.getX(i), b = 3 * geometry.index.getX(i)
      for (let k = 0; k < 3; k++) {
        // The second longitude seam used sin(2π) rather than sin(0).
        assert(Math.abs(source.attributes.position.array[a + k] - geometry.attributes.position.array[b + k]) < 1e-15)
      }
    }
  }
})

test('crossing the waterline draws each fine bubble once without re-seeding the swarm', () => {
  const { setUnderwater, fine, immersed, stats, reset } = run(1)
  const count = fine.geometry.instanceCount
  assert(count > 0 && stats.entrained > 0)
  assert.equal(immersed.geometry, fine.geometry)
  for (const below of [false, true, true, false, true]) {
    setUnderwater(below)
    assert.equal(fine.visible, !below)
    assert.equal(immersed.visible, below)
    assert.equal(fine.geometry.instanceCount, count)
  }
  reset()
  setUnderwater(true)
  assert(!fine.visible && !immersed.visible && !fine.geometry.instanceCount)
})

test('instanced films blend in the water pass and submerged air samples no attached depth', () => {
  const world = new Scene(), water = new Scene()
  const { surface, bubbles, suds, fine, immersed } = cascadeFoam(world, water, {}, {})
  assert.equal(immersed.parent, water)
  assert.equal(motionTag(immersed), 0)
  assert(immersed.material.transparent && immersed.material.depthTest && !immersed.material.depthWrite)
  assert.equal(fine.parent, world)
  assert.equal(motionTag(fine), 0)
  assert(!fine.visible && !fine.geometry.instanceCount)
  const { vertexShader: vert, fragmentShader: frag } = fine.material
  const shader = compile({ vert, frag })
  assert(!shader.textures.length)
  const under = compile({ vert, frag, defines: immersed.material.defines })
  assert.deepEqual(under.textures.map(t => t.name).sort(), ['depth', 'poolMap'])
  for (const name of shader.attributes) assert(fine.geometry.attributes[name])
  assert.equal(surface.parent, water)
  assert.equal(suds.parent, water)
  assert.equal(bubbles.parent, world)
  assert.equal(motionTag(surface), 0)
  assert.equal(motionTag(bubbles), 0)
  assert.equal(motionTag(suds), 0)
  for (const { geometry, material } of [surface, bubbles, suds]) {
    assert(geometry.isInstancedBufferGeometry && geometry.index.count > 30)
    assert(material.transparent && material.depthTest && !material.depthWrite)
    const { defines, vertexShader: vert, fragmentShader: frag } = material
    const { attributes, textures } = compile({ defines, vert, frag })
    assert(!attributes.includes('uv'))
    for (const name of attributes) assert(geometry.attributes[name])
    const maps = textures.map(t => t.name)
    for (const key of ['islandSky', 'shadowTex', 'movingTex']) assert(maps.includes(key))
    assert.equal(maps.includes('depth'), material !== bubbles.material)
    assert.equal(maps.includes('shoreBubbles'), material === surface.material)
  }
})

test('a plunge group deforms in the flow instead of carrying a rotating texture card', () => {
  const hit = { i: 0, stage: 2, x: landing - .3, y: falls.y, z: falls.z,
    vx: -1, vy: -3, vz: 0, volume: .002, rough: 1 }
  const cascade = { tick: 0, strikes: [hit] }
  const { step, suds, surface } = cascadeFoam(new Scene(), new Scene(), {}, {
    cascade, level: () => falls.y,
    jetDrift(x,z,out) { out.x=0; out.z=.9; out.spin=3; return true },
  })
  const film = surface.material.vertexShader
  assert.match(film, /if\(shape.w<0\.\)\{\s*gl_Position=vec4\(2\.,2\.,2\.,1\.\);/)
  assert.doesNotMatch(surface.material.fragmentShader, /pool\?\.16\+/)
  function distances() {
    const size=surface.geometry.attributes.parcel.getW(0)
    const caps=suds.geometry.attributes.parcel
    assert.equal(surface.geometry.instanceCount,1)
    assert(surface.geometry.attributes.shape.getW(0)<0,'the pool parent is metadata only')
    assert.equal(suds.geometry.instanceCount,7)
    const separation = (a,b) => Math.hypot(caps.getX(a)-caps.getX(b),caps.getZ(a)-caps.getZ(b))/size
    return [separation(0,1),separation(0,2)]
  }
  let before, after
  for (let i=1; i<=23; i++) {
    cascade.tick=i; step(i/rate,pool,true)
    if (i===7) before=distances()
    if (i===23) after=distances()
  }
  // One pair converges while another separates, even relative to the
  // changing parent radius. Rigid rotation cannot do either.
  assert(after[0] < before[0]-.08)
  assert(after[1] > before[1]+.08)
})
