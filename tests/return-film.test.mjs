import assert from 'node:assert/strict'
import { test } from 'node:test'
import { FoamTrails } from '../src/foam-trails.js'
import { ReturnFilm } from '../src/return-film.js'

function beach(compact = true) {
  const field = (v) => new Float32Array(23 * 23).fill(v)
  const model = { n: 529, depth: field(0.01), u: field(-0.26), v: field(0), c: field(0.08) }
  const trails = new FoamTrails(23, 23, 0.1, compact)
  const pool = {
    model, porous: true, solid: field(0), permeability: field(0.25), weight: field(1),
    bounds: { left: -1.15, south: -1.15 },
  }
  const atlas = {
    image: { data: new Uint8Array(4 * 80 * 80), width: 80 },
    userData: { updateRects: new Map() },
  }
  trails.film = new ReturnFilm(atlas, 3, 5, 23, 23)
  const bytes = new Uint8Array(4 * 69 * 92)
  const cell = { x: 0.025, z: 0, poolIndex: 264 }
  function lift(step = 0.1) {
    return trails.pickup(pool, cell, { x: cell.x + step, z: 0 }, step, 0.04, 0.5)
  }
  return { pool, trails, atlas, bytes, lift }
}

test('bubble coordinates follow the lifted edge across a full drift period and a texture repeat', () => {
  const { pool, trails, atlas, bytes, lift } = beach()
  assert(lift() > 0)
  const p = trails.live[0]
  assert(Math.abs(p.x - 11.25) < 1e-6)
  const source = 0.075
  const sx = source + 0.008 * Math.sin(11 * source)
  const sz = 0.008 * Math.sin(-7 * source)
  const { data, width } = atlas.image
  for (let tick = 1; tick <= 66; tick++) {
    trails.advance(pool, 1 / 60)
    if (tick < 6) continue
    trails.paint(bytes)
    const x = (p.x - 11) * 0.1
    const i = 4 * (3 + Math.round(3 * p.x + 1) + (5 + Math.round(3 * p.z + 1)) * width)
    const phase = (j) => Math.atan2(data[j + 1] - 128, data[j] - 128) / (2 * Math.PI)
    const u = 5 * (0.91 * (x - sx) + 0.41 * sz) + phase(i)
    const v = 5 * (0.41 * (x - sx) - 0.91 * sz) + phase(i + 2)
    // Less than a millimetre of drift in the packed 20 cm patch.
    assert(Math.hypot(u - Math.round(u), v - Math.round(v)) * 0.2 < 0.001)
  }
  assert(p.x < 8.5)
  atlas.userData.updateRects.clear()
  trails.reset()
  assert(atlas.userData.updateRects.size > 0)
  assert(data.every((b, j) => {
    const x = (j >> 2) % width, z = Math.floor(j / (4 * width))
    return b === (x >= 3 && x < 72 && z >= 5 && z < 74 ? 128 : 0)
  }))
})

test('wide crossings split their area between wet knots and tear at a dry gap', () => {
  const { pool, trails, lift } = beach()
  const share = lift(0.26)
  assert.equal(trails.live.length, 3)
  const area = trails.live.reduce((sum, p) => sum + Math.PI * p.radius ** 2 * p.wash / 3, 0)
  assert(Math.abs(area * (trails.dx / 3) ** 2 - 0.26 * 0.04 * share) < 1e-8)
  const [a, b, c] = trails.live
  pool.model.c.fill(0.01)
  trails.advance(pool, 1 / 60)
  assert.equal(b.prev, a)
  assert.equal(c.prev, b)
  assert(a.cap > 0 && b.cap > 0 && c.cap > 0)
  assert.equal(new Set([a.cap, b.cap, c.cap]).size, 3)
  pool.model.depth[264] = 0
  trails.advance(pool, 1 / 60)
  assert.deepEqual(trails.live, [a, c])
  assert.equal(c.prev, null)
  pool.model.depth[264] = 0.01
  trails.advance(pool, 1 / 60)
  assert.equal(c.prev, null)
})

