import { swellTest as test } from './swell-fixture.mjs'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { Swash } from '../src/swash.js'
import { land } from '../src/coast.js'
import { runStep, duration } from '../src/route.js'
import { Walker } from '../src/physics.js'
import { coefficients, seaLevel, tide, breakerStrength } from '../src/surf.js'
import { seaGrid } from '../src/wave-layout.js'
test('The three measured responses include reflection and refraction at a stable time step', async () => {
  const report = JSON.parse(await readFile('docs/surf/field.json', 'utf8'))
  assert.equal(report.frequencies.length, 3)
  assert(report.solid > 0 && report.solid < seaGrid.width * seaGrid.height)
  for (const b of report.frequencies) {
    assert(b.relativeRockEffect > 0.1 && b.courant < Math.SQRT1_2)
    assert(b.maxGain > 1 && b.maxGain < 1.58)
  }
  // Reflected long waves can stand in the shallows. Measure the
  // actual progressive crest using its computed travel time instead.
  const time = (z) => coefficients(0, z)[10]
  const outer = time(-7) - time(-9),
    inner = time(0) - time(-2)
  assert(inner > outer && outer > 0)
  // Check the two transmitted shorter background components separately.
  for (const j of [1, 2]) {
    function advance(z) {
      let total = 0,
        previous
      for (let k = 0; k <= 16; k++) {
        const a = coefficients(0, z + 0.125 * k),
          phase = Math.atan2(a[j], a[j + 3])
        if (k) total += Math.atan2(Math.sin(phase - previous), Math.cos(phase - previous))
        previous = phase
      }
      return total
    }
    assert(advance(-2) > advance(-9))
  }
})
test('Sunlit surface, cached shore cells and walk use the same wave heights', () => {
  for (const compact of [true, false]) {
    const s = new Swash(compact)
    s.cells = s.cells.filter((c) => Math.abs(c.x) < 0.36 && Math.abs(c.z) < 2.9)
    s.flow.bake()
    let foamAfter,
      landward = 0,
      seaward = 0,
      spray = 0,
      retreats = 0
    for (let j = 0; j < 202; j++) {
      const t = j / 20
      s.update(t)
      for (const { wave, x, y, z, i } of s.cells) {
        const info = {},
          a = seaLevel(wave, t, info)
        assert(Math.abs(tide(x, z, t) - a) < 0.00001)
        assert(a < 0.36 && a > -0.4)
        if (y < a - 0.01) assert(s.film[i] === 1 && s.wet[i] === 1)
        if (a - y < -0.016 && s.foam[i] > 0.2 && s.wet[i] > 0.81) retreats++
        if (s.foam[i] > 0.33 && s.surge[i] < 0.01 && a < y - 0.045) foamAfter = true
        if (s.velocityZ[i] > 0.45) landward++
        if (s.velocityZ[i] < -0.22) seaward++
        if (breakerStrength(info.swell, info.rate, a - y, y) > 0.42) spray++
      }
    }
    assert(foamAfter && landward && seaward && spray && retreats)
  }
})
test('Real swell supports wading and a stone impact under a range of callback cadences', () => {
  for (const dt of [1 / 60, 1 / 30, 0.27, 1.47]) {
    const effects = []
    const p = new Walker([], (...e) => effects.push(e))
    for (let t = 0; t < duration; t += dt)
      runStep(p, t, Math.min(t + dt, duration), 1.3 + Math.min(t + dt, duration))
    assert.equal(p.splashes, 1)
    assert(p.wetSteps > 16 && p.z < -6.5)
    for (const [x, z, t] of effects) assert(tide(x, z, t) > land(x, z))
  }
})
