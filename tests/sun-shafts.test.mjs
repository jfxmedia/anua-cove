import test from 'node:test'
import assert from 'node:assert/strict'
import { atmosphere } from '../src/atmosphere.js'
import { cloudTransmission } from '../src/clouds.js'
import { shaftsGLSL } from '../src/sun-shafts.js'

// Compare the shader's stratification with a dense march. The continuous
// cloud field here also resolves features smaller than a survey texel.
function integrate(count, optical, light, dither = null) {
  const step = Math.exp(-optical / count)
  let through = 1, sum = 0
  for (let i = 0; i < count; i++) {
    const jitter = dither == null ? .5 : (dither + .618034 * i) % 1
    sum += through * light((i + jitter) / count)
    through *= step
  }
  return sum * (1 - step)
}

const [, phone, full] = shaftsGLSL.match(/int count=phoneEffects\?(\d+):(\d+)/).map(Number)

test('uniform gaps conserve scattered light across distance, density and sampling budgets', () => {
  for (const n of [1, phone, full]) for (const depth of [0, .001, .25, 1.7, 3]) {
    for (const gap of [0, .37, 1]) {
      const expected = gap * (1 - Math.exp(-depth))
      assert(Math.abs(integrate(n, depth, () => gap, .69) - expected) < 1e-12)
    }
  }
})

test('broken cloud can light distant air with the observer in shade and the reverse', () => {
  let intoLight = 0, intoShadow = 0, rays = 0
  const errors = [0, 0]
  for (const seed of [0, 73, 2447]) {
    const { u, clock } = atmosphere(seed)
    const field = { body: u.cloudBody.value, edge: u.cloudEdge.value,
      lift: u.cloudLift.value, deck: u.cloudDeck.value, stormCell: u.stormCell.value }
    for (const hour of [8.5, 12, 16.5]) for (const t of [6, 70, 150, 278, 300, 314, 340]) {
      u.t.value = t
      clock(hour)
      const sun = u.sun.value
      const origin = cloudTransmission(field, sun)
      for (let i = 0; i < 12; i++) {
        const angle = i * Math.PI / 6
        const light = f => cloudTransmission(field, sun, null,
          (23 + 320 * f) * Math.cos(angle), (23 + 320 * f) * Math.sin(angle))
        const depth = .85
        const reference = integrate(128, depth, light)
        if (reference > .18 && origin < .05) intoLight++
        if (reference < .38 && origin > .95) intoShadow++
        for (const [j, count] of [phone, full].entries()) {
          const sample = integrate(count, depth, light, (i * .371) % 1)
          errors[j] += (sample - reference) ** 2
        }
        rays++
      }
    }
    u.twilightMap.value.dispose()
    u.skyMap.value.dispose()
  }
  assert(intoLight > 0 && intoShadow > 0)
  assert(Math.sqrt(errors[0] / rays) < .022)
  assert(Math.sqrt(errors[1] / rays) < .016)
})