test('an oblique return splits the measured strip and carries its bubbles across clearer water', () => {
  const { pool, trails } = beach()
  const { depth, c, u, v } = pool.model
  // Water runs slightly towards the survey's +X edge but drains
  // toward -Z across the actual tilted depth contour.
  for (let i = 0; i < depth.length; i++) {
    depth[i] = Math.max(0, 0.014 - 0.001 * ((i % 23) - 11) - 0.005 * (Math.floor(i / 23) - 11))
  }
  const cell = { x: 0.025, z: 0, poolIndex: 264 }
  const lift = () => trails.pickup(pool, cell, { x: 0.125, z: 0 }, 0.1, 0.04, 0.7, 0.12, 0.48)
  u.fill(-0.2)
  v.fill(0.04)
  assert.equal(lift(), 0) // Along the contour.
  v.fill(0.2)
  assert.equal(lift(), 0) // Approaching it.
  u.fill(0.04)
  v.fill(-0.2)
  c.fill(0)
  assert.equal(lift(), 0) // No surviving air at the crossing.
  c.fill(0.006)
  const share = lift()
  assert(share > 0 && share < 1)
  assert.equal(trails.live.length, 2)
  const [a, b] = trails.live
  assert.equal(b.prev, a)
  const area = trails.live.reduce((s, p) => s + Math.PI * p.radius ** 2 * p.wash / 3, 0)
  assert(Math.abs(area * (trails.dx / 3) ** 2 - 0.1 * 0.04 * share) < 1e-8)
  for (const p of trails.live) {
    const x = (p.x - 11) * 0.1, z = (p.z - 11) * 0.1
    // Start 2 cm behind the current tip. The material coordinates
    // still point back to the original high mark, 7 cm up the sand.
    assert(Math.abs(x - (cell.x + 0.048 - 0.02)) < 1e-8)
    const source = cell.x + 0.07
    assert(Math.abs(x + p.offsetX - source - 0.008 * Math.sin(11 * source + 9 * z)) < 1e-8)
  }
  c.fill(0)
  const z = a.z
  for (let k = 0; k < 12; k++) trails.advance(pool, 1 / 60)
  assert.equal(trails.live.length, 2)
  assert(a.z < z - 0.39 && a.strength > 0.1 && b.strength > 0.1)
  assert.equal(b.prev, a)
  assert(c.every((air) => air === 0))
  depth.fill(0)
  trails.advance(pool, 1 / 60)
  assert.equal(trails.live.length, 0)
})

test('a strand crossing the bubble tile seam follows the short arc', () => {
  const { trails, atlas } = beach()
  const film = trails.film
  const prev = { offsetX: -0.11, offsetZ: 0 }
  const p = { offsetX: 0.11, offsetZ: 0, prev }
  film.orient(prev)
  film.orient(p)
  film.deposit(1, 1, 255, p, 0.5)
  const i = 4 * (4 + 6 * atlas.image.width)
  assert(atlas.image.data[i] < 6)
  assert.equal(atlas.image.data[i + 1], 128)
})

test('a short strand across two cell boundaries tears only when the intervening film fails', () => {
  const { pool, trails, lift } = beach()
  lift(0.19)
  const [a, b] = trails.live
  a.z = 10.47
  b.z = 11.53
  trails.advance(pool, 1 / 60)
  assert.equal(b.prev, a)
  pool.solid[264] = 1
  trails.advance(pool, 1 / 60)
  assert.equal(b.prev, null)
  assert(a.strength > 0 && b.strength > 0)
})

