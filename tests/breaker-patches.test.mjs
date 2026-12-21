import assert from 'node:assert/strict'
import test from 'node:test'
import { Scene } from 'three'
import { land } from '../src/coast.js'
import { breakingFront } from '../src/breaking-front.js'
import { TidePool } from '../src/tide-pool.js'
import { sandBounds } from '../src/wave-layout.js'
import { breakerPatches } from '../src/breaker-patches.js'
import {
  breakerShader,
  verticesPerPatch,
  historySlots,
  portablePatchLimit,
  patchStride,
  trianglesPerPatch,
} from '../gpu/breaker-kernel.js'

test('breaker workgroup uses only flat 32-bit arrays within the 16 KiB WebGPU baseline', () => {
  // Backends can pad each element of a struct array to a 16-byte stride.
  // Round up each flat allocation separately as WebGPU requires.
  const fields = [...breakerShader.matchAll(/var\s*<workgroup>\s+\w+\s*:\s*([^;]+);/g)]
  assert(fields.length > 0)
  let bytes = 0
  for (const [, type] of fields) {
    const size = type.match(/^array<(?:atomic<[iu]32>|[fiu]32),\s*(\d+)>$/)
    assert(size, 'use flat workgroup storage for ' + type)
    bytes += Math.ceil((Number(size[1]) * 4) / 16) * 16
  }
  assert(bytes <= 16384, 'workgroup storage exceeds 16 KiB at ' + bytes + ' bytes')
})

function fixture(pools = {}, maxBreakers = portablePatchLimit) {
  const scene = new Scene(),
    uploads = []
  const water = { ...pools, level: (x, z) => 0.15 + 0.2 * x - 0.3 * z, rocks: { at: () => null } }
  const renderer = {
    capabilities: { maxBreakers },
    breakers: (fields) => ({
      update(data, n) {
        assert.deepEqual(fields.map((a) => a.itemSize), [3, 3])
        uploads.push(data.slice(0, n * patchStride))
      },
    }),
  }
  const patches = breakerPatches(renderer, scene, water)
  const [sheet] = scene.children
  assert.equal(scene.children.length, 1)
  assert(sheet.isMesh)
  return { patches, sheet, uploads, water }
}
const eye = { x: 0, z: -1 }
const hit = {
  ...eye,
  nx: 0,
  nz: 1,
  power: 0.82,
  incoming: 0.45,
  returning: 0.26,
  up: 0.22,
  drift: 0.13,
  roll: 0.74,
  along: 0.15,
}

test('a rising crest alone, one-sided flow, a dry bed or a rock cannot launch a collision sheet', () => {
  const { patches, uploads, water } = fixture()
  patches.begin(0, eye)
  for (const invalid of [
    { wall: true },
    { incoming: undefined, returning: undefined, up: 1.35 },
    { returning: 0 },
    { incoming: -0.45 },
    { drift: hit.incoming },
    { drift: -hit.returning },
    { x: 6 },
    { power: 0.01 },
    { incoming: 0.14, returning: 0.11, up: 0 },
    { nz: 0 },
  ])
    assert.equal(patches.collide({ ...hit, ...invalid }), false)
  water.rocks.at = () => [-1, 1]
  assert(!patches.collide(hit))
  water.rocks.at = () => null
  water.level = () => -10
  assert(!patches.collide(hit))
  patches.draw()
  assert.equal(uploads.length, 0)
  assert.equal(patches.count, 0)
})

