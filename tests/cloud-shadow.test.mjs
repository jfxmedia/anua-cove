import { rainBeam } from '../src/shower-field.js'
import { showerAt } from '../src/rain-cycle.js'
import assert from 'node:assert/strict'
import test from 'node:test'
import { RedFormat } from 'three'
import { atmosphere } from '../src/atmosphere.js'
import { cloudShadows } from '../src/cloud-shadow.js'
import { cloudTransmission } from '../src/clouds.js'

function survey(seed) {
  const { u, clock } = atmosphere(seed)
  const field = { body: u.cloudBody.value, edge: u.cloudEdge.value,
    lift: u.cloudLift.value, deck: u.cloudDeck.value, stormCell: u.stormCell.value }
  const sample = (x, z) => cloudTransmission(field, u.sun.value, null,
    x - u.cloudOrigin.value.x, z - u.cloudOrigin.value.z) * rainBeam(showerAt(u.t.value, x, z))
  return { u, clock, sample }
}

test('the same column lights the crown, its projected footprint and the sky disc on a camera cut', () => {
  for (const seed of [0, 73, 2447]) {
    const { u, clock, sample } = survey(seed)
    for (const hour of [7, 8.5, 12, 17, 23]) {
      u.t.value = 314
      const crown = { x: 115, y: 46, z: 77 }
      clock(hour, crown)
      const ray = u.sun.value
      const d = crown.y / Math.sqrt(ray.y ** 2 + .012)
      const x = crown.x - d * ray.x, z = crown.z - d * ray.z
      const beam = u.direct.value.r / u.clearSun.value.r
      const fill = u.ambient.value.clone()
      clock(hour, { x: -52, y: 2, z: -135 })
      assert(Math.abs(sample(x, z) - beam) < 1e-10)
      assert(u.ambient.value.equals(fill))
    }
  }
})

test('broken shade travels downwind, then opens back up over land and water', () => {
  const { u, clock, sample } = survey(0)
  const values = [[], [], []]
  let fixed = 0, moving = 0
  for (let t = 0; t < 230; t += 2) {
    u.t.value = t
    clock(8.5)
    const points = [[-65, -40], [-6, 2], [85, 62]]
    for (const [i, [x, z]] of points.entries()) {
      const v = sample(x, z), last = values[i].at(-1)
      if (last !== undefined) {
        fixed += Math.abs(v - last)
        moving += Math.abs(sample(x + 14, z - 5) - last)
      }
      values[i].push(v)
    }
  }
  for (const series of values) {
    const trough = series.indexOf(Math.min(...series))
    assert(series[trough] < .5)
    assert(series.slice(0, trough).some(v => v > .9))
    assert(series.slice(trough).some(v => v > .9))
  }
  assert(moving < fixed)
})

test('one filtered, depthless survey per clock sample, independent of camera and mirrors', () => {
  const { u, clock } = survey(73)
  const shade = cloudShadows(u)
  let draws = 0, target = null
  const renderer = {
    getRenderTarget: () => target,
    setRenderTarget: value => { target = value },
    render() {
      assert.equal(target.texture, u.cloudShade.value)
      assert.equal(target.texture.format, RedFormat)
      assert.equal(target.depthBuffer, false)
      assert(target.width * target.height < 45000)
      draws++
    },
  }
  clock(8.5)
  shade.render(renderer, 8.5)
  clock(8.5, { x: 95, y: 47, z: 120 })
  shade.render(renderer, 8.5)
  assert.equal(draws, 1)
  clock(12)
  shade.render(renderer, 12)
  u.t.value += 1 / 60
  clock(12)
  shade.render(renderer, 12)
  shade.reset()
  shade.render(renderer, 12)
  assert.equal(draws, 4)
  assert.equal(target, null)
  shade.dispose()
})
