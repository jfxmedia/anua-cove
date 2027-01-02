import assert from 'node:assert/strict'
import test from 'node:test'
import { Group, Matrix4, MeshBasicMaterial, Vector3 } from 'three'
import { parameters } from '../gpu/buffers.js'
import { perchingDraw } from '../src/perching-draw.js'
import { poseRiverBird } from '../src/river-bird-pose.js'
import { riverBirdModel } from '../src/river-bird-model.js'
import { poseTody, todyModel } from '../src/tody-model.js'

const parts = rig => rig.root.getObjectsByProperty('isMesh', true)
const identity = new Matrix4()

// Rigid pieces must survive a nonzero spread on the same draw as the wings.
function checkGeometry(rig, geometry) {
  const a = geometry.attributes
  assert.equal(a.sheen.itemSize, 4)
  assert.equal(a.joint.itemSize, 1)
  let base = 0, index = 0
  for (const [joint, part] of parts(rig).entries()) {
    const g = part.geometry, src = g.attributes
    for (let i = 0; i < g.index.count; i++) {
      assert.equal(geometry.index.getX(index++), base + g.index.getX(i))
    }
    for (let i = 0; i < src.position.count; i++) {
      const j = base + i
      assert.equal(a.joint.getX(j), joint)
      assert.equal(a.sheen.getX(j), src.sheen.getX(i))
      for (let k = 0; k < 3; k++) {
        for (const name of ['position', 'normal', 'pigment', 'uv']) {
          if (k < src[name].itemSize) assert.equal(a[name].getComponent(j, k), src[name].getComponent(i, k))
        }
        const folded = src.foldedPosition ?? src.position
        const normal = src.foldedPosition ? src.sheen.getComponent(i, k + 1) : src.normal.getComponent(i, k)
        assert.equal(a.foldedPosition.getComponent(j, k), folded.getComponent(i, k))
        assert.equal(a.sheen.getComponent(j, k + 1), normal)
      }
    }
    base += src.position.count
  }
  assert.equal(geometry.index.count, index)
  assert.equal(a.position.count, base)
}

function checkPose(mesh, rig, bird, tone) {
  assert(mesh.isInstancedMesh && mesh.visible)
  assert.equal(mesh.count, 1)
  const matrix = new Matrix4()
  mesh.getMatrixAt(0, matrix)
  assert(matrix.equals(identity) && mesh.matrixWorld.equals(identity))
  const joints = mesh.material.uniforms.birdPose.value
  assert.equal(joints.length, 14)
  assert.equal(mesh.material.sunPass.uniforms.birdPose.value, joints)
  assert(mesh.material.defines.PERCHING_RIG && mesh.material.sunPass.defines.PERCHING_RIG)
  const spread = rig.root.getObjectByName('Primaries').userData.spread
  const packed = new Vector3().fromBufferAttribute(mesh.instanceColor, 0)
  assert.deepEqual(packed.toArray(), [spread, tone, bird.wet].map(Math.fround))
  const p = new Vector3(), q = new Vector3()
  for (const [joint, part] of parts(rig).entries()) {
    assert.equal(joints[joint].elements[15], Number(part.visible))
    assert.equal(part.matrixWorld.elements[15], 1)
    if (!part.visible) continue
    assert(joints[joint].equals(part.matrixWorld), part.name)
    const { position, foldedPosition } = part.geometry.attributes
    for (let i = 0; i < position.count; i++) {
      p.fromBufferAttribute(position, i)
      if (foldedPosition) p.lerp(q.fromBufferAttribute(foldedPosition, i), 1 - spread)
      p.applyMatrix4(part.matrixWorld)
      assert(mesh.boundingSphere.distanceToPoint(p) < 1e-6, part.name)
    }
  }
}