test('a single connected mesh follows the solved seam across culling and ends on exposed sand', () => {
  const { patches, sheet, uploads, water } = fixture()
  const event = { ...hit }
  patches.begin(1, eye)
  assert(patches.collide(event))
  assert(!patches.collide(hit))
  assert(!patches.collide({ ...hit, x: 0.1 }))
  event.incoming = event.along = event.up = 0
  const camera = {
    projectionMatrix: { elements: [0, 0, 0, 0, 0, 1] },
    position: { distanceTo: () => 80 },
  }
  patches.draw(null, camera, 480)
  assert.equal(patches.count, 0)
  camera.position.distanceTo = () => 1
  patches.draw(null, camera, 480)
  assert.equal(patches.count, 1)
  assert.equal(verticesPerPatch, 2 * 3 * 16)
  assert.equal(sheet.geometry.attributes.position.count, portablePatchLimit * verticesPerPatch)
  assert(sheet.geometry.index.array instanceof Uint32Array)
  assert.equal(sheet.geometry.drawRange.count, trianglesPerPatch * 3)
  assert.deepEqual([...uploads[0].slice(16)], [0.45, 0.26, 0.15, 0.22].map(Math.fround))
  assert.equal(uploads[0][6], Math.fround(hit.roll))
  assert.equal(uploads[0][9], -1)
  assert.equal(uploads[0][11], Math.fround(hit.drift))
  assert.equal(uploads[0][13], Math.fround(-0.3))
  assert.equal(uploads[0][14], Math.fround(-0.2))
  patches.begin(1.06, eye)
  patches.draw({ intersectsSphere: () => false })
  assert(!sheet.visible)
  patches.begin(1.1, eye)
  patches.draw()
  patches.draw()
  assert.equal(uploads.length, 2)
  assert.deepEqual([...uploads[1].slice(9, 11)], [0, 9])
  assert.equal(uploads[1][12], Math.fround(water.level(-0.015, -1 + 0.013)))
  water.level = () => -10
  patches.begin(1.11, eye)
  patches.draw()
  assert.equal(uploads.length, 2)
  assert(!sheet.visible)
})

test('spacing follows the normal and tangential velocities of the moving meeting', () => {
  const { patches } = fixture()
  patches.begin(0, eye)
  assert(patches.collide({ ...hit, along: 1 }))
  patches.begin(0.21, eye)
  assert(!patches.collide({ ...hit, x: -0.21 }))
  assert(patches.collide(hit))
})

test('bounded sheet slots survive compaction, expire and restart cleanly after a seek', () => {
  const patchLimit = portablePatchLimit
  const { patches, uploads } = fixture()
  patches.begin(1, eye)
  assert(patches.collide(hit))
  patches.begin(1.2, eye)
  for (let i = 1; i < patchLimit; i++) assert(patches.collide({ ...hit, x: i * 0.3 }))
  patches.draw()
  assert.equal(patches.count, patchLimit)
  patches.begin(1.27, eye)
  patches.draw()
  assert.equal(patches.count, patchLimit - 1)
  // Render at the fractional time, resume from the last whole solver step.
  assert.deepEqual([...uploads[1].slice(8, 11)], [1, 0, Math.fround(6.3)])
  patches.begin(1.28, eye)
  patches.draw()
  assert.deepEqual([...uploads[2].slice(8, 11)], [1, 6, Math.fround(7.2)])
  patches.begin(0.4, eye)
  patches.draw()
  assert.equal(patches.count, 0)
  assert.equal(uploads.length, 3)
})

test('offscreen meetings leave room for a visible collision without increasing the dispatch limit', () => {
  const { patches, uploads } = fixture()
  patches.begin(1, eye)
  for (let i = 0; i < historySlots; i++) assert(patches.collide({ ...hit, x: i * 0.21 }))
  assert(!patches.collide({ ...hit, x: 0, z: -2 }))
  patches.draw({ intersectsSphere: (s) => s.center.x > (historySlots - 2) * 0.21 })
  assert.equal(patches.count, 1)
  assert.equal(uploads[0][8], historySlots - 1)
  patches.draw()
  assert.equal(patches.count, portablePatchLimit)
})

