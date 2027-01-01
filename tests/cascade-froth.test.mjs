import assert from 'node:assert/strict'
import test from 'node:test'
import { beadLife, cascadeFlow, rate, rows } from '../src/cascade.js'
import { cascadeFilm } from '../src/cascade-film.js'
import { churn, sheetFroth } from '../src/cascade-froth.js'
import { showDrop } from '../src/cascade-packet.js'
import { ledgeFront } from '../src/falls-rock.js'
import { falls } from '../src/jungle-creek.js'

const flat = () => falls.y, ignore = () => {}

test('a strike froths the wet shelf immediately, drains through flight and skips open slots', () => {
  const flow = cascadeFlow()
  flow.advance(120, flat, ignore)
  let hit = 0, missed = 0
  for (let j = 0; j < 20; j++) for (const p of flow.row(120 - j)) {
    const [first, second, last] = p.arcs
    assert.equal(sheetFroth(p, 0, first.hit - .001), 0)
    const fresh = sheetFroth(p, 0, first.hit)
    const edge = sheetFroth(p, 0, first.hit + first.transit)
    assert(fresh > .25 && fresh < 1 && edge < fresh && edge > 0)
    assert(Math.abs(edge - sheetFroth(p, 1, second.start)) < 1e-12)
    if (second.skip) {
      assert.equal(last.froth, second.froth)
      assert.equal(second.churn, 0)
      missed++
    } else {
      const clear = sheetFroth(p, 1, second.hit - .001)
      assert(clear < edge * .5)
      assert(sheetFroth(p, 1, second.hit) > clear)
      hit++
    }
    assert(sheetFroth(p, 2, last.hit) < last.froth * .5)
  }
  assert(hit && missed)
  assert.equal(churn(.2, .1, .9), .2)
  assert(churn(0, 3, .8) > churn(0, 3, .2))
})

test('water caught by an added stone froths at contact and clears downstream of it', () => {
  const flow = cascadeFlow()
  const stone = { id: 'stone', x: 14.405, y: 1.247, z: 21.967, rx: .15, ry: .15, rz: .15 }
  flow.advance(90, flat, ignore)
  flow.advance(91, flat, ignore, [stone])
  const struck = []
  for (let j = 1; j < rows; j++) for (const p of flow.row(91 - j)) {
    if (p.live?.touch === stone.id && !p.live.run && p.live.froth > .3)
      struck.push([p, p.live.froth])
  }
  flow.advance(92, flat, ignore)
  assert(struck.some(([p, f]) => !p.live.run && p.live.froth < f))
})

test('a groove mixes froth by water volume, separately from its pool air, and clears on reset', () => {
  const film = cascadeFilm(rate), x = ledgeFront(1, falls.z)
  function feed(volume, froth) {
    film.feed({ volume, rough: .25, load: .64 }, 1, x, falls.z, .8, .2, froth)
  }
  feed(.0003, .8)
  feed(.0001, 0)
  film.step(0, flat, [], ignore)
  const outlet = film.channels.find(c => c.points.length)
  assert(Math.abs(outlet.points[0].froth - .6) < 1e-12)
  assert(Math.abs(outlet.points[0].air - .2) < 1e-12)
  feed(.00001, .9)
  film.reset()
  feed(.0003, 0)
  film.step(1, flat, [], ignore)
  assert.equal(outlet.points[0].froth, 0)
})

test('the same loose drop survives fractional tick sampling at every display cadence', () => {
  const e = { t: 1, r: .004, vy: -1 }
  assert.equal(beadLife(1.05, e), undefined, 'a redirected splash has no shed-bead lifetime')
  assert(beadLife(1.05, { ...e, remaining: .1 }) > 0)
  for (let i = 0; i < 300; i++) {
    const start = i / rate, radius = .006 + i * .00001
    for (const t of [start + .023, start + .31, start + .792]) {
      assert.equal(showDrop(t - (t - start), radius), showDrop(start, radius))
    }
  }
})

test('the real waterfall mesh carries clear water and entrained impact bubbles with effects disabled', async () => {
  const { cascadeSkin } = await import('../src/cascade-skin.js')
  const flow = cascadeFlow(), skin = cascadeSkin()
  flow.enableFluid()
  const stone = { id: 'stone', x: 14.405, y: 1.247, z: 21.967, rx: .15, ry: .15, rz: .15 }
  flow.advance(90, flat, ignore)
  flow.advance(91, flat, ignore, [stone])
  skin.update(91.37 / rate, flow, false)
  const { index, drawRange, attributes: { path, flux } } = skin.geometry
  let clear = 0, white = 0
  for (let j = 0; j < drawRange.count; j++) {
    const id = index.getX(j)
    assert(path.getY(id) < 2, 'cosmetic spray must not be rendered')
    const air = flux.getZ(id)
    assert(air >= 0 && air <= 1)
    if (air <= .001) clear++
    if (air >= .4) white++
  }
  assert(clear > 0 && white > 0)
})

test('moving fans and drops inherit the physical tracer, clear in flight and retain identical geometry', async () => {
  const { cascadeSkin } = await import('../src/cascade-skin.js')
  const { packCascade, unpackCascade } = await import('../src/cascade-packet.js')
  const flow = cascadeFlow(), skin = cascadeSkin()
  flow.advance(73, flat, ignore)
  flow.advance(74, flat, ignore)
  assert(flow.crowns.some(c => c.froth > .25))
  assert(flow.beads.some(e => e.froth > 0))
  const t = 74.37 / rate
  const remote = unpackCascade(packCascade(t, flow, true))
  skin.update(t, remote, true)
  const { drawRange, index, attributes: { path, flux } } = skin.geometry
  const count = drawRange.count
  const mesh = index.array.slice(0, count)
  let whiteFan = 0, whiteBead = 0, clearBead = 0
  for (let i = 0; i < count; i++) {
    const id = mesh[i], y = path.getY(id), air = flux.getZ(id)
    if (y >= 2 && y <= 3 && air > .15) whiteFan++
    if (y === 4 && air > .005) whiteBead++
    if (y === 4 && air <= .001) clearBead++
  }
  assert(whiteFan && whiteBead && clearBead)
  for (const c of remote.crowns) c.froth = 0
  for (const e of remote.events) e.froth = 0
  // Isolate only the optical quantity; geometry and number of facets
  // stay fixed for the very same snapshot and launch identities.
  skin.update(t, remote, true)
  assert.equal(drawRange.count, count)
  assert.deepEqual(index.array.subarray(0, count), mesh)
  for (let i = 0; i < count; i++) {
    const id = mesh[i], y = path.getY(id)
    if (y >= 2 && y <= 3) assert.equal(flux.getZ(id), 0)
  }
})
