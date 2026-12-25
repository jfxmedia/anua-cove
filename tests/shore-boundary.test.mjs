import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fixedBoundary } from '../src/shore-kernel.js'
import { Spring } from '../src/spring.js'
import { TidePool } from '../src/tide-pool.js'

for (const stream of [false, true]) test(`fixed boundary gathers exact live values (${stream ? 'spring' : 'pool'})`, () => {
  const pool = stream ? new Spring({ at: () => null }) : new TidePool({ at: () => null }, true)
  const cells = []
  for (let j = 0; j < 257; j++) {
    const col = (j * 13) % pool.w, row = (j * 17) % pool.h
    cells.push({
      basin: j % 11 ? pool : null,
      blend: (j % 9) / 8,
      x: pool.bounds.left + (col + 0.13 * (j % 7)) * pool.dx,
      z: pool.bounds.south + (row + 0.09 * (j % 7)) * pool.dx,
      poolIndex: col + row * pool.w,
    })
  }
  const reference = new Float64Array(7 * cells.length).fill(0.3)
  const state = reference.slice()
  const link = fixedBoundary(pool, stream, cells, state)
  const ids = cells.flatMap((c, i) => c.basin === pool && c.blend ? [i] : [])
  assert.deepEqual(Array.from(link.indices), ids)
  const expected = new Float64Array(5 * ids.length + 7).fill(-123)
  const actual = expected.slice()
  for (let tick = 0; tick < 3; tick++) {
    const { u, v, c } = pool.model
    if (stream) [pool.foam, pool.nextFoam] = [pool.nextFoam, pool.foam]
    const foam = stream ? pool.foam : c
    for (let i = 0; i < u.length; i++) {
      pool.waterline[i] = Math.sin(i * 0.31 + tick) * 0.18
      pool.shear[i] = Math.cos(i * 0.56 + tick) * 0.05
      u[i] = Math.cos(i * 0.13 + tick)
      v[i] = Math.sin(i * 0.43 - tick)
      foam[i] = ((i + tick) % 11) / 10
    }
    let cursor = 3
    for (const id of ids) {
      const { poolIndex: at, x, z, blend } = cells[id]
      const h = stream ? pool.sample(pool.waterline, x, z) : pool.waterline[at]
      const fields = [pool.shear[at], u[at], v[at], foam[at]]
      expected[cursor++] = h
      for (const f of fields) expected[cursor++] = f
      const k = id * 7
      reference[k] += (h - reference[k]) * blend
      reference.set(fields, k + 3)
    }
    assert.equal(link.gather(actual, 3), cursor)
    assert.deepEqual(actual, expected)
    link.gather()
    assert.deepEqual(state, reference)
  }
})
