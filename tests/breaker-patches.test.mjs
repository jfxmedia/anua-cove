import assert from 'node:assert/strict'
import test from 'node:test'
import { Scene } from 'three'
import { breakerPatches } from '../src/breaker-patches.js'
import { verticesPerPatch, historySlots, patchLimit, patchStride, trianglesPerPatch } from '../gpu/breaker-kernel.js'

function fixture() {
  const scene = new Scene(),
    uploads = []
  const water = { level: (x, z) => 0.15 + 0.2 * x - 0.3 * z, rocks: { at: () => null } }
  const renderer = {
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
  assert.equal(sheet.geometry.attributes.position.count, patchLimit * verticesPerPatch)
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
  assert.equal(patches.count, patchLimit)
})
