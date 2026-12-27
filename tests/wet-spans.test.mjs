import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ShallowWater, bindIntegration, modelKeys } from '../src/shallow-water.js'
import { binary } from '../src/shore-binary.js'

const module = new WebAssembly.Module(Buffer.from(binary, 'base64'))

// Compare against the full JS sweep, including every pre-step head and
// scratch cell. A dry cell may have held water on the previous substep.
function compare(w, h, surf, start, steps) {
  const a = new ShallowWater(w, h, 0.09375)
  const b = new ShallowWater(w, h, a.dx)
  const api = new WebAssembly.Instance(module).exports
  const base = api.__heap_base.value
  api.memory.grow(Math.ceil((base + modelKeys.length * a.n * 8) / 65536))
  a.surf = b.surf = surf
  start(a)
  for (const [i, key] of modelKeys.entries()) {
    b[key] = new Float64Array(api.memory.buffer, base + i * a.n * 8, a.n)
    b[key].set(a[key])
  }
  bindIntegration(b, api)
  const dye = () => b.c.reduce((sum, value, i) => sum + value * b.depth[i], 0)
  const water = b.volume(), tracer = dye()
  for (let i = 0; i < steps; i++) {
    a.advance(1 / 120)
    b.advance(1 / 120)
    assert.deepEqual(b.stats, a.stats)
    for (const key of modelKeys) assert.deepEqual(b[key], a[key], key)
    assert.ok(Math.abs(b.volume() - water) < 1e-12)
    assert.ok(Math.abs(dye() - tracer) < 1e-10)
  }
  return b
}

for (const surf of [false, true]) {
  test(`dry rows admit water on all four sides and clear isolated dry forcing (surf=${surf})`, () => {
    const w = 16, center = 4 * w + 7
    const m = compare(w, 9, surf, ({ depth, u, v, c, bed, head }) => {
      head.fill(4)
      bed[0] = 0.7
      depth[center] = 0.18
      c[center] = 0.9
      // Open boundaries can leave velocity or tracer with no water.
      u[w - 1] = -8
      v[8 * w] = 6
      c[8 * w + 14] = 0.4
      u[0] = -0
      depth[w + 1] = 1e-8
    }, 1)
    for (const offset of [-1, 1, -w, w]) assert.ok(m.depth[center + offset] > 0)
    assert.equal(m.head[0], 0.7)
    assert.equal(m.head[w + 1], 1e-8)
    assert.equal(m.c[8 * w + 14], 0)
    assert.equal(m.u[w - 1], 0)
    assert.equal(m.v[8 * w], 0)
  })

  test(`moving fronts, disjoint pools, thin grids and tall fallback (surf=${surf})`, () => {
    for (const [w, h] of [[1, 1], [1, 9], [9, 1], [2, 4], [7, 6], [18, 9], [6, 160], [6, 161]]) {
      compare(w, h, surf, ({ depth, n, c, u, v, bed }) => {
        for (const i of [0, w - 1, n - w, n - 1, n >> 1]) {
          depth[i] = 0.16
          c[i] = 0.31
          u[i] = -0.24
          v[i] = 0.52
        }
        if (w > 2) bed[w - 2] = 0.5
      }, 9)
    }
  })
}