test('the expanded PC dispatch can draw every tracked impact without aliasing slots', () => {
  const { patches, sheet, uploads } = fixture({}, historySlots)
  patches.begin(1, eye)
  for (let i = 0; i < historySlots; i++) assert(patches.collide({ ...hit, x: i * 0.21 }))
  patches.draw()
  assert.equal(patches.count, historySlots)
  assert.equal(sheet.geometry.attributes.position.count, historySlots * verticesPerPatch)
  assert.equal(sheet.geometry.drawRange.count, historySlots * trianglesPerPatch * 3)
  assert.equal(sheet.geometry.index.count, sheet.geometry.drawRange.count)
  for (let i = 0; i < historySlots; i++) assert.equal(uploads[0][i * patchStride + 8], i)
  assert.equal(patches.setFullDetail(false), portablePatchLimit)
  patches.draw()
  assert.equal(patches.count, portablePatchLimit)
  assert.equal(patches.setFullDetail(true), historySlots)
  patches.draw()
  assert.equal(patches.count, historySlots)
  assert.equal(uploads[2][(historySlots - 1) * patchStride + 9], 0)
})

test('local grid pitch follows water depth and jet head, then stays fixed until retirement', () => {
  const { patches, uploads, water } = fixture()
  let depth = 0.02
  water.level = (x, z) => land(x, z) + depth
  patches.begin(1, eye)
  assert(patches.collide({ ...hit, up: 0 }))
  patches.draw()
  assert.equal(uploads[0][2], 0.5)
  depth = 0.19
  patches.begin(1.03, eye)
  assert(patches.collide({ ...hit, x: 0.4, up: 0 }))
  patches.draw()
  assert.equal(uploads[1][2], 0.5)
  assert.equal(uploads[1][patchStride + 2], 1)
  depth = 0.02
  patches.begin(1.06, eye)
  assert(patches.collide({ ...hit, x: 0.8, up: 1.15 }))
  patches.draw()
  assert(uploads[2][2 * patchStride + 2] > 1)
})

test('a solved spill overtakes a slower wet toe once and preserves the shallow-water volume', () => {
  const sand = new TidePool({ at: () => null }, false, sandBounds)
  const { patches, uploads } = fixture({ sand })
  breakingFront(new Scene(), { sand }, {})
  const { bed, depth, v } = sand.model
  const i = sand.index(eye.x, eye.z)
  bed.fill(0)
  depth.fill(0.035)
  depth[i - sand.w] = 0.054
  v[i - sand.w] = 0.62
  v[i + sand.w] = 0.1
  sand.time = 2
  const volume = sand.model.volume()
  sand.roller.feed(sand, i, 1)
  patches.begin(2.01, eye)
  patches.draw()
  assert.equal(patches.count, 1)
  assert.equal(uploads[0][10], Math.fround(0.9))
  assert.equal(uploads[0][11], Math.fround(0.36))
  assert.equal(uploads[0][17], Math.fround(-0.1))
  patches.begin(2.05, eye)
  patches.draw()
  assert.equal(patches.count, 1)
  assert.equal(sand.model.volume(), volume)
  patches.begin(2.4, eye)
  patches.draw()
  assert.equal(patches.count, 0)
  sand.time = 2.42
  v[i + sand.w] = 0.55
  sand.roller.feed(sand, i, 1)
  patches.begin(2.44, eye)
  patches.draw()
  assert.equal(patches.count, 0)
  sand.dispose()
})

test('spills share the impact budget and leave room for fresh backwash', () => {
  const layers = Array.from({ length: 6 }, (_, j) => ({
    t: 0.9 + j * 0.02,
    spill: { ...hit, x: 0.36 * j, returning: -0.05, drift: 0.25, drive: 0.6 },
  }))
  const { patches } = fixture({ spring: { churn: { layers, layer: layers.at(-1) } } })
  patches.begin(1, eye)
  assert(patches.collide({ ...hit, x: -0.4 }))
  patches.draw()
  assert.equal(patches.count, 5)
  patches.begin(1.01, eye)
  assert(patches.collide({ ...hit, x: -0.8 }))
  patches.draw()
  assert.equal(patches.count, 6)
  patches.reset()
  patches.begin(1.45, eye)
  patches.draw()
  assert.equal(patches.count, 0)
})
