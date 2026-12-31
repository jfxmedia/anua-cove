import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { motionTag } from '../gpu/motion-inputs.js'
import { distantForest, crownBlend, midstoryEnd } from '../src/distant-forest.js'
import { scenery } from '../src/geometry.js'
import { batchPalms, palms } from '../src/vegetation.js'
import { land, rng } from '../src/coast.js'
import { pachira } from '../src/pachira.js'
import { sceneryVisibility } from '../src/visibility.js'

async function scan(id) {
  const file = await readFile(new URL('../public/assets/' + id + '.glb', import.meta.url))
  const data = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength)
  return (await new GLTFLoader().parseAsync(data, '')).scene.children[0].geometry
}
const leaves = pachira(await scan('leaves-lo'), await scan('tree-lo'), false)
const tint = [0.83, 1, 0.75]
function scene() {
  const world = new T.Scene()
  const loaded = { tex: {}, meshes: { 'leaves-lo': leaves } }
  const env = scenery(world, { multisample: { value: true } }, loaded, {}, [], false)
  return { world, env, distant: distantForest(env) }
}

test('distant crowns cover the roof, sides and underside of a planted tree without duplicating its physics', () => {
  const { world, env, distant } = scene()
  distant.tree('leaves-lo', 0, 0, 0, 12, 14, 16, 0, tint, true)
  distant.ramon(15, 0, 0, 13, 0.6, tint)
  distant.finish()
  assert.equal(env.colliders.length, 0)
  for (const mesh of world.children) {
    assert.equal(mesh.layers.isEnabled(1), false)
    assert.equal(mesh.layers.isEnabled(2), true)
    assert.equal(motionTag(mesh), 0)
    assert(mesh.geometry.index.count <= 40 * 3)
    assert(mesh.geometry.attributes.normal.array.every(Number.isFinite))
    const center = new T.Vector3().setFromMatrixPosition(new T.Matrix4().fromArray(mesh.instanceMatrix.array))
    center.y = 10
    center.x += 0.8
    for (const [x, y, z] of [[0, 90, 0], [0, -90, 0], [90, 0, 0], [0, 0, -90]]) {
      const offset = new T.Vector3(x, y, z)
      const ray = new T.Raycaster(center.clone().add(offset), offset.negate().normalize())
      const hits = ray.intersectObject(mesh).filter(hit => hit.uv.x < 0.5)
      assert(hits.length >= 2, mesh.name + ' should enclose a crown from each direction')
    }
  }
})

test('mature trees and saplings stay paired across cuts, high rocks, first turns and both profiles', () => {
  for (const mature of [true, false]) {
    const { world, env, distant } = scene()
    const reach = mature ? 66 : 38
    const args = ['leaves-lo', 0, 0, 0, 11, 14, 13, 0.18, tint]
    const detail = env.material('pachira', ['FOLIAGE', 'RANGE_FADE', 'TREE_ORIGIN', 'COMPOUND'])
    env.batch(args[0], detail, ...args.slice(1), true, false)
    env.flush(reach)
    distant.tree(...args, mature)
    distant.finish()
    const [near, far] = world.children
    assert.deepEqual(far.instanceMatrix.array, near.instanceMatrix.array)
    assert.deepEqual(far.instanceColor.array, near.instanceColor.array)
    assert.equal(far.userData.minRange, reach * crownBlend)
    const visibility = sceneryVisibility(world, new T.Vector3(0, 1, 0))
    const eye = new T.PerspectiveCamera(70, 1, 0.035, 1100)
    for (const reduced of [false, true]) {
      for (const distance of [550, 220, 66, 58, 48, 38, 32, 10, 97, 58, 10, 550]) {
        eye.position.set(0, 0, distance)
        if (distance === 97) eye.position.set(0, 97, 0)
        eye.lookAt(0, 6, 0)
        eye.updateMatrixWorld()
        visibility.cameras(eye, eye, true, null, eye.position, reduced)
        visibility.prepare(eye, 2)
        assert.equal(far.count, 1)
        assert.equal(far.userData.fadeSphere.w, 0)
        visibility.prepare(eye, 0)
        assert.deepEqual(near.userData.fadeSphere.toArray(), far.userData.fadeSphere.toArray())
        if (distance <= reach) assert.equal(near.count, 1)
        if (distance >= reach * crownBlend) assert.equal(far.count, 1)
        if (distance === 10) assert.equal(far.count, 0)
        eye.rotateY(Math.PI)
        eye.updateMatrixWorld()
        visibility.cameras(eye, eye, false, null, eye.position, reduced)
        visibility.prepare(eye, 0)
        assert.equal(near.count + far.count, 0)
      }
    }
    visibility.dispose()
  }
})

