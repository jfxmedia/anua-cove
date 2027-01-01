import assert from 'node:assert/strict'
import test from 'node:test'
import { cascadeFlow, rate } from '../src/cascade.js'
import { packCascade, unpackCascade } from '../src/cascade-packet.js'
import { cascadeSkin } from '../src/cascade-skin.js'
import { fallsDrips, maxWallDrops } from '../src/falls-drips.js'
import { ledgeWall, sprayHitsRock } from '../src/falls-rock.js'
import { falls } from '../src/jungle-creek.js'

const still = () => falls.y
const ignore = () => {}

test('spray responds locally to impact energy, fades, then wets the same face again', () => {
  const film = fallsDrips(721, rate)
  const [upper, lower, pool] = film.sources
  const feed = sign => {
    for (let i = 0; i < 90; i++) {
      film.strike(0, 15, 1.72, 22 + sign * .14, .021)
      film.step(i / rate, still)
    }
  }
  film.step(0, still)
  assert.equal(upper.w + lower.w + pool.w + film.drops.length, 0)
  feed(-1)
  assert(upper.w > .9 && upper.z < 21.9)
  assert.equal(lower.w + pool.w, 0)
  const first = film.drops.map(d => [d.x, d.y, d.z, d.radius])
  assert(first.length > 0)
  const before = upper.w
  film.step(2, still)
  assert(upper.w < before && upper.w > .98 * before)
  for (let i = 0; i < 30 * rate; i++) film.step(2 + i / rate, still)
  assert(upper.w < .001 && !film.drops.length)
  feed(1)
  assert(upper.z > 22.1 && upper.w > .9)
  film.reset()
  feed(-1)
  assert.deepEqual(film.drops.map(d => [d.x, d.y, d.z, d.radius]), first)
})

test('both tiers grow pinned beads, slide on the actual wall and release into gravity', () => {
  const flow = cascadeFlow()
  flow.enableFluid()
  const { drops } = flow.drips
  const sides = new Set(), tiers = new Set()
  let held = 0, sliding = 0, free = 0
  const prev = new Map()
  for (let i = 0; i < 5 * rate; i++) {
    flow.advance(i, still, ignore)
    assert(drops.length <= maxWallDrops)
    for (const d of drops) {
      const last = prev.get(d)
      assert(d.radius > 0 && d.radius < .008 && d.y > falls.y)
      if (!d.released) {
        const support = {}
        assert.equal(d.x, ledgeWall(d.tier, d.y, d.z, support))
        assert.equal(support.block, d.block)
        assert(!sprayHitsRock(d.x - .003, d.y, d.z))
        if (last && d.y === last.y && d.radius > last.radius) held++
        if (last && d.y < last.y) {
          assert((last.y - d.y) * rate < .19)
          sides.add(Math.sign(d.z - falls.z))
          tiers.add(d.tier)
          sliding++
        }
      } else if (last?.released) {
        assert(Math.abs((last.vy - d.vy) * rate - 9.81) < 1e-9)
        free++
      }
      prev.set(d, { ...d })
    }
  }
  assert.equal(sides.size, 2)
  assert.equal(tiers.size, 2)
  assert(held > 100 && sliding > 100 && free > 0)
  flow.reset()
  assert.equal(drops.length, 0)
  assert(flow.drips.sources.every(p => !p.w))
})

test('live and transferred wall drops share a single mesh and honour the particle setting', () => {
  const flow = cascadeFlow(93)
  for (let i = 0; i < 100; i++) flow.advance(i, still, ignore)
  const t = (flow.tick + .5) / rate
  const live = cascadeSkin(), worker = cascadeSkin()
  const count = flow.drips.drops.length
  assert(count > 0 && live.geometry.attributes.position.count < 65536)
  let previous
  for (const spray of [true, false, true]) {
    const packet = packCascade(t, flow, spray)
    previous = unpackCascade(packet, previous)
    assert.equal(previous.drips.drops.length, spray ? count : 0)
    live.update(t, flow, spray)
    worker.update(t, previous, spray)
    assert.deepEqual(live.geometry.drawRange, worker.geometry.drawRange)
    const { index, drawRange, attributes } = live.geometry
    let wall = 0
    for (let i = 0; i < drawRange.count; i++) {
      const v = index.getX(i)
      assert.equal(v, worker.geometry.index.getX(i))
      if (attributes.path.getY(v) !== 4 || attributes.flux.getY(v) !== Math.fround(.14)) continue
      assert.equal(attributes.position.getY(v), worker.geometry.attributes.position.getY(v))
      wall++
    }
    assert.equal(wall > 0, spray)
    assert.equal(flow.drips.drops.length, count)
  }
})
