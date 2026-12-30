import assert from 'node:assert/strict'
import test from 'node:test'
import { Scene } from 'three'
import { motionTag } from '../gpu/motion-inputs.js'
import { TidePool } from '../src/tide-pool.js'
import { sandBounds } from '../src/wave-layout.js'
import { createSanderlings } from '../src/sanderlings.js'

test('the flock batches its rig, tracks wing spread in depth and marks motion reactive', () => {
  const scene = new Scene()
  const sand = new TidePool({ at: () => null }, false, sandBounds)
  const swash = { sand, sectors: { cove: true }, level: sand.level.bind(sand) }
  const flock = createSanderlings(scene, {}, swash, { birds: [], habitat: {} })
  sand.model.depth.fill(0.014, 0, sand.w * sand.h / 2)
  sand.time = 1
  sand.resolve()
  const observer = { x: -2, z: 6 }
  flock.step(1, observer)
  const meshes = scene.children.filter(m => m.visible)
  assert.equal(meshes.length, 11)
  for (const m of meshes) {
    assert(m.isInstancedMesh && m.instanceMatrix.array.every(Number.isFinite))
    assert.equal(motionTag(m), 0)
    assert(m.material.depthWrite && m.material.sunPass.depthWrite && !m.material.sunPass.colorWrite)
    assert.equal(m.material.vertexShader, m.material.sunPass.vertexShader)
    assert.equal(m.material.defines.WING, m.material.sunPass.defines.WING)
    assert(m.layers.isEnabled(1) && m.layers.isEnabled(2))
    assert(Object.keys(m.geometry.attributes).length + 2 <= 8)
  }
  const wing = meshes.find(m => m.material.defines.WING)
  const before = wing.instanceMatrix.version
  assert.equal(wing.count, 6)
  assert.equal(wing.instanceColor.getX(0), 0)
  const { x, z } = flock.birds[0]
  flock.step(1, { x, z })
  assert.equal(wing.instanceMatrix.version, before)
  flock.step(sand.time = 1.2, { x, z })
  assert(wing.instanceMatrix.version > before && wing.instanceColor.getX(0) > 0.5)
  assert(wing.instanceColor.getX(5) === 0)
  swash.sectors.cove = false
  flock.step(1.25, observer)
  assert(scene.children.every(m => !m.visible))
  swash.sectors.cove = true
  flock.step(sand.time = 2, observer)
  assert(wing.visible && wing.instanceColor.getX(0) === 0)
  flock.reset()
  assert(scene.children.every(m => !m.visible))
})