test('a returning camera restores original instance IDs after the reflected pass and a relocation', () => {
  const { world, distant } = scene()
  for (let i = 0; i < 259; i++) {
    const x = i < 256 ? 0 : 480
    distant.tree('leaves-lo', x, 0, -90, 10, 12, 14, i, tint, true)
  }
  distant.finish()
  const selection = new Uint32Array(18)
  const vis = sceneryVisibility(world, new T.Vector3(0, 1, 0), true, {
    register: () => selection, dispose() {},
  })
  const eye = new T.PerspectiveCamera(65, 1, 0.035, 1100)
  vis.prepareAll(0)
  assert.equal(world.children[0].count, 259)
  for (const x of [0, 480, 0]) {
    eye.position.set(x, 5, 0)
    eye.updateMatrixWorld()
    vis.cameras(eye, eye, true)
    for (const layer of [2, 0]) {
      vis.prepare(eye, layer)
      assert.equal(selection[1], x === 0 ? 0xffffffff : 0)
      assert.equal(selection[17], x === 0 ? 0 : 7)
      assert.equal(world.children[0].count, x === 0 ? 256 : 3)
    }
  }
  vis.dispose()
})

test('midstory clumps retain a real root and dune scrub follows the shorter handheld blade reach', () => {
  const { world, distant } = scene()
  distant.shrub(0.1, 0, -20, 1.8, 1.2, 0)
  distant.shrub(0.5, 0, -20, 1.1, 1.6, 0.3)
  distant.scrub(0, 0, -20, 2.1, 1.8, 1.4, tint)
  distant.finish()
  const bed = world.getObjectByName('distant-midstory')
  const dune = world.getObjectByName('distant-scrub')
  assert.equal(bed.count, 1)
  assert.equal(bed.instanceMatrix.array[12], 0.5)
  const eye = new T.PerspectiveCamera(65, 1, 0.035, 1100)
  const vis = sceneryVisibility(world, new T.Vector3(0, 1, 0))
  for (const reduced of [false, true]) {
    vis.cameras(eye, eye, true, null, eye.position, reduced)
    vis.prepare(eye, 2)
    assert.equal(dune.count, Number(reduced))
    vis.prepare(eye, 0)
    assert.equal(dune.count, Number(reduced))
    assert.equal(bed.count, 1)
  }
  eye.position.z = midstoryEnd
  eye.updateMatrixWorld()
  vis.cameras(eye, eye, false)
  vis.prepare(eye, 0)
  assert.equal(bed.count, 0)
  assert.equal(dune.count, 1)
  vis.dispose()
})

