import test from 'node:test'
import assert from 'node:assert/strict'
import { Scene } from 'three'
import { impactSpray } from '../src/impact-spray.js'

const hit = { x: 0, y: 0.04, z: 0, t: 3, nx: 0, nz: 1, along: 0.5, power: 0.64 }

test('a crossing drifts sideways, a wall throws upward and a coincident rock fan only fires once', () => {
  const scene = new Scene()
  const spray = impactSpray(scene, {})
  const [mesh] = scene.children
  const { geometry } = mesh
  assert(!mesh.visible)
  spray.begin(3)
  spray.burst(hit)
  spray.burst({ ...hit, x: 1, wall: true })
  spray.rock({ ...hit, x: 1.08, lift: 1.5, fade: 0.75, vx: 0, vz: 1, spread: 0.5, width: 0.05 })
  spray.begin(3.125)
  spray.draw(hit)
  assert(mesh.visible)
  assert.equal(geometry.instanceCount, 2)
  const { source, jet, fan } = geometry.attributes
  assert.equal(source.getW(0), 0.125)
  assert.equal(fan.getX(0), -0.5)
  assert.equal(fan.getY(0), 0)
  assert(fan.getY(1) > 0 && jet.getW(1) > jet.getW(0))
  spray.begin(3.4)
  spray.draw(hit)
  assert.equal(geometry.instanceCount, 1)
  assert.equal(source.getX(0), 1)
  spray.begin(3.6)
  spray.draw(hit)
  assert(!mesh.visible)
})

test('fine spray shares one bounded draw, ignores weak or distant hits and clears on rewind', () => {
  const scene = new Scene()
  const spray = impactSpray(scene, {})
  const [mesh] = scene.children
  const { geometry } = mesh
  spray.begin(3)
  spray.burst({ ...hit, x: 10 })
  spray.burst({ ...hit, power: 0.01 })
  spray.draw(hit)
  assert.equal(geometry.instanceCount, 0)
  spray.reset()
  spray.begin(3)
  for (let i = 0; i < 50; i++) spray.burst({ ...hit, x: (i % 10) * 0.5, z: Math.floor(i / 10) })
  spray.draw(hit)
  assert.equal(scene.children.length, 1)
  assert.equal(geometry.instanceCount, 32)
  assert.equal(geometry.index.count / 6, 128)
  assert.equal(geometry.attributes.grain.version, 0)
  spray.begin(1)
  spray.draw(hit)
  assert(!mesh.visible)
})

test('off-camera fine spray stays alive and can reappear without another emission', () => {
  const scene = new Scene()
  const spray = impactSpray(scene, {})
  spray.begin(3)
  spray.burst(hit)
  spray.begin(3.1)
  const mesh = scene.children[0]
  spray.draw(hit, {
    intersectsSphere: (b) => {
      assert(b.radius > 0.15)
      return false
    },
  })
  assert(!mesh.visible)
  assert.equal(mesh.geometry.instanceCount, 0)
  spray.draw(hit, { intersectsSphere: () => true })
  assert.equal(mesh.geometry.instanceCount, 1)
  assert(Math.abs(mesh.geometry.attributes.source.getW(0) - 0.1) < 1e-6)
})
