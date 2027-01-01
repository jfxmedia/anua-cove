import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { swellTest } from './swell-fixture.mjs'
import { Swash } from '../src/swash.js'
import { SurfaceMemory } from '../src/impressions.js'
import { soundScene } from '../src/sound-scene.js'
import { pages, shorePagesGLSL } from '../src/shore-pages.js'
import { land, smooth } from '../src/coast.js'
import { maxRimWidth } from '../src/runup-edge.js'
import { wakeSolve } from '../src/wake-field.js'

function sample(s, x, z, layer, c, field = s.contact.signal) {
  const p = pages[layer], w = s.w, h = w * .75
  const u = (x - p.left) * w / p.span - .5, v = (z - p.south) * w / p.span - .5
  const ix = Math.floor(u), iy = Math.floor(v), fx = u - ix, fy = v - iy
  let value = 0
  for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
    const at = 4 * (layer * w * h + (iy + j) * w + ix + i) + c
    value += field[at] * (i ? fx : 1 - fx) * (j ? fy : 1 - fy)
  }
  return value
}
function depth(s, x, z, layer) {
  return (sample(s, x, z, layer, 0) - 128) / 312 - (sample(s, x, z, layer, 2) * 1.12 / 255 - .66)
}
test('both interacting wave solvers use the blended overlapping survey', () => {
  const wavelets = readFileSync(new URL('../src/wavelets.js', import.meta.url), 'utf8')
  assert.match(wavelets, /vec4 signal=shoreRead\(sea,p,0\.\)/)
  assert.match(wakeSolve, /ShoreLookup lookup=shoreLookup\(p\)/)
  assert.match(wakeSolve, /bool offshore=shoreMask\(lookup\.primary\)<\.001/)
  assert.match(wakeSolve, /vec4 seaCell=shoreRead\(sea,lookup,0\.\)/)
  assert.match(wakeSolve, /stream=offshore\?vec2\(0\.\):\(shoreRead\(currents,lookup,0\.\)/)
  assert.match(shorePagesGLSL, /smoothstep\(-\.5,\.5,d\)/)
  assert.match(shorePagesGLSL, /if\(d<=-\.5\)return textureLod/)
  assert.match(shorePagesGLSL, /if\(d>=\.5\)return other/)
})

swellTest('roaming shore depth, wake current and wet steps stay continuous at the 9.5m survey transition', () => {
  const s = new Swash(true, true)
  s.flow.bake()
  s.installPool(true)
  const player = { x: 17, z: -8, y: 1 }
  for (let i = 0; i <= 7; i++) s.update(i / 15, 12, player)
  assert(s.kernel && s.windowActive)
  // With the coastal shelves in the swell field the dry margin lies 2 cm farther east.
  const x = 17.07, z = -9.5, eps = .00001
  // The two independently solved and sampled pages disagree at this
  // real shoreline point. A hard selection abruptly dries the wave cell.
  const before = depth(s, x, z + eps, 0), after = depth(s, x, z - eps, 1)
  assert(before < .004 && after > .004 && after - before > .03, JSON.stringify({before, after}))
  const blended = (z, read) => {
    const d = Math.max(Math.abs(x) - 20, -9.5 - z, z - 21)
    const w = smooth(-.5, .5, d)
    return read(s, x, z, 0) * (1 - w) + read(s, x, z, 1) * w
  }
  assert(Math.abs(blended(z + eps, depth) - blended(z - eps, depth)) < .0001)
  // Both points are wet enough for localWater to advect air and momentum.
  assert(blended(z + eps, depth) > .006 && blended(z - eps, depth) > .006)
  const hard = [], continuous = []
  for (const c of [0, 1]) {
    const speed = (s, x, z, layer) => (sample(s, x, z, layer, c, s.current) - 128) / 80
    hard.push(speed(s, x, z + eps, 0) - speed(s, x, z - eps, 1))
    continuous.push(blended(z + eps, speed) - blended(z - eps, speed))
  }
  assert(Math.hypot(...hard) > .3)
  assert(Math.hypot(...continuous) < .0001)

  // The receding lip reaches this east-facing strip in only the outer
  // survey. Reconstruct its two physical footprints across the slope.
  for (let i = 8; i <= 14; i++) s.update(i / 15, 12, player)
  const toe = 17.47
  assert(s.level(toe, z, 14 / 15) < land(toe, z))
  function rim(layer, at) {
    const { left, span } = pages[layer]
    const dx = span / s.w, u = (toe - left) / dx - .5
    const base = left + (Math.floor(u) + .5) * dx
    const [a, b, c, d] = [-1, 0, 1, 2].map(j => sample(s, base + j * dx, at, layer, 3, s.front) / 255)
    const sum = a + b + c + d
    const behind = (-a + c + 2 * d) / Math.max(.001, sum) * dx + base - toe
    const width = maxRimWidth * Math.min(1, sum)
    return smooth(0, Math.max(.44 * width, .004), Math.min(behind, width - behind))
  }
  const read = at => rim(0, at) * (1 - smooth(-.5, .5, z - at)) + rim(1, at) * smooth(-.5, .5, z - at)
  assert(rim(1, z - eps) - rim(0, z + eps) > .9)
  assert(Math.abs(read(z + eps) - read(z - eps)) < .0001)

  // The following ebb leaves unequal sand histories under one footprint.
  // The audible step and the water carried away must not jump at either
  // the survey boundary or a texel edge in a single survey.
  s.update(1, 12, player)
  const memory = new SurfaceMemory(s)
  for (const [u, v] of [[17.25, -9.5], [17.11, -8.5]]) {
    memory.reset()
    function foot(at, side) {
      const blend = smooth(-.5, .5, -9.5 - at)
      const home = sample(s, u, at, 0, 0, s.data), outer = sample(s, u, at, 1, 0, s.data)
      const expected = ((1 - blend) * home + blend * outer) / 255
      assert(Math.abs(s.sample(u, at) - expected) < 1e-6)
      memory.stepAt(u, at, 0, side, 1)
      const notes = []
      const bus = { play: (...args) => notes.push(args) }
      soundScene({ swash: s, colliders: [] }, player, bus, 42).footfall(u, at, 0, side, 1, 1)
      return notes[0][2]
    }
    assert(Math.abs(foot(v + eps, 1) - foot(v - eps, -1)) < .0001)
    assert.equal(memory.prints.length, 2)
    assert(Math.abs(memory.feet[0] - memory.feet[1]) < .0001)
    assert(Math.abs(memory.prints[0].shape - memory.prints[1].shape) < .0001)
  }
})

test('one returning drop seeds both sides of the blended shore, even during a survey', () => {
  const s = new Swash(false, true)
  let impulses = 0
  s.local = () => ({ splash() { impulses++ } })
  function impact(x, z, queued) {
    s.reset()
    if (queued) s.survey = { pipeline: true, bubbles: [], splashes: [] }
    s.bubbles(x, z, 1)
    if (queued) {
      const pending = s.survey
      s.survey = null
      s.replayImpacts(pending)
    }
    const home = sample(s, x, z, 0, 1, s.data), outer = sample(s, x, z, 1, 1, s.data)
    const weight = smooth(-.5, .5, Math.max(Math.abs(x) - 20, -9.5 - z, z - 21))
    return { home, outer, visible: (1 - weight) * home + weight * outer }
  }
  // The two pages have different texel footprints at this shallow site.
  // A change of ownership used to cut the initial signal from 41 to 17.
  const a = impact(15.14, -9.5 + 1e-6, false)
  const b = impact(15.14, -9.5 - 1e-6, true)
  assert(Math.abs(a.visible - b.visible) < .01, JSON.stringify({ a, b }))
  assert(a.home && a.outer && b.home && b.outer)
  assert.equal(impulses, 2)
  for (const [x, z] of [[20, 1], [-20, 1], [1, 21], [-20, -9.5]]) {
    const { home, outer } = impact(x, z, true)
    assert(home && outer)
  }
  assert.equal(impact(19.5, 1, false).outer, 0)
  assert.equal(impact(20.5, 1, false).home, 0)
})