test('western foliage hands off in both passes while the bent coconut still reaches its fan', () => {
  const { world, env, distant } = scene()
  env.swash.brush = () => {}
  const palm = [3, 12, 8, -3, 2, 3.5]
  palms(env, [palm], rng(778), [], [], distant)
  const near = env.material('pachira', ['FOLIAGE', 'LOCAL_COLOR', 'COMPOUND', 'DOUBLE', 'RANGE_FADE', 'TREE_ORIGIN'])
  env.batch('leaves-lo', near, 0, 0, 12, 7, 7, 7, 1.2, tint)
  distant.western('leaves-lo', 0, 0, 12, 7, 1.2, tint)
  distant.finish(false)
  env.flush()
  const trunk = world.getObjectByName('distant-coconut-stems')
  const fan = world.getObjectByName('distant-coconut-fronds')
  assert.equal(trunk.count, 2)
  assert.equal(fan.count, 1)
  assert(fan.geometry.index.count / 3 <= 60)
  const matrix = new T.Matrix4()
  function point(mesh, i, h) {
    mesh.getMatrixAt(i, matrix)
    return new T.Vector3(0, h, 0).applyMatrix4(matrix)
  }
  assert(point(trunk, 0, 1).distanceTo(point(trunk, 1, 0)) < 0.00001)
  assert(point(trunk, 1, 1).distanceTo(point(fan, 0, 0)) < 0.00001)
  assert(point(fan, 0, 0).distanceTo(new T.Vector3(0, land(3, 12) - 0.17 + 8, 14)) < 0.00001)
  const vis = sceneryVisibility(world, new T.Vector3(0, 1, 0))
  const eye = new T.PerspectiveCamera(65, 1, 0.035, 1100)
  for (const distance of [30, 170, 500, 170, 30]) {
    eye.position.set(0, 4, 12 + distance)
    eye.updateMatrixWorld()
    vis.cameras(eye, eye, true)
    for (const layer of [2, 0]) {
      vis.prepare(eye, layer)
      for (const m of world.children) {
        const expected = m.material.defines.DISTANT ? distance > 140 : distance < 200
        assert.equal(m.visible, expected, m.name + ' at ' + distance)
      }
    }
  }
  vis.dispose()
})

test('western palm tiles share two draws and keep original waterline cells and frond bends', () => {
  const { world, env, distant } = scene()
  env.swash.brush = () => {}
  palms(env, [[-12, 7, 8, 2, 1, 3], [12, 9, 10, 1, 2, 4], [3, 28, 7, -1, 0, 2]], rng(778), [], [], distant)
  const original = [...world.children]
  const trunks = original.filter(m => m.material.defines.COCONUT)
  const crowns = original.filter(m => m.material.defines.FROND)
  const indices = trunks.map(m => m.geometry.index.array.slice())
  assert.equal(trunks.length, 3)
  batchPalms(world, env)
  const render = world.children.filter(m => m.layers.isEnabled(0))
  assert.equal(render.length, 2)
  for (const mesh of render) {
    assert.equal(mesh.userData.waterContact, false)
    assert(mesh.layers.isEnabled(1) && mesh.layers.isEnabled(2))
    const parts = mesh.material.defines.FROND ? crowns : trunks
    assert.equal(mesh.geometry.index.count, parts.reduce((n, m) => n + m.geometry.index.count, 0))
    for (const [name, attribute] of Object.entries(mesh.geometry.attributes)) {
      let start = 0
      for (const part of parts) {
        const a = part.geometry.attributes[name].array
        assert.deepEqual(attribute.array.subarray(start, start + a.length), a)
        start += a.length
      }
    }
  }
  const vis = sceneryVisibility(world, new T.Vector3(0, 1, 0), true)
  const camera = new T.PerspectiveCamera(65, 1, .035, 1100)
  for (const z of [60, 400, 60]) {
    camera.position.set(0, 4, z)
    camera.updateMatrixWorld()
    vis.cameras(camera, camera, true)
    vis.prepare(camera, 0)
    for (const m of render) assert.equal(m.visible, z === 60)
  }
  for (const [i, trunk] of trunks.entries()) {
    assert.equal(trunk.parent, world)
    assert.equal(trunk.layers.mask, 0)
    assert.equal(trunk.visible, false)
    assert.deepEqual(trunk.geometry.index.array, indices[i])
  }
  vis.dispose()
})
