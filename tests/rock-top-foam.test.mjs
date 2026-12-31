import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three'
import { BufferAttribute } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { rockSheets } from '../src/rock-sheets.js'
import { registerRockTop, rockTopCapacity } from '../src/rock-top-foam.js'
import { TidePool, poolWeight } from '../src/tide-pool.js'

function shoreFixture(count = 2) {
  const site = (x, seed, slope = 0) => ({ x, z: -1, y: .1, seat: .1, slopeX: slope, slopeZ: 0, slope, seed })
  const sites = new Map([['a', site(0, .1)], ['b', site(.04, .8, .4)]])
  for (let i = 2; i < count; i++) sites.set(i, site(.1 + .005 * i, (i % 101) / 101))
  const model = { depth: Float32Array.of(.03), c: Float32Array.of(.45) }
  const pool = { model, weight: Float32Array.of(1), index: () => 0, surfaceAir: i => model.c[i] }
  let level = .13
  const shore = {
    w: 48, pages: 1, last: 0, rocks: { impacts: [], topFoamSites: sites },
    contact: { signal: new Uint8Array(48 * 36 * 4).fill(128) },
    level: () => level, local: () => pool,
  }
  const sheets = rockSheets(shore)
  const field = () => new BufferAttribute(new Float32Array(4 * sheets.capacity), 4)
  const clusters = { parcel: field(), roll: field(), foam: field(), left: field(), right: field() }
  const player = { x: 0, z: -1 }
  let time = 0
  function advance(seconds, water, air, depth = .03, fps = 30) {
    level = water
    model.c[0] = air
    model.depth[0] = depth
    for (let n = 0; n < Math.round(seconds * fps); n++) {
      time += 1 / fps
      shore.last = Math.floor(time * 30 + 1e-8) / 30
      sheets.step(time, player)
    }
    const count = sheets.froth(clusters, 0)
    return Array.from({ length: count }, (_, i) => ({
      x: clusters.parcel.getX(i), y: clusters.parcel.getY(i), z: clusters.parcel.getZ(i), radius: clusters.parcel.getW(i),
      air: clusters.foam.getX(i), cap: clusters.foam.getW(i),
    }))
  }
  sheets.step(0, player)
  return { advance, sheets, shore, model, player, sites, pool }
}

test('an ordinary aerated wet wave leaves separate cap clusters on the exposed rock top', () => {
  const { advance, sheets, model } = shoreFixture()
  assert.equal(advance(.3, .13, .45).length, 0, 'submerged residue is hidden')
  const marks = advance(1 / 30, .09, .1, .01)
  assert(marks.length >= 2, 'foam must remain on the top after retreat, even without an airborne jet')
  assert(marks.every(p => p.y >= .099 && p.y < .13 && p.z === -1))
  assert(marks.some(p => p.cap > 0), 'individual round caps')
  assert(marks.every(p => p.air > 0 && p.radius > 0))
  const later = advance(.5, .08, 0)
  assert(later.length > 0 && later.length <= marks.length)
  for (const p of later) assert(marks.some(q => q.x === p.x && q.y === p.y && q.z === p.z && q.cap === p.cap))
  assert(later.reduce((s,p)=>s+p.air,0) < marks.reduce((s,p)=>s+p.air,0))
  assert.equal(advance(6, .08, 0).length, 0)
  assert.equal(model.c[0], 0, 'optical residue does not change conserved air')
  sheets.reset()
  assert.equal(advance(1 / 30, .08, .45).length, 0)
})

