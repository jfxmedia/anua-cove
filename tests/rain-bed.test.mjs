import test from 'node:test'
import assert from 'node:assert/strict'
import { land, pigments } from '../src/coast.js'
import { rainBed } from '../src/rain-bed.js'
import { groundLoad } from '../src/rain-cycle.js'

function survey(xs, zs, height, soil) {
  const count = xs.length * zs.length
  const array = new Float32Array(3 * count), paint = new Float32Array(3 * count)
  for (let i = 0; i < count; i++) {
    const x = xs[i % xs.length], z = zs[Math.floor(i / xs.length)], y = height(x, z)
    array.set([x, y, z], 3 * i)
    paint[3 * i] = soil ?? pigments(x, z, y)[0]
  }
  const chart = rainBed({ count, array }, xs.length, paint)
  return Array.from({ length: count }, (_, i) => {
    // Independently decode the exact bytes consumed by the terrain vertex.
    const code = Math.abs(chart[2 * i + 1])
    assert(Number.isInteger(code) && code < 2 ** 24)
    const sill = (code >>> 16) / 4000, supply = ((code >>> 8) & 127) / 2000
    const rise = load => supply * load * ((code & 32768) ? .38 + .62 * load : 1)
    const spill = chart[2 * i + 1] < 0
    return {
      x: array[3 * i], y: array[3 * i + 1], z: array[3 * i + 2],
      depth: load => Math.max(0, chart[2 * i] + Math.min(sill, rise(load))),
      flow: code & 255, spill, overflowing: load => spill && rise(load) > sill,
    }
  })
}

const xs = Array.from({ length: 13 }, (_, i) => i)
const zs = xs.slice(0, 9)
function hollow(x, z) {
  if (z === 4 && x === 5) return 1.002
  if (z === 4 && x === 6) return 1.006
  if (x >= 7) return 1 - .03 * (x - 6) + .018 * Math.abs(z - 4)
  return 1 + .019 * (Math.abs(z - 4) + Math.abs(x - 4))
}
test('rain fills to a common plane, then spills only through the low notch', () => {
  const sites = survey(xs, zs, hollow, 1)
  const low = sites[4 * xs.length + 4], shelf = sites[4 * xs.length + 5]
  assert.equal(low.depth(0), 0)
  assert(low.depth(.1) > 0 && low.depth(.1) < .006)
  assert(Math.abs(low.y + low.depth(.1) - shelf.y - shelf.depth(.1)) < 1e-6)
  assert.equal(low.depth(1), .006)
  const path = sites.filter(s => s.spill)
  assert(path.length >= 2)
  assert(path.every(s => s.z === 4 && s.x >= 5 && !s.overflowing(.1) && s.overflowing(.6)))
  assert(path.every(s => !s.overflowing(0)))
  assert(!sites.some(s => s.x > 6 && s.depth(1) > 0))
  const sand = survey(xs, zs, hollow, 0)
  assert(sand[4 * xs.length + 4].depth(.1) < low.depth(.1))
  assert(sand.every(s => !s.overflowing(.25)))
  assert(sand.some(s => s.overflowing(1)))
})

test('planes and open flats drain without phantom ponds or parallel streaks', () => {
  for (const fall of [0, .011, -.012]) {
    const sites = survey(xs.map(x => x * x / 80), zs, x => 1 + fall * x, 1)
    assert(sites.every(s => !s.spill && !s.depth(1) && !s.flow))
  }
})

test('the beach and forest survey both hold storm water and have distinct spill times', () => {
  const knots = (a, b, n, min, max) =>
    Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n).filter(x => x > min && x < max)
  const x = [...knots(-16, 16, 247, 12, 17), ...knots(16, 48, 94, 16, 22)]
  const beach = survey(x, knots(-10, 20, 245, -3, 8), land)
  const jungle = survey(knots(-16, 16, 247, -16, -9), knots(-10, 20, 245, 9, 18), land)
  const pocket = (sites, x, z) => sites.filter(p => Math.abs(p.x - x) < .7 && Math.abs(p.z - z) < .8)
  const shore = pocket(beach, 17.02, -.2), floor = pocket(jungle, -13.93, 13.27)
  for (const group of [shore, floor]) {
    assert(group.some(p => p.depth(groundLoad(300)) > .004))
    assert(group.some(p => p.overflowing(groundLoad(300))))
    assert(group.some(p => p.depth(groundLoad(340)) > .002))
    assert(group.every(p => !p.depth(groundLoad(120)) && !p.overflowing(groundLoad(120))))
  }
  assert(floor.some(p => p.overflowing(groundLoad(294))))
  assert(!shore.some(p => p.overflowing(groundLoad(294))))
})
