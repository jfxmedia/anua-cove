import assert from 'node:assert/strict'
import test from 'node:test'
import { cascadeFlow, rate, rows } from '../src/cascade.js'
import { cascadeFilm } from '../src/cascade-film.js'
import { churn, sheetFroth } from '../src/cascade-froth.js'
import { beadLife, showDrop } from '../src/cascade-packet.js'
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