test('clear water, dry virtual heights and mere wetness leave no rock-top foam; the next clear flood rinses it', () => {
  const { advance, sheets } = shoreFixture()
  for (const [level, air, depth] of [[.09, .6, .03], [.13, .6, 0], [.13, 0, .03]]) {
    assert.equal(advance(.3, level, air, depth).length, 0)
    assert.equal(advance(.1, .08, 0, .01).length, 0)
    assert.equal(sheets.tops.live.length, 0)
  }
  advance(.3, .13, .45)
  assert(advance(.1, .09, 0).length > 0)
  assert.equal(advance(.1, .13, 0).length, 0)
  assert.equal(advance(.1, .09, 0).length, 0, 'clear flood cannot reveal an old dry deposit')
  advance(.3, .13, .45)
  assert(advance(.1, .09, 0).length > 0, 'a newly aerated crossing can charge a replacement')
})

test('a stream does not mistake the conserved fresh water fraction for aeration', () => {
  const { advance, pool } = shoreFixture()
  delete pool.surfaceAir
  pool.foam = new Float32Array(1)
  advance(.3, .13, .9)
  assert.equal(advance(.1, .09, .9).length, 0)
  pool.foam[0] = .45
  advance(.3, .13, 0)
  assert(advance(.1, .09, 0).length > 0)
})

test('foam charge and rupture depend on the committed water clock, not rendered cadence', () => {
  function replay(fps) {
    const { advance, player, sheets } = shoreFixture()
    advance(.3, .13, .45, .03, fps)
    const first = advance(.1, .09, 0, .025, fps)
    player.x += .35
    const series = []
    for (let k = 0; k < 28; k++) series.push(advance(.2, .08, 0, .015, fps))
    assert(first.some(p => p.cap > 0))
    assert(series.some(frame => frame.filter(p => p.cap > 0).length === 1), 'independent cap rupture')
    assert.equal(series.at(-1).length, 0)
    assert(sheets.tops.live.length < 2 || sheets.tops.live.every(p => p.air < .025))
    return [first, ...series]
  }
  assert.deepEqual(replay(30), replay(60))
})

test('the partially blended tide uses the committed shore time even if rendering has advanced', () => {
  const { shore, sheets, pool, player, sites } = shoreFixture()
  // Exercise TidePool.level itself at a feathered wet boundary, where
  // the analytic tide contributes along with the last solved level.
  pool.bounds = { left: -.5, south: -2, width: 4, span: 4, outer: 0, feather: 1 }
  pool.time = .1
  pool.sample = () => .35
  shore.level = (x, z, t) => TidePool.prototype.level.call(pool, x, z, t)
  const p = sites.get('a')
  assert.equal(poolWeight(p.x, p.z, pool.bounds), .5)
  const committed = shore.level(p.x, p.z, .1)
  const rendered = shore.level(p.x, p.z, .14)
  assert(Math.abs(committed - rendered) > .0001)
  shore.last = .1
  sheets.step(.14, player)
  assert.equal(p.level, committed)
  const air = p.air
  sheets.step(.16, player) // Same committed sample must not load again.
  assert.equal(p.level, committed)
  assert.equal(p.air, air)
})

test('same world anchor uses the exact actual triangle across canonical and simplified scans', () => {
  const canonical = new T.BoxGeometry(.22, .16, .22)
  const display = new T.BoxGeometry(.22, .12, .22)
  const object = new T.Object3D()
  object.position.set(.12, .13, -.9)
  object.rotation.set(.19, .64, -.13)
  object.scale.set(1.2, .79, .86)
  object.updateMatrix()
  const full = new Map(), compact = new Map()
  registerRockTop(full, canonical, canonical, object.matrix, () => -.1)
  registerRockTop(compact, canonical, display, object.matrix, () => -.1)
  assert(full.size >= 15)
  assert.deepEqual([...full.keys()], [...compact.keys()])
  const ray = new T.Raycaster()
  const mesh = geometry => {
    const m = new T.Mesh(geometry, new T.MeshBasicMaterial({ side: T.DoubleSide }))
    m.matrixAutoUpdate = false
    m.matrix.copy(object.matrix)
    m.updateMatrixWorld(true)
    return m
  }
  const original = mesh(canonical), simplified = mesh(display)
  let shifted = 0
  for (const [key, p] of full) {
    const q = compact.get(key)
    assert.deepEqual([p.x,p.y,p.z,p.seed,p.slope], [q.x,q.y,q.z,q.seed,q.slope])
    ray.ray.origin.set(p.x, 1, p.z)
    ray.ray.direction.set(0, -1, 0)
    assert(Math.abs(ray.intersectObject(original, false)[0].point.y - p.y) < 1e-6)
    const rendered = ray.intersectObject(simplified, false)[0]?.point.y
    if (rendered !== undefined) {
      assert(Math.abs(rendered - q.seat) < 1e-6)
      if (Math.abs(q.y - q.seat) > .006) shifted++
    } else assert.equal(q.seat, undefined)
  }
  assert(shifted > 8)
})

