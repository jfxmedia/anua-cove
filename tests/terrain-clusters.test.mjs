import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { grid, series } from '../src/geometry.js'
import { sceneryVisibility } from '../src/visibility.js'
import { tilePlan } from '../gpu/tiles.js'
import { reflectedLens } from '../src/reflection.js'

function fixture(xs, zs, surface, home = true) {
  const g = grid(xs, zs, surface)
  const defines = home ? { GROUND: 1, LOCAL_COLOR: 1 } : { HEADLAND: 1 }
  const mesh = new T.Mesh(g, new T.ShaderMaterial({ defines }))
  mesh.userData[home ? 'homeGridSize' : 'headlandGridSize'] = [xs.length, zs.length]
  mesh.layers.enable(2)
  const original = Array.from(g.index.array)
  const position = g.attributes.position.array.slice(), normal = g.attributes.normal.array.slice()
  const visibility = sceneryVisibility(mesh, new T.Vector3(0, 1, 0), true, null, false, true, true)
  const plan = tilePlan(mesh), dst = new Uint32Array(original.length)
  function read() {
    const src = g.index.array, result = []
    let prev = -1
    for (let i = 0; i < mesh._multiDrawCount; i++) {
      const start = mesh._multiDrawStarts[i] / src.BYTES_PER_ELEMENT
      assert(start > prev, 'sorted, disjoint, merged GPU spans')
      prev = start + mesh._multiDrawCounts[i]
      assert(prev <= src.length)
      result.push(...src.subarray(start, prev))
    }
    assert.equal(result.length, g.drawRange.count)
    assert.equal(mesh.visible, !!result.length)
    if (mesh._multiDrawCount > 1) {
      const { first, groups } = plan.update(dst.length)
      for (let j = 0; j < 3 * groups; j += 3)
        dst.set(src.subarray(plan.table[j], plan.table[j] + plan.table[j + 2]), plan.table[j + 1])
      assert.deepEqual(Array.from(dst.subarray(first, first + result.length)), result)
    }
    assert.deepEqual(g.attributes.position.array, position)
    assert.deepEqual(g.attributes.normal.array, normal)
    return result
  }
  function draw(camera, height, layer = 0, anchor = camera.position) {
    camera.updateMatrixWorld()
    const mirror = new T.PerspectiveCamera()
    reflectedLens()(camera, mirror, 0)
    visibility.cameras(camera, mirror, true, null, anchor, true, height)
    visibility.prepare(layer ? mirror : camera, layer)
    return read()
  }
  return { draw, original, warm() { visibility.prepareAll(0); return read() } }
}

function topology(indices, columns) {
  const boundary = new Set(), triangles = [], spans = new Set()
  const z = i => Math.floor(i / columns)
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = indices.slice(i, i + 3)
    const x = j => j % columns
    assert((z(b) - z(a)) * (x(c) - x(a)) > (x(b) - x(a)) * (z(c) - z(a)), 'winding')
    triangles.push([a, b, c].join(','))
    spans.add(Math.max(x(a), x(b), x(c)) - Math.min(x(a), x(b), x(c)))
    for (const [j, k] of [[a, b], [b, c], [c, a]]) {
      if (!boundary.delete(k + ',' + j)) {
        assert(!boundary.has(j + ',' + k), 'duplicate edge')
        boundary.add(j + ',' + k)
      }
    }
  }
  return { boundary, triangles: triangles.sort(), spans }
}

test('mixed terrain levels close every edge and reuse resident GPU spans across a turn and mirror refresh', () => {
  const xs = series(-16, 16, 67).map(x => x + x * x / 90), zs = series(-30, 0, 51)
  // A flat ridge, a rough spine and a shoreline band on one continuous patch.
  const f = fixture(xs, zs, (x, z) => x < -4 ? 2 : x > 6 ? 0 : 2 + 0.5 * Math.sin(x * z))
  const inspect = src => topology(src, xs.length), full = inspect(f.original)
  assert.deepEqual(inspect(f.warm()).triangles, full.triangles)
  const camera = new T.PerspectiveCamera(70, 2, 0.035, 425)
  camera.position.set(0, 2, 90)
  const far = f.draw(camera, 1080)
  const mixed = inspect(far)
  assert(far.length < f.original.length)
  assert.deepEqual(mixed.boundary, full.boundary)
  assert(mixed.spans.has(1) && mixed.spans.has(4))
  const wet = t => t.split(',').some(v => xs[v % xs.length] > 6)
  assert.deepEqual(mixed.triangles.filter(wet), full.triangles.filter(wet))
  assert.deepEqual(f.draw(camera, 1080, 2), far)
  camera.rotation.y = Math.PI
  assert.equal(f.draw(camera, 1080).length, 0)
  camera.rotation.y = 0
  assert.deepEqual(f.draw(camera, 1080), far)
  // A nearby player keeps every original face even with a distant camera.
  const close = f.draw(camera, 1080, 0, new T.Vector3(0, 2, -15))
  assert.deepEqual(inspect(close).triangles, full.triangles)
  assert.deepEqual(inspect(f.draw(camera, 0)).triangles, full.triangles)
})

test('headland hierarchy responds to projected height error and retains a full near field', () => {
  const xs = series(-4, 4, 32), zs = series(-8, 0, 32)
  const f = fixture(xs, zs, (x, z) => 3 + 0.03 * (x * x + z * z), false)
  const camera = new T.PerspectiveCamera(60, 1.5, 0.035, 425)
  camera.position.set(0, 3, 80)
  const coarse = f.draw(camera, 240)
  assert(topology(coarse, 33).spans.has(8))
  const medium = f.draw(camera, 1800)
  assert(medium.length > coarse.length && medium.length < f.original.length)
  assert.deepEqual(topology(medium, 33).boundary, topology(f.original, 33).boundary)
  camera.position.z = 10
  assert.deepEqual(topology(f.draw(camera, 240), 33).triangles, topology(f.original, 33).triangles)
})

test('cluster hysteresis never holds a one-pixel height error', () => {
  const xs = series(-1, 1, 8), zs = series(-2, 0, 8)
  const f = fixture(xs, zs, (x, z) => 2 + (x === 0 && z === -0.75 ? 1 / 8 : 0))
  const camera = new T.PerspectiveCamera(90, 1, 0.035, 425)
  camera.position.set(0, 2, 64)
  const count = h => f.draw(camera, h).length
  assert.equal(count(900), f.original.length)
  const reduced = count(700)
  assert(reduced < f.original.length)
  assert.equal(count(900), reduced)
  assert.equal(count(1025), f.original.length)
})
