import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SphericalHarmonics3, Vector3 } from 'three'
import { readFile } from 'node:fs/promises'
import { layout } from '../src/probe-layout.js'
test('The five second-order terms reproduce Three.js cosine-convolved SH for a unit emitter', () => {
  const sh = new SphericalHarmonics3(),
    basis = [],
    target = new Vector3()
  const directions = []
  for (let x = -1; x <= 1; x++)
    for (let y = -1; y <= 1; y++)
      for (let z = -1; z <= 1; z++) if (x || y || z) directions.push(new Vector3(x, y, z).normalize())
  for (const d of directions) {
    SphericalHarmonics3.getBasisAt(d, basis)
    sh.coefficients.forEach((v, i) => v.setScalar(4 * basis[i]))
    const xx = d.x * d.x - 1 / 3,
      yy = d.y * d.y - 1 / 3
    const xy = d.x * d.y,
      yz = d.y * d.z,
      zx = d.z * d.x
    for (const n of directions) {
      const { x, y, z } = n
      const q = xx * (x * x - z * z) + yy * (y * y - z * z) + 2 * (xy * x * y + yz * y * z + zx * z * x)
      const response = 1 + 2 * d.dot(n) + 1.875 * q
      const reference = sh.getIrradianceAt(n, target).x
      assert(Math.abs(response - reference) < 0.00004)
    }
  }
})
test('The directional probe measurement uses all seven daytime keys and all receiver orientations', async () => {
  const { groups, sites, hours, checkedRGB, different } = JSON.parse(
    await readFile(new URL('../docs/gi/measurement.json', import.meta.url), 'utf8'),
  )
  const { nx, ny, nz, keys } = layout
  assert.equal(checkedRGB, nx * ny * nz * keys * 3)
  assert.equal(different, 0)
  assert.equal(groups.all.cases, sites * hours.length * 26)
  assert.equal(hours.length, 7)
  for (const key of ['trail', 'palms', 'beach', 'shore', 'all']) {
    const { errors, secondFraction } = groups[key]
    assert(secondFraction > 0 && secondFraction < 1)
    assert(errors.quadratic.relativeRMS < errors.linear.relativeRMS)
    assert(errors.linear.relativeRMS < errors.current.relativeRMS)
  }
})