test('hidden underside of a high rock never becomes a top mark; large shelves and live draws remain bounded', () => {
  const low = new T.BoxGeometry(.22, .06, .22).translate(0, .06, 0)
  const high = new T.BoxGeometry(.26, .1, .26).translate(0, .8, 0)
  const combined = mergeGeometries([low, high])
  const map = new Map()
  registerRockTop(map, combined, combined, new T.Matrix4(), () => -.1)
  assert.equal(map.size, 0)
  const shelf = new T.BoxGeometry(4, .1, 4)
  registerRockTop(map, shelf, shelf, new T.Matrix4(), () => -.2)
  assert(map.size > 100 && map.size <= rockTopCapacity / 2)
  const { advance, sheets } = shoreFixture(760)
  advance(.35, .13, .6)
  const marks = advance(.1, .09, 0)
  assert(marks.length <= rockTopCapacity && marks.length > 200)
  assert(sheets.tops.live.length <= rockTopCapacity / 2)
  advance(7, .08, 0)
  assert.equal(sheets.tops.live.length, 0)
})

test('slope cutoff and signed grid coordinates retain exact visible rock anchors', () => {
  // Both sheets cross signed world grid coordinates; one is just inside
  // the original Math.hypot slope cutoff, the other just outside it.
  const sheet = slope => {
    const g = new T.BufferGeometry()
    const x0 = -.16, x1 = .04, z0 = -.12, z1 = .12
    const y0 = 0, y1 = (x1 - x0) * slope
    g.setAttribute('position', new T.Float32BufferAttribute([
      x0, y0, z0, x1, y1, z0, x0, y0, z1, x1, y1, z1,
    ], 3))
    g.setIndex([0, 2, 1, 1, 2, 3])
    return g
  }
  const flat = sheet(1.7 - 1e-6), steep = sheet(1.7 + 1e-6)
  const map = new Map(), rejected = new Map(), matrix = new T.Matrix4()
  registerRockTop(map, flat, flat, matrix, () => -.2)
  registerRockTop(rejected, steep, steep, matrix, () => -.2)
  assert(map.size > 15)
  assert.equal(rejected.size, 0)
  const rows = new Set(), cols = new Set()
  for (const [key, q] of map) {
    assert.equal(key, q.col + ':' + q.row)
    assert.equal(q.slope, Math.hypot(q.slopeX, q.slopeZ))
    assert(q.slope < 1.7)
    rows.add(q.row); cols.add(q.col)
    assert.equal(q.seat, q.y)
  }
  assert([...rows].some(row => row < 0) && [...rows].some(row => row >= 0))
  assert([...cols].some(col => col < 0) && [...cols].some(col => col >= 0))
})

test('the exact seven-metre rim follows small moves, tile changes and a return to the same rocks', () => {
  const { advance, player, sites, sheets } = shoreFixture(128)
  for (const x of [-7, -6.9, -6.5, -6.49, -6.2, -5.5, 7.01, 8, -6.5, -7]) {
    player.x = x
    advance(1 / 30, .13, .45)
    const expected = [...sites.values()].filter(p => Math.abs(p.x - x) <= 7)
    assert.deepEqual(new Set(sheets.tops.live), new Set(expected))
  }
})

