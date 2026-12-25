import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { swellTest } from './swell-fixture.mjs'
import { Swash } from '../src/swash.js'
import { pages, shorePagesGLSL } from '../src/shore-pages.js'
import { smooth } from '../src/coast.js'
import { wakeSolve } from '../src/wake-field.js'

function sample(s, x, z, layer, c) {
  const p = pages[layer], w = s.w, h = w * .75
  const u = (x - p.left) * w / p.span - .5, v = (z - p.south) * w / p.span - .5
  const ix = Math.floor(u), iy = Math.floor(v), fx = u - ix, fy = v - iy
  let value = 0
  for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
    const at = 4 * (layer * w * h + (iy + j) * w + ix + i) + c
    value += s.contact.signal[at] * (i ? fx : 1 - fx) * (j ? fy : 1 - fy)
  }
  return value
}
function depth(s, x, z, layer) {
  return (sample(s, x, z, layer, 0) - 128) / 312 - (sample(s, x, z, layer, 2) * 1.12 / 255 - .66)
}
test('both interacting wave solvers use the blended overlapping survey', () => {
  const wavelets = readFileSync(new URL('../src/wavelets.js', import.meta.url), 'utf8')
  assert.match(wavelets, /vec4 signal=shoreRead\(sea,p,0\.\)/)
  assert.match(wakeSolve, /vec4 seaCell=shoreRead\(sea,p,0\.\)/)
  assert.match(shorePagesGLSL, /smoothstep\(-\.5,\.5,d\)/)
  assert.match(shorePagesGLSL, /if\(d<=-\.5\)return textureLod/)
  assert.match(shorePagesGLSL, /if\(d>=\.5\)return other/)
})

swellTest('roaming shore wave depth does not jump at the 9.5m survey transition', () => {
  const s = new Swash(true, true)
  s.flow.bake()
  s.installPool(true)
  const player = { x: 17, z: -8, y: 1 }
  for (let i = 0; i <= 7; i++) s.update(i / 15, 12, player)
  assert(s.kernel && s.windowActive)
  const x = 17.05, z = -9.5, eps = .00001
  // The two independently solved and sampled pages disagree at this
  // real shoreline point. A hard selection abruptly dries the wave cell.
  const before = depth(s, x, z + eps, 0), after = depth(s, x, z - eps, 1)
  assert(before < .004 && after > .004 && after - before > .03, JSON.stringify({before, after}))
  const blended = (z) => {
    const d = Math.max(Math.abs(x) - 20, -9.5 - z, z - 21)
    const w = smooth(-.5, .5, d)
    return depth(s, x, z, 0) * (1 - w) + depth(s, x, z, 1) * w
  }
  assert(Math.abs(blended(z + eps) - blended(z - eps)) < .0001)
  assert(blended(z + eps) > .004 && blended(z - eps) > .004)
})
