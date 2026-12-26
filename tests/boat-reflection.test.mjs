import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { land } from '../src/coast.js'
import { moor, reflectedCaster } from '../src/marisol.js'
import { boatNeedsMirror, mirrorHeight, reflectedLens } from '../src/reflection.js'
import { viewVolume } from '../src/visibility.js'

test('only phone adaptive can relax the boat override, and only when both views are clear', () => {
  for (const recent of [false, true]) for (const current of [false, true]) {
    assert.equal(boatNeedsMirror(false, true, recent, current), false)
    assert.equal(boatNeedsMirror(true, false, recent, current), true)
    assert.equal(boatNeedsMirror(true, true, recent, current), recent || current)
  }
})

test('runoff framing excludes the real hull and moving line but looking toward them does not', async () => {
  const file = await readFile(new URL('../public/assets/marisol.glb', import.meta.url))
  const { scene } = await new GLTFLoader().parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength), '')
  const meshes = [], model = scene.children[0].geometry
  const boat = moor({
    meshes: { marisol: model }, colliders: [], swash: { level: (x, z, t) => 0.14 * Math.sin(t + x * 0.15 + z * 0.1) },
    add: (g) => { const m = new T.Mesh(g); meshes.push(m); return m },
    material: () => null, mooring: { x: -16.9, y: 1.76, z: -4.63, radius: 0.20 },
  }, {})
  const lens = new T.PerspectiveCamera(), mirror = new T.PerspectiveCamera(), place = reflectedLens()
  const x = -11.83, z = -1.56, volume = new T.Frustum()
  lens.position.set(x, land(x, z) + 1.62, z)
  lens.aspect = 809 / 1465
  lens.fov = Math.min(91, 64 / lens.aspect ** 0.47)
  lens.updateProjectionMatrix()
  const noon = new T.Vector3(0, Math.sin(1.098), -Math.cos(1.098))
  for (const time of [0, 2, 3.4, 4.8, 8.3, 56.7]) {
    boat.update(time)
    assert(boat.near(lens.position))
    for (const [yaw, pitch, shouldDraw] of [[-1.093, -0.745, false], [0.06, -0.36, true]]) {
      lens.rotation.set(pitch, yaw, 0, 'YXZ')
      lens.updateMatrixWorld()
      place(lens, mirror, mirrorHeight(x,z))
      viewVolume(mirror, volume)
      assert.equal(boat.inMirror(volume, noon), shouldDraw)
      if (!shouldDraw) {
        // Independent all-vertex rejection by ONE shared clipping plane per
        // whole mesh; the convex half-space also excludes crossing triangles.
        for (const mesh of meshes) {
          const points = mesh.geometry.attributes.position
          const max = new Float64Array(6).fill(-Infinity), p = new T.Vector3()
          for (let i=0; i<points.count; i++) {
            p.fromBufferAttribute(points,i).applyMatrix4(mesh.matrix)
            for(let j=0;j<6;j++) max[j] = Math.max(max[j], volume.planes[j].distanceToPoint(p))
          }
          assert(Math.min(...max)<0)
        }
      }
    }
    // A frustum containing only the fixed tie still requires a refresh:
    // the rope's wrap and moving shape aren't represented by the hull.
    const rope = meshes[1], p = new T.Vector3().fromBufferAttribute(rope.geometry.attributes.position, 0)
    const tieView = new T.Frustum(...[new T.Vector3(1,0,0),new T.Vector3(-1,0,0),new T.Vector3(0,1,0),new T.Vector3(0,-1,0),new T.Vector3(0,0,1),new T.Vector3(0,0,-1)].map(n => new T.Plane(n, -p.dot(n) + 0.01)))
    assert(!tieView.intersectsSphere(model.boundingSphere.clone().applyMatrix4(meshes[0].matrix)))
    assert(boat.inMirror(tieView, noon))
  }
})


test('an unseen hull or rope retains its moving shadow when it enters reflected space', () => {
  const view = new T.Frustum(...[new T.Vector3(1,0,0),new T.Vector3(-1,0,0),new T.Vector3(0,1,0),new T.Vector3(0,-1,0),new T.Vector3(0,0,1),new T.Vector3(0,0,-1)].map(n => new T.Plane(n, 1)))
  const sphere = new T.Sphere(new T.Vector3(-5, 2, 0), 0.1)
  assert(!view.intersectsSphere(sphere))
  assert(reflectedCaster(view, sphere, new T.Vector3(-5, 2, 0).normalize()))
  assert(!reflectedCaster(view, sphere, new T.Vector3(5, 2, 0).normalize()))
  sphere.center.set(1.3, 2, 0)
  assert(reflectedCaster(view, sphere, new T.Vector3(0,1,0))) // PCF and bias margin
  sphere.center.x = 1.36
  assert(!reflectedCaster(view, sphere, new T.Vector3(0,1,0)))
})
