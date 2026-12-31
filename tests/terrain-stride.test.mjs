import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { footholds, seat } from '../src/footing.js'
import { Walker } from '../src/physics.js'
import { rockShape } from '../src/rock-shape.js'
import { walkingSurface } from '../src/trail-stones.js'
import { traveler } from '../src/traveler.js'

test('sole fits a ramp but stays level across a sharp tread edge', () => {
  const slope = seat({}, (x, z) => x * 0.25 - z * 0.4, 0, 0, 0)
  assert(Math.abs(slope.pitch - Math.atan(0.4)) < 1e-6)
  assert(Math.abs(slope.roll - Math.atan(0.25)) < 1e-6)
  for (const direction of [-1, 1]) {
    const lip = seat({}, (x, z) => (z * direction > 0.05 ? 0.31 : 0), 0, 0, 0)
    assert.equal(lip.pitch, 0)
    assert.equal(lip.y, 0.31)
  }
})

test('seating a fresh contact at identical XZ refreshes the support plane', () => {
  const contact = seat({}, () => 4, 1, 2, 0)
  const slope = (x, z) => 0.2 * (x - 1) - 0.3 * (z - 2)
  assert.equal(contact.y, 4)
  seat(contact, slope, 1, 2, 0)
  assert(Math.abs(contact.y) < 0.01)
  assert(Math.abs(contact.pitch - Math.atan(0.3)) < 1e-6)
  assert(Math.abs(contact.roll - Math.atan(0.2)) < 1e-6)
  // Repeated predictions can avoid all five terrain probes only when
  // their caller knows the context is unchanged.
  seat(contact, () => assert.fail('reprobed a known valid contact'), 1, 2, 0, true)
})

test('indexed stone probes match the raycast after scaling, translation and rotation', () => {
  const world = new T.Scene()
  const mat = new T.MeshBasicMaterial({ side: T.DoubleSide })
  mat.defines = { RUNOFF: 1 }
  const mesh = new T.InstancedMesh(new T.SphereGeometry(1, 24, 16), mat, 1)
  const transform = new T.Matrix4().makeRotationY(0.71).scale(new T.Vector3(0.42, 0.24, 0.56))
  mesh.setMatrixAt(0, transform.setPosition(1, 0.025, -3))
  world.add(mesh)
  const reference = footholds(world, () => 0)
  mat.defines.STONE = 1
  const indexed = footholds(world, () => 0)
  assert(indexed(1, -3) > 0.25)
  for (let i = 1; i < 40; i++) {
    const x = 1 + (Math.sin(i) * i) / 70
    const z = -3 + (Math.cos(i) * i) / 70
    assert(Math.abs(indexed(x, z) - reference(x, z)) < 1e-6)
  }
})

test('both skinned feet clear the lip during a stride or when stopping mid-step', async () => {
  const bytes = await readFile('public/assets/traveler.glb')
  const model = (await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '')).scene
  for (const [x, z, edge, forward, hz, stop = Infinity] of [
    [-4, 18, 1.38, 1, 30],
    [-4, 18, 1.63, 1, 60],
    [-4, 18, 1.38, 1, 144],
    [-8, 20.5, 1.38, 0.73, 60],
    [-4, 18, 1.38, 1, 60, 33],
    [-4, 18, 1.38, 1, 60, 80],
  ]) {
    const depth = 1.18
    const mid = z - edge - depth / 2
    const top = walkingSurface(x, z - edge) + 0.32
    const shape = rockShape(new T.BoxGeometry(1.32, 0.75, depth), x, top - 0.375, mid, 1, 0)
    const rock = { x, z: mid, rx: 0.66, rz: depth / 2, a: 0, top, shape }
    const p = new Walker(
      [rock],
      () => {},
      () => {},
      () => -20,
    )
    Object.assign(p, { x, z, heading: 0, yaw: 0, y: walkingSurface(x, z) + 1.62 })
    const rig = traveler(
      new T.Scene(),
      { material: () => new T.MeshBasicMaterial() },
      { traveler: model },
      { soles: { value: new T.Vector4() } },
    )
    const skin = rig.actor.getObjectByName('skin')
    const foot = rig.actor.getObjectByName('FootR')
    const vertices = []
    const v = new T.Vector3()
    for (let i = 0; i < skin.geometry.attributes.position.count; i++)
      if (skin.getVertexPosition(i, v).y < 0.14) vertices.push(i)
    assert(vertices.length > 50)
    let contact = false,
      previous
    for (let frame = 0; frame <= 3 * hz && p.z > mid - depth; frame++) {
      const time = frame / hz
      if (frame) p.move({ forward: frame <= stop ? forward : 0, side: 0 }, 1 / hz, time)
      rig.update(p, time, true)
      for (const i of vertices) {
        skin.getVertexPosition(i, v).applyMatrix4(skin.matrixWorld)
        if (Math.abs(v.z - mid) >= depth / 2 - 0.001) continue
        assert(v.y >= top - 0.01, 'toe or heel crossed a riser at frame ' + frame)
        if (Math.abs(v.y - top) < 0.01) contact = true
      }
      const ankle = foot.getWorldPosition(new T.Vector3())
      if (previous) {
        if (frame <= stop)
          assert(ankle.z - previous.z < 0.04, 'tread retarget reversed the ankle at frame ' + frame)
        assert(Math.abs(ankle.y - previous.y) < 7 / hz, 'abrupt change of support')
      }
      previous = ankle
    }
    assert(contact && !p.airborne)
    if (Number.isFinite(stop)) {
      assert(!p.support && p.stride < 0.01)
      for (const side of ['L', 'R']) {
        const ankle = rig.actor.getObjectByName('Foot' + side).getWorldPosition(v)
        assert(Math.abs(ankle.y - walkingSurface(ankle.x, ankle.z) - 0.073) < 0.025)
      }
    } else assert(p.z < mid - depth / 2)
    rig.dispose()
  }
})
