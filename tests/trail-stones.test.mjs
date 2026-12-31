import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { land } from '../src/coast.js'
import { figOrchard } from '../src/figs.js'
import { geometry } from '../src/geometry.js'
import { prepareRock } from '../src/rock-shape.js'
import { limestoneSteps, stones, walkingSurface } from '../src/trail-stones.js'

test('the traveler follows the worn tread, including edge chips and overlapping stones', () => {
  const { p, indices } = limestoneSteps()
  const surface = prepareRock(geometry(p, indices))
  let shoulders = 0
  for (const stone of stones) {
    for (const [a, b] of stone.rim) {
      for (const t of [0.15, 0.82, 0.94, 1.01]) {
        const x = stone.x + t * (a - stone.x)
        const z = stone.z + t * (b - stone.z)
        const soil = land(x, z)
        const hit = surface.height(x, z)
        if (hit > soil && hit < stone.top - 0.01) shoulders++
        // The renderer rounds the survey positions to Float32.
        assert(Math.abs(Math.max(soil, hit) - walkingSurface(x, z)) < 0.0005)
      }
    }
  }
  assert(shoulders > stones.length)
})

test('fig boulders share the limestone draw and have usable UVs across the cap', () => {
  // Actual host below the turn at station 626, clear of both trail segments.
  const x = 532.001, z = 49.717
  const objects = []
  const env = {
    colliders: [],
    material: (name, flags) => ({ name, flags }),
    add(geometry, material) {
      const object = { geometry, material, userData: {} }
      objects.push(object)
      return object
    },
  }
  const report = figOrchard(env, [{ x, z, y: land(x, z), h: 15, a: 1 }])
  assert.equal(report.boulders, 1)
  const rocks = objects.filter((o) => o.material.flags.includes('LIMESTONE'))
  assert.equal(rocks.length, 1)
  const { index, attributes } = rocks[0].geometry
  const a = new T.Vector2()
  const b = new T.Vector2()
  const c = new T.Vector2()
  for (let i = 0; i < index.count; i += 3) {
    a.fromBufferAttribute(attributes.uv, index.getX(i))
    b.fromBufferAttribute(attributes.uv, index.getX(i + 1))
    c.fromBufferAttribute(attributes.uv, index.getX(i + 2))
    assert(Math.abs(b.sub(a).cross(c.sub(a))) > 1e-6)
  }
})