test('a full set of submerged anchors still advances without surveying new competitors', () => {
  const { advance, sheets, shore } = shoreFixture(950)
  let probes = 0
  const level = shore.level
  shore.level = (...args) => { probes++; return level(...args) }
  advance(1 / 30, .13, .45)
  const slots = sheets.tops.live.length
  assert.equal(slots * 2, rockTopCapacity)
  const air = sheets.tops.live[0].air
  probes = 0
  advance(1 / 30, .13, .45)
  assert.equal(probes, slots)
  assert(sheets.tops.live[0].air > air)
  advance(1 / 30, .13, 0)
  assert.equal(sheets.tops.live.length, 0)
  advance(1 / 30, .13, .45)
  assert.equal(sheets.tops.live.length, slots)
})

test('one held survey drains exposed caps without creating a deposit from an unseen crossing', () => {
  const { advance, sheets, player, shore, sites } = shoreFixture()
  const recover = (water, air, seconds = 8 / 30) => {
    // The game still drew at least one frame against the old committed survey.
    sheets.step(shore.last + seconds / 2, player)
    return advance(seconds, water, air, .03, 1 / seconds)
  }
  advance(.3, .13, .45)
  advance(.1, .09, 0)
  const p = sites.get('a')
  const air = p.air, liquid = p.liquid
  assert(recover(.09, 0).length > 0, 'a late commit must not pop every exposed bubble at once')
  assert(p.air > 0 && p.air < air)
  assert(Math.abs(p.liquid - liquid / (1 + 8 / 30 * (1.1 + .35 * p.seed) * liquid)) < 1e-9)
  assert.equal(recover(.13, .45).length, 0)
  assert.equal(advance(.1, .09, 0).length, 0, 'a missed rising sheet can rinse, not reload')
  advance(.3, .13, .45)
  assert.equal(recover(.09, 0).length, 0, 'a skipped retreat cannot uncover an old submerged load')
  advance(.3, .13, .45)
  assert(advance(.1, .09, 0).length > 0)
  assert.equal(advance(8 / 30, .09, 0, .03, 30 / 8).length, 0, 'a seek with no intervening frame resets')
  advance(.3, .13, .45)
  assert(advance(.1, .09, 0).length > 0)
  for (let i = 1; i < 6; i++) sheets.step(shore.last + i / 10, player)
  assert.equal(advance(.6, .09, 0, .03, 1 / .6).length, 0, 'long stalls still discard stale marks')
})

test('backtracking at a four-tile corner reuses nearby rocks in exact per-tile order', () => {
  const { shore, sites } = shoreFixture()
  const rocks = []
  for (let z = -8; z <= 8; z++)
    for (let x = -8; x <= 8; x++) rocks.push({ x, z, seed: (x + z) % 3 })
  let scans = 0
  sites.clear()
  for (const p of rocks) sites.set(p, p)
  sites.set('distant', { get x() { scans++; return 70 }, z: 0 })
  const { tops } = rockSheets(shore)
  function check(x, z) {
    const x0 = Math.floor(x / 4) * 4, z0 = Math.floor(z / 4) * 4
    const rank = p => (p.x - x0 - 2) ** 2 + (p.z - z0 - 2) ** 2
    const inside = p => (p.x - x) ** 2 + (p.z - z) ** 2 <= 49
    const exact = rocks.filter(inside).sort((a, b) => rank(a) - rank(b) || a.seed - b.seed || a.x - b.x || a.z - b.z)
    assert.deepEqual(tops.near({ x, z }).filter(inside), exact)
  }
  const corner = () => {
    for (const z of [-.01, .01]) for (const x of [-.01, .01]) check(x, z)
  }
  corner()
  scans = 0
  corner()
  assert.equal(scans, 0)
  check(8, 8)
  check(-8, -8)
  corner()
})
