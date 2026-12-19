import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { floorCell, trailFloor } from '../src/trail-floor.js'
import { sceneryVisibility } from '../src/visibility.js'

function setup() {
  const world = new T.Scene()
  const points = new T.Float32BufferAttribute([450, 20, 0, 570, 20, 0, 450, 20, 120, 570, 20, 120], 3)
  const floorPatches = [{ x: [450, 570], z: [0, 120], points }]
  const geometry = new T.BoxGeometry()
  const meshes = Object.fromEntries(
    ['stick0', 'stick1', 'stick2', 'chip0', 'chip1', 'fern-lo', 'arum-lo', 'calathea-lo'].map((id) => [
      id,
      geometry,
    ]),
  )
  const update = trailFloor(world, {
    floorPatches,
    meshes,
    material(name, flags) {
      const defines = Object.fromEntries(flags.map((flag) => [flag, 1]))
      const material = new T.ShaderMaterial({ name, defines })
      material.sunPass = { uniforms: {} }
      return material
    },
  })
  return { update, floorPatches, batches: world.children }
}

const all = { intersectsBox: () => true }

test('trail cells never drop an unfaded origin or retain a distant bed across a seam', () => {
  const { update, floorPatches, batches } = setup()
  const anchor = new T.Vector3()
  for (const x of [503.99, 504.01, 503.99]) {
    // Both the three and seven metre grids change columns at x=504.
    const eye = new T.Vector3(x, 21.6, 62)
    update(eye, all)
    const selected = new Set()
    for (const mesh of batches) {
      const { BRAKE, FOLIAGE } = mesh.material.defines
      const end = BRAKE ? 27.9 : FOLIAGE ? 11.92 : 7.8
      assert.equal(mesh.visible, mesh.count > 0)
      assert.deepEqual(mesh.material.sunPass.uniforms.floorEye.value, eye)
      for (let i = 0; i < mesh.count; i++) {
        anchor.fromArray(mesh.instanceMatrix.array, i * 16 + 12)
        assert(anchor.distanceTo(eye) < end + 0.03)
        selected.add(mesh.name + '/' + anchor.x + '/' + anchor.z)
      }
    }
    // Enumerate a larger neighborhood than the cache, independent of its column order.
    let expected = 0
    for (const size of [3, 7]) {
      const cx = Math.floor(x / size)
      const cz = Math.floor(eye.z / size)
      for (let i = cx - 5; i <= cx + 5; i++)
        for (let j = cz - 5; j <= cz + 5; j++)
          for (const { id, matrix } of floorCell(floorPatches, i, j, size === 7)) {
            const reach = size === 7 ? 27.9 : /^(leaf|drift|stick|chip)/.test(id) ? 7.8 : 11.92
            anchor.setFromMatrixPosition(matrix)
            if (anchor.distanceTo(eye) >= reach) continue
            const key = 'Trail floor ' + id + '/' + Math.fround(anchor.x) + '/' + Math.fround(anchor.z)
            assert(selected.has(key), key)
            expected++
          }
    }
    assert(expected > 500)
  }
})

test('changing a distant fern selection leaves nearby matrix and color buffers resident', () => {
  const { update, batches } = setup()
  const eye = new T.Vector3(510, 21.6, 60)
  update(eye, all)
  const versions = (mesh) => [mesh.instanceMatrix.version, mesh.instanceColor.version]
  const before = batches.map(versions)
  update(eye, all)
  assert.deepEqual(batches.map(versions), before)
  const count = () => batches.reduce((n, mesh) => n + mesh.count, 0)
  const full = count()
  update(eye, { intersectsBox: (box) => box.min.x < eye.x + 14 })
  assert(count() < full)
  update(eye, all)
  assert.equal(count(), full)
  for (const [i, mesh] of batches.entries())
    if (!mesh.material.defines.BRAKE) assert.deepEqual(versions(mesh), before[i])
})

test('a floor caster survives outside the frame only on the sunward side', () => {
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10)
  const sun = new T.Vector3(1, 1, 0).normalize()
  const visibility = sceneryVisibility(new T.Scene(), sun)
  visibility.cameras(camera, camera, false)
  const patch = new T.Box3(new T.Vector3(1.6, 0.5, -6), new T.Vector3(1.8, 0.9, -5))
  assert(!visibility.eye.intersectsBox(patch))
  // At x=0.9 the projected shadow falls near y=0, well inside the image.
  assert(visibility.floor.intersectsBox(patch))
  sun.x *= -1
  assert(!visibility.floor.intersectsBox(patch))
  patch.translate(new T.Vector3(-1.7, -0.5, 0))
  assert(visibility.floor.intersectsBox(patch))
  visibility.dispose()
})

test('removing one plant only uploads its replacement and a return restores the bed', () => {
  const { update, batches } = setup()
  const eye = new T.Vector3(510, 21.6, 60)
  update(eye, all)
  const mesh = batches.find((m) => m.material.defines.BRAKE && m.count > 4)
  const positions = () => Array.from({ length: mesh.count }, (_, i) =>
    Array.from(mesh.instanceMatrix.array.subarray(i * 16 + 12, i * 16 + 15)).join(','),
  )
  const before = positions()
  const placement = new T.Matrix4()
  mesh.getMatrixAt(0, placement)
  const target = mesh.geometry.boundingBox.clone().applyMatrix4(placement).getCenter(new T.Vector3())
  mesh.instanceMatrix.clearUpdateRanges()
  mesh.instanceColor.clearUpdateRanges()
  const center = new T.Vector3()
  update(eye, { intersectsBox: (box) => box.getCenter(center).distanceTo(target) > 0.001 })
  assert.deepEqual(positions().sort(), before.slice(1).sort())
  assert.deepEqual(mesh.instanceMatrix.updateRanges, [{ start: 0, count: 16 }])
  assert.deepEqual(mesh.instanceColor.updateRanges, [{ start: 0, count: 3 }])
  update(eye, all)
  assert.deepEqual(positions().sort(), before.sort())
})
