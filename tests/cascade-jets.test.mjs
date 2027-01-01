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
function section({ height = 1.7, speed = 1.8, volume = .00006, lane = 1, offset = 0, skip = 0 } = {}) {
  const samples = []
  for (let j = 0; j < 3; j++) {
    const age = .3 + (j + (j ? skip : 0)) / rate
    samples.push(14.6 - j * .01, height - j * speed / rate, falls.z + (j === 1 ? offset : 0),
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

test('a loose jet thins its sheet without draining a confluence or the film on stone', () => {
  function sheetLoad(count, supported, vy = -1.8) {
    const samples = []
    for (let j = 0; j < count; j++)
      samples.push(14.6, 1.7, falls.z, .6, vy, 0, supported ? j + 1 : -j, .65, .3, .75, .4, .00018 / count, .34)
    skin.update(1, { tick: rate, inlet: 0, samples, film: { channels: [] }, events: [], obstacles: [], crowns: [] }, false)
    let peak = 0, jet = false
    for (let j = 0; j < drawRange.count; j++) {
      const v = index.getX(j)
      if (path.getY(v) <= 1) peak = Math.max(peak, flux.getX(v))
      else if (path.getY(v) === 1.75) jet = true
    }
    if (!supported) assert(jet)
    return peak
  }
  const single = sheetLoad(1, false), paired = sheetLoad(2, false)
  assert(single > 0 && paired > 3 * single)
  assert(sheetLoad(1, true, -.68) < .4 * sheetLoad(2, true, -.68))
  assert.equal(sheetLoad(1, true, -.1), sheetLoad(2, true, -.1))
})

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

test('a fast fall reaches the pool through short connected facets without spanning a diversion', () => {
  const speed = 5.4, height = falls.y + 2 * speed / rate
  const { groups, rings } = section({ height, speed })
  assert.deepEqual(groups, [30], 'three samples with two intermediate rings')
  for (let i = 0; i < drawRange.count; i += 3) {
    if (path.getY(index.getX(i)) !== 1.5) continue
    for (let k = 0; k < 3; k++) {
      const a = index.getX(i + k), b = index.getX(i + (k + 1) % 3)
      assert.notEqual(a % 3, b % 3, 'wire edges keep distinct corner labels')
      assert(Math.hypot(position.getX(a) - position.getX(b), position.getY(a) - position.getY(b),
        position.getZ(a) - position.getZ(b)) <= .085)
    }
  }
  const landing = rings.slice(-6)
  assert(Math.min(...landing.map(i => position.getY(i))) <= falls.y + .001)
  assert(landing.every(i => flux.getX(i) > .7), 'the pool intercepts the full jet')
  assert.deepEqual(section({ height, speed, offset: .072, volume: .00002 }).groups, [])
})