test('two flycatchers share one sculpt with independent world poses, bounds and lid masks', () => {
  const world = new Group(), group = new Group(), material = new MeshBasicMaterial()
  const birds = [
    { x: 1, y: 1.6, z: 21, yaw: 1.2, feed: 1, blink: 0, wet: 0.31 },
    { x: -3, y: 2.4, z: 16, yaw: -0.4, air: 1, open: 0.72, phase: 1, bank: 0.4, blink: 1, wet: 0 },
  ]
  const rigs = birds.map(() => todyModel(group, material, { species: 'tody-flycatcher' }))
  const tones = [0, -0.024]
  const draw = perchingDraw(world, rigs, {}, 'Tody', tones)
  function frame(t) {
    rigs.forEach((rig, i) => {
      poseTody(rig, birds[i], t)
      rig.root.updateMatrixWorld(true)
    })
    draw.draw(birds)
    world.updateMatrixWorld(true)
  }
  frame(0)
  assert.equal(world.children.length, 2)
  const [a, b] = world.children
  assert.equal(a.geometry, b.geometry)
  checkGeometry(rigs[0], a.geometry)
  checkPose(a, rigs[0], birds[0], tones[0])
  checkPose(b, rigs[1], birds[1], tones[1])
  rigs[0].root.visible = false
  Object.assign(birds[1], { x: 5.2, y: 0.8, open: 1, phase: 3.4, blink: 0, wet: 0.74 })
  frame(1)
  assert(!a.visible)
  checkPose(b, rigs[1], birds[1], tones[1])
  draw.hide()
  assert(!a.visible && !b.visible)
  rigs[0].root.visible = true
  Object.assign(birds[0], { x: -5.3, feed: 0, blink: 1, state: 'hop', air: 1, open: 0.27 })
  frame(2)
  checkPose(a, rigs[0], birds[0], tones[0])
  checkPose(b, rigs[1], birds[1], tones[1])
})

test('a calling kiskadee draws the actual shoulder spread even with both feet planted', () => {
  const world = new Group()
  const rig = riverBirdModel(new Group(), new MeshBasicMaterial(), 'kiskadee')
  const bird = { x: 9, y: 3, z: 19, yaw: -1, open: 0, display: 0.81, gape: 0.72, wet: 0.12 }
  const draw = perchingDraw(world, [rig], {}, 'Kiskadee', [0.03])
  poseRiverBird(rig, bird, 3.1)
  rig.root.updateMatrixWorld(true)
  draw.draw([bird])
  const [mesh] = world.children
  assert(mesh.instanceColor.getX(0) > 0.4)
  checkPose(mesh, rig, bird, 0.03)
})

test('the GPU upload keeps four vec4 slots per joint and separate palettes for each bird', t => {
  const world = new Group(), group = new Group(), material = new MeshBasicMaterial()
  const birds = [
    { x: -3, y: 1.2, z: 19, yaw: -0.6, wet: 0, blink: 0 },
    { x: 4, y: 3, z: 22, yaw: 1.1, wet: 0.2, blink: 1, air: 1, open: 0.5, phase: 1.7 },
  ]
  const rigs = birds.map(b => {
    const rig = todyModel(group, material, b)
    poseTody(rig, b, 5)
    rig.root.updateMatrixWorld(true)
    return rig
  })
  perchingDraw(world, rigs, {}, 'Tody', [0, -0.024]).draw(birds)
  if (!globalThis.GPUBufferUsage) {
    globalThis.GPUBufferUsage = { UNIFORM: 64, COPY_DST: 8 }
    t.after(() => { delete globalThis.GPUBufferUsage })
  }
  let packed
  const uniforms = parameters({
    limits: { minUniformBufferOffsetAlignment: 256 },
    createBuffer: descriptor => descriptor,
    queue: {
      writeBuffer(buffer, offset, data, first, length) {
        packed = data.slice(first, first + length)
      },
    },
  })
  // The shader compiler reserves the first vec4 for frame settings.
  const program = { slots: 57, uniforms: [{ name: 'birdPose', slot: 1, count: 14 }] }
  const frame = { width: 960, height: 540, direction: 1 }
  const offsets = world.children.map(mesh => uniforms.write(program, mesh, frame))
  uniforms.upload()
  assert.notEqual(offsets[0], offsets[1])
  for (const [i, mesh] of world.children.entries()) {
    const start = offsets[i] / 4 + 4
    const palette = mesh.material.uniforms.birdPose.value
    const expected = new Float32Array(palette.flatMap(matrix => matrix.elements))
    assert.deepEqual(packed.slice(start, start + expected.length), expected)
  }
})
