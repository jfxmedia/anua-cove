import assert from 'node:assert/strict'
import test from 'node:test'
import { Scene } from 'three'
import { breakerPatches } from '../src/breaker-patches.js'
import { particlesPerPatch, patchLimit, patchStride, trianglesPerPatch } from '../gpu/breaker-kernel.js'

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
const release = (p, x = 0) => p.release(x, -1, 0.065, 0, 1, 0.8, 0.45, 0.54)

test('lip patches draw only the connected mesh, track the face and sleep between breakers', () => {
  const { patches, sheet, uploads, water } = fixture()
  patches.begin(0, eye)
  patches.draw()
  assert.equal(uploads.length, 0)
  patches.begin(1, eye)
  assert(release(patches))
  assert(!release(patches, 0.1))
  patches.draw({ intersectsSphere: () => false })
  assert.equal(uploads.length, 0)
  patches.draw()
  assert.equal(sheet.geometry.attributes.position.count, patchLimit * particlesPerPatch)
  assert(sheet.geometry.index.array instanceof Uint32Array)
  assert.equal(sheet.geometry.drawRange.count, trianglesPerPatch * 3)
  assert.equal(uploads[0][9], -1)
  assert.equal(uploads[0][11], Math.fround(0.54))
  assert(Math.abs(uploads[0][13] + 0.3) < 1e-6)
  assert(Math.abs(uploads[0][14] + 0.2) < 1e-6)
  patches.begin(1 + 1 / 30, eye)
  patches.draw()
  patches.draw()
  assert.equal(uploads.length, 2)
  assert.deepEqual([...uploads[1].slice(9, 11)], [0, 3])
  assert(Math.abs(uploads[1][12] - water.level(0, -1 + 0.54 / 30)) < 1e-6)
  water.level = () => -10
  patches.begin(1.05, eye)
  patches.draw()
  assert.equal(uploads.length, 2)
  assert(!sheet.visible)
})

test('a small detached tip starts at the falling lip and respects opposing flow', () => {
  const { patches, uploads, water } = fixture()
  const level = water.level(0, -1)
  patches.begin(0, eye)
  assert(patches.release(0, -1, 0.03, 0, 1, 0.6, level + 0.024, 0))
  patches.draw()
  assert(Math.abs(uploads[0][1] - level - 0.024) < 1e-6)
  assert.equal(uploads[0][11], 0)
  assert.equal(uploads[0][12], Math.fround(level))
})

test('bounded patch slots survive compaction, expire and restart cleanly after a seek', () => {
  const { patches, uploads, water } = fixture()
  patches.begin(1, eye)
  assert(!patches.release(0, -1, 0.02, 0, 1, 1))
  water.rocks.at = () => [-1, 1]
  assert(!release(patches))
  water.rocks.at = () => null
  assert(release(patches))
  patches.begin(1.2, eye)
  for (let i = 1; i < patchLimit; i++) assert(release(patches, i * 0.3))
  assert(!release(patches))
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

test('offscreen waves leave room for a visible break without increasing the dispatch limit', () => {
  const { patches, uploads } = fixture()
  patches.begin(1, eye)
  for (let i = 0; i <= patchLimit; i++) assert(release(patches, i * 0.3))
  patches.draw({ intersectsSphere: (s) => s.center.x > (patchLimit - 1) * 0.3 })
  assert.equal(patches.count, 1)
  assert.equal(uploads[0][8], patchLimit)
  patches.draw()
  assert.equal(patches.count, patchLimit)
})

test('opposing shallow sheets share the lip slots and resume their own clock after culling', () => {
  const { patches, uploads, water } = fixture()
  const hit = {
    x: 0,
    y: 0.45,
    z: -1,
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
  patches.begin(1, eye)
  for (const invalid of [
    { wall: true },
    { returning: 0 },
    { incoming: -0.45 },
    { x: 6 },
    { power: 0.01 },
  ])
    assert(!patches.collide({ ...hit, ...invalid }))
  water.rocks.at = () => [-1, 1]
  assert(!patches.collide(hit))
  water.rocks.at = () => null
  assert(patches.collide(hit))
  assert(!patches.collide(hit))
  assert(!release(patches))
  const camera = {
    projectionMatrix: { elements: [0, 0, 0, 0, 0, 1] },
    position: { distanceTo: () => 80 },
  }
  patches.draw(null, camera, 480)
  assert.equal(patches.count, 0)
  camera.position.distanceTo = () => 1
  patches.draw(null, camera, 480)
  assert.equal(patches.count, 1)
  assert.deepEqual([...uploads[0].slice(16)], [0.45, 0.26, 0.15, 0.22].map(Math.fround))
  assert.equal(uploads[0][6], Math.fround(hit.roll))
  assert.equal(uploads[0][11], Math.fround(hit.drift))
  assert.equal(uploads[0][9], -1)
  patches.begin(1.1, eye)
  patches.draw(null, camera, 480)
  assert.deepEqual([...uploads[1].slice(9, 11)], [0, 9])
  assert.equal(uploads[1][12], Math.fround(water.level(-0.015, -1 + 0.013)))
  patches.begin(1.31, eye)
  patches.draw()
  assert.equal(patches.count, 0)
})
