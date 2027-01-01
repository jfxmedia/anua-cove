import assert from 'node:assert/strict'
import test from 'node:test'
import { Scene, Vector2, Vector4 } from 'three'
import { crownCover } from '../src/crown-cover.js'
import { land } from '../src/coast.js'
import { leafDew } from '../src/dew.js'
import { tipRain } from '../src/leaf-rain.js'
import { flutter } from '../src/leaf-wind.js'
import { leafLoad, showerAt } from '../src/rain-cycle.js'

const storm = { x: 1, y: 1 }
function sample(id, t, cover = 0, rain = storm) {
  const hit = {}
  tipRain(id, t, cover, rain, hit)
  return hit
}

test('individual strikes bend, rebound and settle around the retained load', () => {
  const id = 357
  let impact
  for (let frame = 0; frame < 120; frame++) {
    const t = 300 + frame / 120
    const hit = sample(id, t)
    assert(Math.abs(hit.bend) < .043)
    if (hit.strike > .5 && hit.age >= 0 && hit.age < 1 / 120) impact = t - hit.age
  }
  assert(impact)
  const sag = sample(id, impact, 0, { x: 0, y: 1 }).bend
  assert.equal(sag, .017)
  assert(sample(id, impact + .022).bend > sag + .009)
  assert(sample(id, impact + .068).bend < sag - .004)
  assert(Math.abs(sample(id, impact + .187).bend - sag) < .0002)
  assert.equal(sample(id, impact, 0, { x: 0, y: 0 }).bend, 0)
  const simultaneous = Array.from({ length: 100 }, (_, i) => sample(id + i, impact).bend)
  assert(new Set(simultaneous).size > 45)
})

test('the same leaf catches fewer drops under cover and in drizzle, then drips after the rain', () => {
  function contacts(cover, rain) {
    let arrivals = 0
    for (let i = 1; i <= 1200; i++) {
      const hit = sample(357, 300 + i / 120, cover, rain)
      if (hit.age >= 0 && hit.age < 1 / 120 && hit.strike > .08) arrivals++
    }
    return arrivals
  }
  const open = contacts(0, storm)
  const covered = contacts(1, storm)
  const medium = contacts(0, { x: .55, y: .55 })
  assert(open > 30 && covered > 0 && covered < .5 * open)
  assert(medium < open && medium > contacts(0, { x: .07, y: .07 }))
  assert.equal(contacts(0, { x: 0, y: 1 }), 0)
  assert(contacts(1, { x: 0, y: 1 }) > 0)
})

test('visible impacts coincide with the moving tip, shed water, pause and stay bounded', () => {
  const x = 7, z = 17, floor = land(x, z), y = floor + 1
  const tip = { x, y, z, floor, id: 357, wind: 1 }
  const rain = new Vector4()
  const crown = crownCover()
  function make() {
    return leafDew(new Scene(), {
      rainState: { value: rain }, ridgeCover: { value: crown.texture },
      forestWeather: { value: new Vector4(.25, 0, 0, 0) },
    }, { value: new Vector2(720, 360) }, { hinges: [] }, [tip])
  }
  const open = make()
  crown.stamp(x, z, y + 5, 3)
  const sheltered = make()
  const g = open.points.geometry
  let splashes = 0, approaching = 0
  for (let i = 0; i < 60 * 30; i++) {
    const t = 280 + i / 60
    rain.set(showerAt(t), leafLoad(t), 0, 0)
    open.step(t, 12)
    sheltered.step(t, 12)
    assert(g.drawRange.count <= g.attributes.position.count)
    const hit = sample(tip.id, t, 0, rain)
    if (hit.strike <= .08 || hit.age <= -.042 || hit.age >= .11) continue
    const k = hit.age
    const anchor = y + .63 * flutter(tip.id, x, z, t) - hit.bend
    const height = g.attributes.position.getY(0)
    if (k < 0) {
      assert(Math.abs(height - (anchor - (1.8 + 5.6 * hit.strike) * k)) < 1e-6)
      approaching++
    } else {
      assert(Math.abs(height - (anchor + (.69 - 4.905 * k) * k)) < 1e-6)
      splashes++
    }
  }
  assert(approaching > 30 && splashes > 60)
  assert(open.stats.landed > sheltered.stats.landed && sheltered.stats.landed > 0)
  const population = { ...open.stats }
  open.step(280 + 1799 / 60, 12)
  assert.deepEqual(open.stats, population)
})
