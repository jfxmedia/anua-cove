import assert from 'node:assert/strict'
import { swellTest as test } from './swell-fixture.mjs'
import { section, head, channelWeight, gradeBanks } from '../src/spring-layout.js'
import { Spring } from '../src/spring.js'
import { streamLife } from '../src/stream-life.js'
import { Scene } from 'three'
import { land, setback } from '../src/coast.js'
import { wetAssets } from '../src/wet-assets.js'
import sharp from 'sharp'

test('continuous sandy channel with opposing bends, a shallow junction and a beach apron', () => {
  assert(setback(0) > 5 && setback(7) > 10)
  assert(section(3.82) > section(8.45) + 2.8)
  assert(section(14) > section(8.45) + 1.5)
  assert.equal(channelWeight(14.6, -3.6), 1)
  const formerSink = head(14.47) - land(7.05, 14.47)
  assert(formerSink > .15 && formerSink < .34)
  for (let z = -1; z <= 15; z += 0.1) {
    const x = section(z)
    assert.equal(channelWeight(x, z), 1)
    assert(head(z) - land(x, z) > 0.1)
    if (z < 2 || z > 11) continue
    assert(land(x - section(z, 2) * 1.4, z) > head(z))
    assert(land(x + section(z, 3) * 1.4, z) > head(z))
  }
})
test('the upper banks rise over metres on both bends and around the head of the spring', () => {
  for (let z = 5.5; z <= 16; z += 0.1) {
    const y = head(z)
    for (const sign of [-1, 1]) {
      const x = section(z) + sign * section(z, sign < 0 ? 2 : 3)
      assert.equal(gradeBanks(x, z, y - 0.14), y - 0.14)
      assert.equal(gradeBanks(x, z, y + 0.065), y + 0.065)
      const bank = land(x + sign * 0.5, z) - y
      assert(bank > 0 && bank < 0.55, `bank at ${x}, ${z} rises ${bank} m`)
      if (z >= 11) assert(land(x + sign * 2, z) - y < 0.87)
    }
  }
  // The incoming current crosses the old survey boundary below the banks.
  for (let z = 16; z < 18.75; z += .1) {
    const x = section(z)
    assert(head(z) - land(x, z) > .12)
    assert(Math.abs(land(x, z + .1) - land(x, z)) < .055)
  }
})

test('the mouth mixes momentum and freshwater in proportion to the two water columns', () => {
  const stream = new Spring()
  const { depth, bed, u, v, c } = stream.model
  const { i } = stream.open[0]
  const k = 0.25
  stream.open = [{ i, k }]
  stream.inlets = []
  bed[i] = 0
  for (const [old, incoming] of [[.02, .2], [.2, .02], [.2, 0], [1.2e-6, 0], [0, .2], [0, 0]]) {
    stream.bulkWaves = () => [incoming, 0, 0]
    depth[i] = old
    c[i] = 1
    u[i] = .2
    v[i] = -.6
    stream.force(0)
    const retained = old * (1 - k), added = k * incoming
    const surge = 1.1 * incoming
    assert(Math.abs(depth[i] - retained - added) < 1e-14)
    assert(Math.abs(depth[i] * c[i] - retained) < 1e-14)
    assert(Math.abs(depth[i] * u[i] - (.2 * retained - .12 * surge * added)) < 1e-14)
    assert(Math.abs(depth[i] * v[i] - (-.6 * retained + surge * added)) < 1e-14)
    if (!depth[i]) assert.equal(c[i] + Math.abs(u[i]) + Math.abs(v[i]), 0)
  }
})

test('foam clears from every exposed inlet on both buffer swaps after a high set', () => {
  const stream = new Spring()
  stream.model.depth.fill(0)
  for (const { i } of stream.open) stream.foam[i] = 1
  for (let step = 0; step < 2; step++) {
    stream.transport()
    assert(stream.open.every(({ i }) => stream.foam[i] === 0))
  }
})

