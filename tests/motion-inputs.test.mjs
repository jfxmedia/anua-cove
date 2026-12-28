import assert from 'node:assert/strict'
import test from 'node:test'
import { Matrix4, Vector4, Quaternion, Vector3, PerspectiveCamera } from 'three'
import { motionTag, rigidReprojection, motionWGSL } from '../gpu/motion-inputs.js'

test('unknown, deforming, skinned and blended surfaces fail closed', () => {
  const mesh = (d = {}, options = {}) => ({
    material: { defines: d, depthWrite: true, depthTest: true, colorWrite: true },
    userData: {},
    ...options,
  })
  const hull = mesh({ MARISOL: 1 }),
    stone = mesh()
  const tag = (m) => motionTag(m, hull, stone)
  assert.equal(tag(hull), 2)
  assert.equal(tag(stone), 3)
  assert.equal(tag(mesh({ MARISOL: 1 }, { userData: { moving: true } })), 0) // rope, same material as hull
  for (const d of [{ GROUND: 1 }, { STONE: 1 }]) assert.equal(tag(mesh(d)), 1)
  for (const d of [
    {},
    { GROUND: 1, FLOOR_PATCH: 1 },
    { STONE: 1, RANGE_FADE: 1 },
    { SWARD: 1 },
    { GROUND: 1, FOLIAGE: 1 },
  ])
    assert.equal(tag(mesh(d)), 0)
  assert.equal(tag(mesh({ STONE: 1 }, { isSkinnedMesh: true })), 0)
})

test('moving rigid point projects to its actual previous pose, even with a moving camera', () => {
  const oldCam = new PerspectiveCamera(64, 1.1, 0.035, 425)
  oldCam.position.set(1.3, 2.1, 6)
  oldCam.lookAt(0, 0.35, 0)
  oldCam.updateMatrixWorld()
  const oldVP = new Matrix4().multiplyMatrices(oldCam.projectionMatrix, oldCam.matrixWorldInverse)
  const old = new Matrix4().makeRotationZ(0.17).setPosition(0.2, 0.24, -0.6)
  const now = new Matrix4().compose(
    new Vector3(0.61, 0.55, -0.71),
    new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -0.08),
    new Vector3(1, 1, 1),
  )
  const local = new Vector4(0.4, 0.27, 0.16, 1)
  const expected = local.clone().applyMatrix4(old).applyMatrix4(oldVP)
  const point = local.clone().applyMatrix4(now)
  const actual = point.clone().applyMatrix4(rigidReprojection(new Matrix4(), oldVP, old, now))
  assert(actual.sub(expected).length() < 1e-9)
  assert(point.applyMatrix4(oldVP).sub(expected).length() > 0.1)
})

test('motion, visibility and history field shader validates as WebGPU compute', async () => {
  const { translate } = await import('naga-wasm')
  const words = translate({ from: 'wgsl', source: motionWGSL, to: 'spirv' })
  assert.equal(words[0], 0x07230203)
})
