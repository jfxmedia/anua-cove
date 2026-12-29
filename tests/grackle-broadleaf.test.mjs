import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { Line3, Object3D, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { broadleafCanopy } from '../src/grackle-broadleaf.js'
import { canopyIndex } from '../src/grackle-canopy.js'
import { pachira } from '../src/pachira.js'
import { ridgeTrees } from '../src/ridge-trees.js'

async function mesh(id) {
  const file = await readFile(new URL('../public/assets/' + id + '.glb', import.meta.url))
  const data = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength)
  return (await new GLTFLoader().parseAsync(data, '')).scene.children[0].geometry
}

test('the Pachira capsules follow both wood scans above the player colliders', async () => {
  const guide = await mesh('leaves-lo')
  for (const id of ['', '-lo']) {
    const bark = await mesh('tree' + id)
    const leaves = pachira(guide, bark, !id)
    const env = { meshes: { ['tree' + id]: bark, ['leaves' + id]: leaves } }
    broadleafCanopy(env, id, 50, 0, 50, 4, 1)
    assert.equal(env.birdCanopy, undefined)
    broadleafCanopy(env, id, 1, 0.6, 2, 4, 1)
    const tree = new Object3D()
    tree.position.set(1, 0.6, 2)
    tree.rotation.y = 1
    tree.scale.setScalar(4)
    tree.updateMatrix()
    const points = (g, i) =>
      new Vector3().fromBufferAttribute(g.attributes.position, i).applyMatrix4(tree.matrix)
    const wood = env.birdCanopy
      .filter((p) => p.kind === 'wood')
      .map(({ a, b, radius }) => ({
        line: new Line3().set(a, b),
        radius,
      }))
    const q = new Vector3()
    for (let i = 0; i < bark.attributes.position.count; i++) {
      const v = points(bark, i)
      assert(
        wood.some(
          ({ line, radius }) => line.closestPointToPoint(v, true, q).distanceTo(v) <= radius + 1e-6,
        ),
      )
    }
    const sprays = env.birdCanopy.filter((p) => p.kind === 'leaf')
    const n = id ? 3 : 5
    assert.equal(sprays.length * n * n, leaves.attributes.position.count)
    for (const [i, { a, b, c }] of sprays.entries()) {
      const first = i * n * n
      assert(points(leaves, first + (n - 1) / 2).distanceTo(a) < 1e-6)
      assert(points(leaves, first + n * n - n).distanceTo(b) < 1e-6)
      assert(points(leaves, first + n * n - 1).distanceTo(c) < 1e-6)
    }
  }
})

// A one metre straight exit must clear adjacent twigs and leaves even
// before the bird has finished pushing off its own shoot.
function hasExit({ clearance }, p) {
  for (let i = 0; i < 48; i++) {
    const bearing = (i * Math.PI) / 24
    for (let pitch = 0; pitch <= 1.4; pitch += 0.05) {
      let clear = true
      for (let j = 0; j <= 25; j++) {
        const d = j * 0.04
        const x = p.x + Math.sin(bearing) * d * Math.cos(pitch),
          z = p.z + Math.cos(bearing) * d * Math.cos(pitch),
          y = p.y + 0.09 + d * Math.sin(pitch)
        if (clearance(x, y, z, 0, d <= 0.2 ? p : null) < (d <= 0.2 ? 0.065 : 0.105)) {
          clear = false
          break
        }
      }
      if (clear) return true
    }
  }
  return false
}

test('actual sea grape leaves leave an approach to both feeding shoots', () => {
  const leaf = new Object3D()
  let leaves = 0
  const env = {
    colliders: [],
    meshes: {},
    floorPatches: [],
    material() {},
    flush() {},
    add() {
      return { userData: {} }
    },
    batch(id, material, x, y, z, sx, sy, sz, yaw, tint, cast, reflect, pitch) {
      if (!id.startsWith('ridge-1')) return
      leaves++
      leaf.position.set(x, y, z)
      leaf.scale.set(sx, sy, sz)
      leaf.rotation.set(0, yaw, pitch, 'YXZ')
      leaf.updateMatrix()
      const v = (i) =>
        new Vector3()
          .fromBufferAttribute(env.meshes[id].attributes.position, i)
          .applyMatrix4(leaf.matrix)
      const shape = env.birdCanopy.at(-1)
      assert.equal(shape.kind, 'leaf')
      assert(v(5).distanceTo(shape.a) < 1e-6)
      assert(v(7).distanceTo(shape.b) < 1e-6)
      assert(v(11).lerp(v(12), 0.5).distanceTo(shape.c) < 1e-6)
    },
  }
  ridgeTrees(env, null, true)
  assert.equal(leaves, 2080)
  const fruit = env.birdPerches.filter((p) => p.fruit)
  assert.equal(fruit.length, 2)
  const index = canopyIndex(env.birdCanopy)
  for (const site of fruit) {
    const support = env.birdCanopy.filter((p) => p.crown === site.crown && p.frond === site.frond)
    assert.equal(support.filter((p) => p.kind === 'leaf').length, 8)
    assert.equal(support.filter((p) => p.kind === 'wood').length, 2)
    const { x, y, z, yaw } = site
    const berry = { x: x + 0.115 * Math.sin(yaw), y: y + 0.086, z: z + 0.115 * Math.cos(yaw) }
    assert(!index.occluded({ x, y: y + 0.1, z }, berry, 0))
    assert(hasExit(index, site))
  }
})