for (const compact of [false, true]) {
  test('a lifted web rounds an open shoulder without tearing across the other corner, compact=' + compact, () => {
    for (const transpose of [false, true]) for (const sign of [1, -1]) for (const reverse of [false, true]) {
      const point = (x, z) => transpose ? [10.5 + sign * (z - 10.5), x] : [10.5 + sign * (x - 10.5), z]
      const cell = (x, z) => { const [a, b] = point(x, z); return a + 23 * b }
      for (const cause of ['dry', 'rock', 'depleted']) for (const crossed of [false, true]) {
        const { pool, trails, lift } = beach(compact)
        lift(0.19)
        pool.model.u.fill(0)
        const [a, b] = trails.live
        const points = [point(10.4, 10.1), point(11.2, 10.8)]
        ;[[a.x, a.z], [b.x, b.z]] = reverse ? points.reverse() : points
        // X is crossed first, then Z. The other leg of the enclosing
        // rectangle does not belong to the wet material's centreline.
        const i = crossed ? cell(11, 10) : cell(10, 11)
        if (cause === 'dry') pool.model.depth[i] = 0
        if (cause === 'rock') pool.solid[i] = 1
        if (cause === 'depleted') pool.model.c[i] = 0
        trails.advance(pool, 1 / 60)
        assert(a.strength > 0 && b.strength > 0)
        assert.equal(b.prev, crossed ? null : a, `${cause}, crossed=${crossed}, transpose=${transpose}, sign=${sign}, reverse=${reverse}`)
        if (!crossed) assert(b.bridge > 0)
      }
    }
  })
  test('a lifted web cannot cut an exact blocked corner or skip an intermediate cell, compact=' + compact, () => {
    for (const [start, end, blockers] of [
      [[10.2, 10.2], [10.8, 10.8], [[11, 10], [10, 11]]],
      [[10.47, 10.2], [11.53, 10.8], [[11, 10], [11, 11]]],
      [[10.49, 10.49], [11.6, 11.6], [[11, 10], [10, 11], [11, 11], [12, 11], [11, 12]]],
    ]) for (const [x, z] of blockers) for (const cause of ['dry', 'rock', 'depleted']) {
      const { pool, trails, lift } = beach(compact)
      lift(0.19)
      pool.model.u.fill(0)
      const [a, b] = trails.live
      ;[a.x, a.z] = start
      ;[b.x, b.z] = end
      const i = x + 23 * z
      if (cause === 'dry') pool.model.depth[i] = 0
      if (cause === 'rock') pool.solid[i] = 1
      if (cause === 'depleted') pool.model.c[i] = 0
      trails.advance(pool, 1 / 60)
      assert(a.strength > 0 && b.strength > 0)
      assert.equal(b.prev, null, `${cause} at ${x},${z}`)
    }
    const { pool, trails, lift } = beach(compact)
    lift(0.19)
    pool.model.u.fill(0)
    const [a, b] = trails.live
    // Near-zero spans and zero tracer at a wet endpoint are valid.
    a.x = b.x = 11
    a.z = 11
    b.z = 11 + 1e-12
    pool.model.c[11 + 23 * 11] = 0
    trails.advance(pool, 1 / 60)
    assert.equal(b.prev, a)
  })
}

test('touching caps lose their shared wall once and keep the gas centroid and both film knots', () => {
  const { pool, trails, lift } = beach()
  lift(0.19)
  pool.model.u.fill(0)
  const [a, b] = trails.live
  a.x = b.x = 11
  a.z = 11
  b.z = 11.08
  a.cap = 0.008
  b.cap = 0.006
  const volume = a.cap ** 3 + b.cap ** 3
  const centre = (a.z * a.cap ** 3 + b.z * b.cap ** 3) / volume
  const tracer = pool.model.c.slice()
  let open = false
  for (let k = 0; k < 30 && b.cap; k++) {
    trails.advance(pool, 1 / 60)
    if (a.gapZ > 0) {
      assert.equal(a.gapZ, -b.gapZ)
      open = true
    }
  }
  assert(open)
  assert.equal(b.cap, 0)
  assert(Math.abs(a.cap ** 3 - volume) < 1e-15)
  assert(Math.abs(a.z + a.capZ - centre) < 1e-8)
  assert.equal(b.prev, a)
  trails.advance(pool, 1 / 60)
  assert.equal(b.cap, 0)
  assert.deepEqual(pool.model.c, tracer)
})

