import assert from 'node:assert/strict'
import test from 'node:test'
import { Scene } from 'three'
import { cascadeFoam } from '../src/cascade-foam.js'
import { rate } from '../src/cascade.js'
import { land } from '../src/coast.js'
import { creekRows, creekWater } from '../src/creek-water.js'
import { ledgeWall } from '../src/falls-rock.js'
import { falls, landing, pool } from '../src/jungle-creek.js'
import { compile } from '../tools/gpu-shaders.mjs'

function run(stride) {
  const image = { width: 516, height: creekRows, data: new Uint8Array(516 * creekRows * 4) }
  const creek = creekWater({ image, userData: { updateRects: new Map() } })
  const foam = cascadeFoam(new Scene(), new Scene(), {}, creek)
  for (let i = 0; i <= 3 * rate; i += stride) {
    creek.advance(i / rate, pool)
    foam.step(i / rate, pool, true)
  }
  return { creek, ...foam }
}

test('live jets leave foam on both faces, push it below the moving pool and release bubbles', () => {
  const { creek, stats, surface, bubbles } = run(1)
  assert(stats.attached > 0 && stats.dives > stats.returns && stats.returns > 0)
  assert.equal(surface.geometry.instanceCount, 4 * stats.surface)
  assert.equal(bubbles.geometry.instanceCount, 4 * stats.submerged)
  const a = surface.geometry.attributes.parcel
  const faces = [0, 0]
  let emitted = 0, downstream = 0
  for (let j = 0; j < surface.geometry.instanceCount; j += 4) {
    const x = a.getX(j), y = a.getY(j), z = a.getZ(j)
    assert(Number.isFinite(x + y + z))
    assert(a.getW(j) > a.getW(j + 1) && a.getW(j + 1) > a.getW(j + 2))
    if (y > .7) {
      const stage = y > 1.4 ? 0 : 1
      if (Math.abs(x - ledgeWall(stage, y, z)) < .012) faces[stage]++
    } else {
      assert(Math.abs(y - creek.level(x, z, falls.y)) < 1e-5)
      if (x < landing - .4) downstream++
      else emitted++
    }
  }
  assert(faces.every(n => n > 0) && emitted > 0 && downstream > 0)
  const b = bubbles.geometry.attributes.parcel
  let depth = 0
  for (let j = 0; j < bubbles.geometry.instanceCount; j++) {
    const x = b.getX(j), y = b.getY(j), z = b.getZ(j)
    const h = creek.level(x, z, falls.y) - y
    assert(h > 0 && y > land(x, z))
    depth = Math.max(depth, h)
  }
  assert(depth > .05 && depth < .28)

  const slower = run(2)
  assert.deepEqual(stats, slower.stats)
  for (const key of ['surface', 'bubbles']) {
    const g = (key === 'surface' ? surface : bubbles).geometry
    const n = 4 * g.instanceCount
    const data = g.attributes.parcel.array.slice(0, n)
    slower.step(3, pool, true)
    assert.deepEqual(data, slower[key].geometry.attributes.parcel.array.slice(0, n))
  }
})

test('bounded impact history drains in calm water and resets on cuts or a layer change', () => {
  const cascade = { tick: 0, strikes: [] }
  const { step, reset, stats, surface, bubbles } = cascadeFoam(new Scene(), new Scene(), {}, {
    cascade, level: () => falls.y,
  })
  const hit = { stage: 2, x: landing, y: falls.y, z: falls.z, vx: -1, vy: -3, vz: 0, volume: .002, rough: 1 }
  function burst(tick) {
    cascade.tick = tick
    cascade.strikes = Array.from({ length: 16 }, () => ({ ...hit, i: tick }))
    step(tick / rate, pool, true)
  }
  for (let tick = 0; tick < 60; tick++) burst(tick)
  assert(stats.dives > 0 && stats.submerged > 0)
  assert(stats.surface + stats.submerged <= surface.geometry.attributes.parcel.count / 4)
  cascade.strikes.length = 0
  for (let tick = 60; tick < 210; tick++) {
    cascade.tick = tick
    step(tick / rate, pool, true)
  }
  assert(!surface.visible && !bubbles.visible)
  burst(3)
  assert(surface.visible && stats.dives === 0)
  // Outgoing pressure alone cannot pull a new patch down after the
  // jet has stopped. Old strikes can remain in the solver's history.
  cascade.tick = 9
  step(9 / rate, pool, true)
  assert.equal(stats.dives, 0)
  step(9 / rate, pool, false)
  assert(!surface.visible && !bubbles.visible)
  burst(30000)
  assert(surface.visible && !bubbles.visible)
  step(500, { x: 0, z: 0 }, true)
  assert.equal(surface.geometry.instanceCount, 0)
  burst(30001)
  reset()
  assert.equal(stats.surface + stats.attached + stats.submerged + stats.dives + stats.returns, 0)
})

test('instanced shells compile for the water pass and submerged air samples no attached depth', () => {
  const world = new Scene(), water = new Scene()
  const { surface, bubbles } = cascadeFoam(world, water, {}, {})
  assert.equal(surface.parent, water)
  assert.equal(bubbles.parent, world)
  for (const { geometry, material } of [surface, bubbles]) {
    assert(geometry.isInstancedBufferGeometry && geometry.index.count > 30)
    assert(material.transparent && material.depthTest)
    const { defines, vertexShader: vert, fragmentShader: frag } = material
    const { attributes, textures } = compile({ defines, vert, frag })
    for (const name of attributes) assert(geometry.attributes[name])
    const maps = textures.map(t => t.name)
    for (const key of ['islandSky', 'shadowTex', 'movingTex']) assert(maps.includes(key))
    assert.equal(maps.includes('depth'), material === surface.material)
    assert.equal(maps.includes('shoreBubbles'), material === surface.material)
  }
})
