import assert from 'node:assert/strict'
import test from 'node:test'
import { rate } from '../src/cascade.js'
import { cascadeSkin } from '../src/cascade-skin.js'
import { falls } from '../src/jungle-creek.js'

const skin = cascadeSkin()
const { path, position, surfaceAxis, flux } = skin.geometry.attributes
const { index, drawRange } = skin.geometry

// A single groove issuing three samples through the air. The middle
// section has both neighbours and can reach its full cross-section.
function section({ speed = 1.8, volume = .00006, lane = 1, offset = 0, skip = 0 } = {}) {
  const samples = []
  for (let j = 0; j < 3; j++) {
    const age = .3 + (j + (j ? skip : 0)) / rate
    samples.push(14.6 - j * .01, 1.7 - j * speed / rate, falls.z + (j === 1 ? offset : 0),
      .6, -speed, 0, j === 1 ? -lane : -1, .65, age, .75, .4, volume, .34)
  }
  skin.update(1, { tick: rate, inlet: 0, samples, film: { channels: [] }, events: [], obstacles: [], crowns: [] }, false)
  const rings = new Set(), links = new Map()
  let cut = false, solid = false
  for (let j = 0; j < drawRange.count; j += 3) {
    const i = index.getX(j)
    if (path.getY(i) <= 1) {
      if (flux.getY(i) >= 2) cut = true
      else solid = true
      continue
    }
    for (let k = 0; k < 3; k++) {
      const v = index.getX(j + k)
      assert([1.5, 1.75].includes(path.getY(v)))
      rings.add(v)
      const w = index.getX(j + (k + 1) % 3)
      if (!links.has(v)) links.set(v, [])
      links.get(v).push(w)
    }
  }
  const seen = new Set(), groups = []
  function visit(v) {
    if (seen.has(v)) return
    seen.add(v)
    for (const w of links.get(v)) visit(w)
  }
  for (const v of rings) {
    if (seen.has(v)) continue
    const start = seen.size
    visit(v)
    groups.push(seen.size - start)
  }
  return { rings: [...rings].sort((a, b) => a - b), cut, solid, groups }
}

test('a jet keeps depth and radial lighting as the camera turns, then contracts with speed and supply', () => {
  function radius(settings) {
    const { rings, cut, solid } = section(settings)
    assert.equal(rings.length, 18)
    if (!settings.volume) assert(cut && solid)
    else assert(!solid, 'the starved sheet can leave a narrow jet on its own')
    let depth = 0, width = 0
    for (const i of rings.slice(6, 12)) {
      const dx = surfaceAxis.getX(i), dy = surfaceAxis.getY(i), dz = surfaceAxis.getZ(i)
      assert(Math.abs(Math.hypot(dx, dy, dz) - 1) < 1e-6)
      assert(Math.abs(.6 * dx + (settings.speed ?? 1.8) * dy) < .00001)
      assert(Math.abs(flux.getZ(i) - .34) < .00001)
      depth = Math.max(depth, Math.abs(position.getX(i) - 14.59))
      width = Math.max(width, Math.abs(position.getZ(i) - falls.z))
    }
    assert(depth > width && width > .003)
    return width
  }
  const full = radius({})
  assert(radius({ speed: 3.2 }) < full)
  assert(Math.abs(radius({ volume: .000015 }) - .5 * full) < .000004)
})

test('separated lanes, dry intervals and a diverted stream do not grow a bridge', () => {
  // Each isolated volume tapers to its own ends. No triangle reaches
  // between those ends, even for two coincident source grooves.
  const volume = .00018
  assert.deepEqual(section({ volume, lane: 2 }).groups, [18, 18, 18])
  assert.deepEqual(section({ volume, offset: .08 }).groups, [18, 18, 18])
  assert.deepEqual(section({ volume, skip: 1 }).groups, [12, 18])
  assert.deepEqual(section({ volume: .00002, lane: 2 }).groups, [])
  assert.equal(section({ volume: 0 }).rings.length, 0)
  assert.deepEqual(section().groups, [18])
})