test('cap contact follows the domes through faces and corners, not the cell keys', () => {
  function pair(x, z, dx, dz, compact, blocked = '') {
    const { pool } = beach()
    const trails = new FoamTrails(23, 23, 0.1, compact)
    const offset = 0.04 / Math.hypot(dx, dz)
    const a = { x: x - dx * offset, z: z - dz * offset, cap: 0.008 }
    const b = { x: x + dx * offset, z: z + dz * offset, cap: 0.006 }
    for (const p of [a, b]) Object.assign(p, {
      capX: 0, capZ: 0, strength: 1, level: 0.01, liquid: 1, packed: 1, thinning: 0,
    })
    trails.live.push(a, b)
    if (blocked) {
      const i = Math.round(a.z) * trails.w + Math.round(b.x)
      if (blocked === 'rock') pool.solid[i] = 1
      else pool.model.depth[i] = 0
    }
    const water = structuredClone(pool.model)
    for (let tick = 1; tick <= 45; tick++) {
      trails.contacts(1 / 60, pool)
      if (!b.cap) {
        assert(Math.abs(a.cap ** 3 - (0.008 ** 3 + 0.006 ** 3)) < 1e-15)
        assert.deepEqual(pool.model, water)
        return tick
      }
    }
    assert.equal(b.thinning, 0)
    assert.deepEqual(pool.model, water)
    return null
  }
  for (const compact of [false, true]) {
    const centre = pair(11, 11, 1, 0, compact)
    assert(centre > 0)
    assert.equal(pair(11.5, 11, 1, 0, compact), centre, 'east/west face')
    assert.equal(pair(11, 11.5, 0, 1, compact), centre, 'north/south face')
    assert.equal(pair(11.5, 11.5, 1, 1, compact), centre, 'diagonal corner')
    assert.equal(pair(11.5, 11.5, 1, -1, compact), centre, 'opposite diagonal')
    for (const barrier of ['rock', 'dry']) {
      assert.equal(pair(11.5, 11.5, 1, 1, compact, barrier), null, barrier)
      assert.equal(pair(11.5, 11, 1, 0, compact, barrier), null, barrier)
    }
  }
})

test('separation resets contact before coalescence and a thin stretched cap ruptures permanently', () => {
  const { pool, trails, lift } = beach()
  lift(0.19)
  pool.model.u.fill(0)
  const [a, b] = trails.live
  a.x = b.x = 11
  a.z = b.z = 11
  a.cap = b.cap = 0.008
  for (let k = 0; k < 4; k++) trails.advance(pool, 1 / 60)
  assert(b.thinning > 0)
  b.z += 0.3
  trails.advance(pool, 1 / 60)
  assert.equal(b.thinning, 0)
  assert(a.cap && b.cap)
  a.liquid = b.liquid = 0.41
  a.sx = a.sz = b.sz = 0
  b.sx = 0.5
  trails.advance(pool, 1 / 60)
  assert(a.cap > 0 && !b.cap)
  b.liquid = 1
  b.sx = 0
  trails.advance(pool, 1 / 60)
  assert.equal(b.cap, 0)
})

test('capillary recovery rounds small caps first while the supporting strip stays long', () => {
  function run(radius, hz) {
    const { pool, trails, lift } = beach()
    lift()
    const p = trails.live[0]
    p.cap = radius
    p.bendX = 0.18
    for (let i = 0; i < hz / 10; i++) trails.advance(pool, 1 / hz)
    assert(p.cap && Math.abs(p.sx) > 0.38 && p.bendZ === 0)
    return p.bendX
  }
  const small = run(0.004, 60), large = run(0.009, 60)
  assert(small > 0 && small < large && large < 0.18)
  assert(Math.abs(large - run(0.009, 120)) < 1e-9)
})

test('a velocity gradient stretches a dome and uniform motion lets it recover', () => {
  const { pool, trails, lift } = beach()
  lift()
  const p = trails.live[0]
  const { u } = pool.model
  for (let i = 0; i < u.length; i++) u[i] = 0.45 * ((i % 23) - 11)
  trails.advance(pool, 1 / 60)
  const bend = p.bendX
  assert(bend > 0 && bend <= 0.23)
  u.fill(0.45)
  trails.advance(pool, 1 / 60)
  assert(p.bendX < bend)
})

test('a stalled middle leaves bubbles behind while each flowing shoulder lifts its own share', () => {
  const { pool, trails, lift } = beach()
  pool.model.u[264] = 0
  pool.model.u[264 + 23] = -0.04
  const share = lift(0.26)
  assert(share > 0 && share < 2 * 0.72 / 3)
  assert.equal(trails.live.length, 2)
  const [a, b] = trails.live
  assert.equal(b.prev, null)
  const area = p => Math.PI * p.radius ** 2 * p.wash / 3 * (trails.dx / 3) ** 2
  assert(area(a) < area(b))
  assert(Math.abs(area(a) + area(b) - 0.26 * 0.04 * share) < 1e-8)
})