test('a breaker reverses the outlet without stopping the upper current or losing water', () => {
  const stream = new Spring()
  const m = stream.model
  const lower = [],
    upper = [],
    mixed = []
  // Allow several ordinary fronts to reach the outlet after spin-up.
  for (let i = 0; i <= 1280; i++) {
    stream.advance(i / 40)
    if (i < 640) continue
    lower.push(stream.sample(m.v, section(0.1), 0.1))
    upper.push(stream.sample(m.v, section(7.4), 7.4))
    mixed.push(stream.sample(m.c, section(-1.12), -1.12))
  }
  assert(Math.min(...lower) < -0.12 && Math.max(...lower) > 0.07)
  assert(Math.max(...upper) < -0.1)
  assert(Math.max(...mixed) - Math.min(...mixed) > 0.12)
  assert(m.c.every((v) => v >= 0 && v <= 1))
  assert(m.depth.every((v) => v >= 0 && Number.isFinite(v)))
  assert.equal(stream.stats.skipped, 0)
  assert.equal(m.stats.limited, 0)
  assert(Math.abs(m.volume() - stream.initial - stream.stats.inflow - stream.stats.exchange) < 1e-7)
  assert(stream.stats.inflow > 0)
})
test('steady bank shear transports old foam without entraining new air', () => {
  const stream = new Spring()
  const { u, v, depth, bed, head, c } = stream.model
  const i = stream.index(section(5), 5)
  depth.fill(0.09)
  c.fill(1)
  v.fill(-0.6)
  u.fill(0)
  v[i - 1] = 0
  for (let j = 0; j < depth.length; j++) head[j] = depth[j] + bed[j]
  stream.transport()
  assert(stream.shear[i] > 0.2)
  assert.equal(stream.foam[i], 0)
  head[i] -= 0.15 * stream.dt
  stream.transport()
  const fresh = stream.foam[i]
  assert(fresh > 0)
  head[i] = depth[i] + bed[i]
  stream.transport()
  assert(stream.foam[i] > 0 && stream.foam[i] < fresh)
  assert(stream.foam[i - stream.w] > 0)
})

test('clear cells at the old spring no longer bubble without transported foam', () => {
  const stream = new Spring()
  const life = streamLife(new Scene(), {}, stream)
  const count = () => life.points.geometry.drawRange.count
  const level = stream.level.bind(stream)
  let samples = 0
  stream.level = (x, z, t) => {
    samples++
    return level(x, z, t)
  }
  stream.shear.fill(1)
  life.step(0)
  assert.equal(count(), 0)
  assert.equal(samples, count() + life.leaves.count)
  stream.foam.fill(0.5)
  life.step(0.05)
  assert(count() > 100 && life.leaves.count > 0)
  for (const a of Object.values(life.points.geometry.attributes))
    assert.deepEqual(a.updateRanges, [{ start: 0, count: count() * a.itemSize }])
  stream.foam.fill(0)
  life.step(0.1)
  assert.equal(count(), 0)
})

test('a local splash changes foam and momentum without creating volume', () => {
  const stream = new Spring()
  stream.advance(10)
  const x = section(7),
    z = 7,
    i = stream.index(x, z)
  const m = stream.model,
    before = m.volume(),
    speed = m.u[i + 1]
  stream.splash(x, z, 0.9)
  assert(stream.foam[i] > 0.33)
  assert(m.u[i + 1] > speed + 0.17)
  assert.equal(m.volume(), before)
  stream.advance(0)
  assert.equal(stream.stats.steps, 1)
  assert(stream.foam[i] < 0.01)
})
test('every registered wet prop has a baked drainage texture of the requested size', async () => {
  for (const [id, asset] of Object.entries(wetAssets)) {
    const map = await sharp('public/assets/' + (asset.material || id) + '-runoff.png').metadata()
    assert.equal(map.width, asset.size)
    assert.equal(map.height, asset.size)
    assert.equal(map.channels, 3)
  }
})

test('eastern pockets hold water behind dry sills, then accept a set and spill back', () => {
  const s = new Spring()
  const pool = s.index(11.13, -2.29),
    small = s.index(12.64, -2.68),
    lip = s.index(11.4, -3.12)
  const m = s.model
  assert(m.depth[pool] > 0.17 && m.depth[small] > 0.11 && m.depth[lip] === 0)
  let surge = 0,
    returnFlow = 0,
    depth = 0
  for (let i = 0; i < 130; i++) {
    s.advance(14 + i * 0.1)
    surge = Math.max(surge, m.v[lip])
    returnFlow = Math.min(returnFlow, m.v[lip])
    depth = Math.max(depth, m.depth[pool])
  }
  assert(surge > 0.35 && returnFlow < -0.1)
  assert(depth > 0.26 && m.depth[pool] > 0.16 && m.depth[small] > 0.1)
})
