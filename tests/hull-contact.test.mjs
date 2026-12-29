import test from 'node:test'
import assert from 'node:assert/strict'
import { Box3, BoxGeometry, Color, Group, InstancedMesh, Matrix4, Mesh, Scene, Vector3 } from 'three'
import { geometryContacts } from '../src/geometry-contacts.js'
import { meshSection, waveGrid } from '../src/water-section.js'
import { skimSurface } from '../src/surface-contact.js'
import { WakeInput } from '../src/wake-input.js'
import { Swash } from '../src/swash.js'
import { setSwellField } from '../src/surf.js'
import { raw, swellTest } from './swell-fixture.mjs'

function fixture(boat = true) {
  const foam = [],
    drops = []
  const shore = {
    w: 512,
    pages: 2,
    velocityX: new Float32Array(512 * 384),
    velocityZ: new Float32Array(512 * 384),
    level: () => 0,
    bubbles: (x, z, power) => foam.push({ x, z, power }),
  }
  const wake = new WakeInput()
  const scene = new Scene(),
    group = new Group()
  scene.add(group)
  const mesh = new Mesh(new BoxGeometry(3, 0.52, 0.84).translate(0, 0.26, 0))
  mesh.matrixAutoUpdate = false
  mesh.userData.moving = true
  if (boat) scene.add(mesh)
  const hull = geometryContacts(shore, scene)
  hull.watch()
  const pose = mesh.matrix.makeTranslation(-12, -0.174, -7)
  const step = (t, spray = true) =>
    hull.step(t, { x: -12, z: -7 }, wake, spray ? (d) => drops.push(d) : null)
  step(0)
  return { shore, foam, drops, step, wake, hull, pose, group }
}

test('a rigid hull rides a uniform lift without spray or a permanent collar', () => {
  const { shore, foam, drops, step, pose, wake } = fixture()
  for (let i = 1; i <= 60; i++) {
    const y = 0.24 * Math.sin(i / 6)
    shore.level = () => y
    pose.makeTranslation(-12, y - 0.174, -7)
    step(i / 30)
  }
  assert.equal(foam.length + drops.length + wake.props.size, 0)
})

test('a rising strike loads only the upstream side, sheds air and drains after release', () => {
  const { shore, foam, drops, step, wake } = fixture()
  shore.velocityZ.fill(0.8)
  shore.level = () => 0.018
  step(1 / 30)
  assert(drops.length > 0 && drops.every((d) => d.z < -7 && d.vy > 0))
  assert(foam.length && foam.every((f) => f.z < -7))
  assert(wake.props.size > 0 && wake.plumes.length > 0)
  const count = drops.length
  const marks = foam.length
  step(1 / 30)
  assert.equal(foam.length, marks)
  shore.velocityZ.fill(0)
  step(2 / 30)
  assert(foam.length > marks)
  for (let i = 3; i < 90; i++) step(i / 30)
  foam.length = 0
  step(3)
  assert.equal(foam.length, 0)
  assert.equal(drops.length, count)
})

test('reverse flow follows the opposite rail with spray disabled, and seeks clear contact', () => {
  const { shore, foam, drops, step, hull } = fixture()
  shore.velocityZ.fill(-0.8)
  shore.level = () => 0.02
  step(1 / 60, false)
  assert(foam.length && foam.every((f) => f.z > -7))
  assert.equal(drops.length, 0)
  foam.length = 0
  hull.reset()
  step(0)
  step(8)
  assert.equal(foam.length + drops.length, 0)
})

test('a loaded rail still releases bubbles two seconds after flow stops', () => {
  const { shore, foam, step } = fixture()
  shore.velocityZ.fill(0.85)
  shore.level = () => 0.025
  step(1 / 30)
  shore.velocityZ.fill(0)
  for (let i = 2; i <= 60; i++) step(i / 30)
  foam.length = 0
  step(61 / 30)
  assert(foam.length > 0)
})

test('a steep wave throws a taller fan without triggering again during the same push', () => {
  const { shore, drops, step } = fixture()
  shore.velocityZ.fill(0.9)
  shore.level = () => 0.026
  step(1 / 30)
  const count = drops.length
  assert(Math.max(...drops.map((d) => d.vy)) > 3.8)
  shore.level = () => 0.052
  step(2 / 30)
  assert.equal(drops.length, count)
})

test('a 13 by 13 grid reproduces an affine wave, including the padded corners', () => {
  let calls = 0
  const level = (x, z, t) => 0.07 * x - 0.13 * z + t
  const grid = waveGrid({
    level(...args) {
      calls++
      return level(...args)
    },
  })
  grid.fill(new Box3(new Vector3(-3, 0, -2), new Vector3(1, 1, 4)), 1)
  for (const [x, z] of [
    [-3.25, -2.25],
    [1.25, 4.25],
    [-0.8, 2.11],
  ])
    assert(Math.abs(grid.sample(x, z) - level(x, z, 1)) < 1e-6)
  assert.equal(calls, 169)
})

test('rigid sections share exact endpoint heights only within one tick and keep range edges', () => {
  const { shore, wake } = fixture(false)
  const calls = []
  shore.level = (x, z, t) => {
    calls.push([x, z, t])
    return 0.02 * t
  }
  const lines = []
  for (let i = 0; i < 12; i++) {
    // The true waterline is shared at this exact horizontal coordinate,
    // not quantized between nearby sections or across simulation ticks.
    lines.push({
      a: new Vector3(-12, -0.2 - 0.01 * i, -7),
      b: new Vector3(-12, 0.2 + 0.01 * i, -7),
      normal: new Vector3(0, 0, -1),
    })
  }
  const bounds = new Box3(new Vector3(-12, -0.4, -7), new Vector3(-11.9, 0.4, -6.9))
  const section = meshSection(shore, lines, 0.16, bounds, 1, 'x', 'z')
  const pose = new Matrix4()
  const player = { x: 6, z: -7 }
  const count = (x, z, t) => calls.filter((c) => c[0] === x && c[1] === z && c[2] === t).length
  section.step(pose, 0, wake, null, null, player)
  assert.equal(count(-12, -7, 0), 1) // Exactly 18m is inside.
  section.step(pose, 0.03, wake, null, null, player)
  assert.equal(count(-12, -7, 0.03), 1)
  player.x = 6.01
  section.step(pose, 0.06, wake, null, null, player)
  assert.equal(count(-12, -7, 0.06), 0)
  // Crossing a 4m candidate-cache boundary cannot drop the line.
  player.x = 2
  section.step(pose, 0.09, wake, null, null, player)
  assert.equal(count(-12, -7, 0.09), 1)
  section.reset()
  section.step(pose, 0.09, wake, null, null, player)
  assert.equal(count(-12, -7, 0.09), 2)
  // A changed rigid parent pose invalidates all baked endpoints even
  // if the contact has not switched to the moving grid yet.
  pose.makeTranslation(0.25, 0, 0)
  section.step(pose, 0.12, wake, null, null, player)
  assert.equal(count(-12, -7, 0.12), 0)
  assert.equal(count(-11.75, -7, 0.12), 1)
})

test('runtime props follow parent transforms, release on removal and skip dry or flooded faces', () => {
  const { group, shore, step, foam, hull } = fixture(false)
  group.position.set(-12, 0, -7)
  group.scale.set(2, 1, 0.5)
  const post = new Mesh(new BoxGeometry(0.2, 0.5, 0.4))
  post.position.x = 0.5
  group.add(post)
  shore.velocityZ.fill(0.83)
  step(0.03)
  step(0.06)
  assert(foam.length && foam.every((f) => Math.abs(f.x + 11) < 0.3 && f.z < -7))
  foam.length = 0
  let calls = 0
  shore.level = () => {
    calls++
    return 0.3
  }
  group.position.z += 0.03
  step(0.09)
  assert.equal(calls, 169)
  shore.level = () => -0.3
  step(0.12)
  shore.level = () => 0
  step(0.15)
  group.remove(post)
  step(0.18)
  hull.dispose()
  group.add(post)
  step(0.21)
  step(0.24)
  assert.equal(foam.length, 0)
})

test('instanced posts keep the opening clear and invalidate edited geometry', () => {
  const { group, shore, step, foam } = fixture(false)
  const g = new BoxGeometry(0.2, 1, 0.2).toNonIndexed()
  const mesh = new InstancedMesh(g, undefined, 2)
  for (let i = 0; i < 2; i++) mesh.setMatrixAt(i, new Matrix4().makeTranslation(-13 + 2 * i, 0, -7))
  group.add(mesh)
  shore.velocityZ.fill(0.8)
  step(0.03)
  step(0.06)
  assert(foam.some((a) => a.x < -12) && foam.some((a) => a.x > -12))
  assert(foam.every((a) => Math.abs(a.x + 12) > 0.8))
  foam.length = 0
  g.translate(0, 2, 0)
  step(0.09)
  step(0.12)
  assert.equal(foam.length, 0)
})

test('surveyed and opt-out meshes never produce a second contact', () => {
  const { group, shore, step, foam } = fixture(false)
  group.position.set(-12, 0, -7)
  for (const data of [{ surveyedWater: true }, { waterContact: false }]) {
    const mesh = new Mesh(new BoxGeometry())
    mesh.userData = data
    group.add(mesh)
  }
  shore.velocityZ.fill(0.9)
  step(0.03)
  step(0.06)
  assert.equal(foam.length, 0)
})

test('only fast skimming fins release air, with no repeated marks at pause', () => {
  const wake = new WakeInput()
  const fish = { x: 0, z: 0 }
  skimSurface(fish, wake, 0, 0.12, 1, 0.25)
  skimSurface(fish, wake, 0.1, 0, 0.14, 0.25)
  assert.equal(wake.returns.length, 0)
  for (const time of [0.2, 0.2, 0.21, 0.4]) skimSurface(fish, wake, time, 0, 1, 0.25)
  assert.equal(wake.returns.length, 2)
})

test('camera compaction cannot move or remove initial static water contacts', () => {
  const { shore, wake, foam } = fixture(false)
  const scene = new Scene()
  const post = new InstancedMesh(new BoxGeometry(0.3, 1, 0.3), undefined, 1)
  post.setMatrixAt(0, new Matrix4().makeTranslation(-12, 0, -7))
  post.setColorAt(0, new Color())
  scene.add(post)
  const contacts = geometryContacts(shore, scene)
  const player = { x: -12, z: -7 }
  shore.velocityZ.fill(0.8)
  contacts.step(0, player, wake)
  post.setMatrixAt(0, new Matrix4().makeTranslation(-8, 2, -7))
  post.count = 0
  contacts.step(0.03, player, wake)
  assert(foam.length && foam.every((a) => Math.abs(a.x + 12) < 0.25))
})

test('a post redirects incoming shallow flow and sheds foam beyond both survey pages', () => {
  const scene = new Scene()
  const mesh = new Mesh(new BoxGeometry(0.6, 0.6, 0.6))
  mesh.position.set(600, 0, -220.5)
  scene.add(mesh)
  const model = { depth: [0.16], u: [0], v: [0] }
  const pool = {
    porous: true, time: 0, dx: 0.125, weight: [1], solid: [0], model,
    // Only the seaward face has a solved cell here.
    index: (x, z) => z < -220.84 ? 0 : -1,
  }
  const foam = [], spray = []
  let level = 0
  const shore = {
    pages: 2, w: 512, local: () => pool, level: () => level,
    bubbles: (x, z) => foam.push([x, z]),
  }
  const hull = geometryContacts(shore, scene)
  const wake = new WakeInput()
  const step = t => hull.step(t, mesh.position, wake, d => spray.push(d))
  step(0)
  step(1 / 30)
  assert.equal(foam.length + spray.length, 0)
  level = 0.026
  model.u[0] = 0.12
  model.v[0] = 0.85
  step(2 / 30)
  assert(foam.length && foam.every(([, z]) => z < -220.8))
  assert(spray.length && spray.every(d => d.z < -220.8))
  assert(model.v[0] > 0 && model.v[0] < 0.85)
  assert.equal(model.u[0], 0.12)
  assert.equal(model.depth[0], 0.16)
  const after = model.v[0]
  step(2 / 30)
  assert.equal(model.v[0], after)
  hull.dispose()
})

test('static contact residency preserves order, exact emissions, and changes of parent or geometry', () => {
  function world(snapshot) {
    const { shore, wake, foam, drops } = fixture(false)
    const scene = new Scene(), group = new Group()
    const g = new BoxGeometry(0.3, 0.8, 0.3)
    const mesh = new InstancedMesh(g, undefined, 5)
    for (const [i, x, y, z] of [
      [0, -12, 0.07, -7], [1, -11, 8, -7], [2, 90, 0, 90],
      [3, -13, -2, -7], [4, -11, 0.07, -7],
    ]) {
      mesh.setMatrixAt(i, new Matrix4().makeTranslation(x, y, z))
      if (snapshot) mesh.setColorAt(i, new Color())
    }
    group.add(mesh)
    scene.add(group)
    const contacts = geometryContacts(shore, scene)
    shore.velocityZ.fill(0.8)
    return { shore, wake, foam, drops, contacts, group, g }
  }
  const [reference, resident] = [world(false), world(true)]
  for (const [i, y, x, z] of [
    [0, 0, 0, 0], [1, 0, 0, 0], [2, 0, 0, 0], [3, 2, 0, 0],
    [4, 2, 0, 0], [5, 0, 0, 0], [6, 0, 200, 0], [7, 0, 0, 0],
    [8, 0, 0, 0], [9, 0, 0, 0], [10, 0, 0, 0],
    [11, 0, 0, 0], [12, 0, 0, 0], [13, 0, 0, 0], [14, 0, 0, 0],
  ]) {
    for (const v of [reference, resident]) {
      v.group.position.set(x, y, z)
      if (i === 9) v.g.translate(0, 0.1, 0)
      v.shore.level = () => 0.01 + 0.004 * (i % 3)
      const playerX = i === 11 ? 6.5 : i === 12 ? 70 : -12
      v.contacts.step(i / 30, { x: playerX, z: -7 }, v.wake, d => v.drops.push(d))
    }
    assert.deepEqual(resident.foam, reference.foam, 'foam at step ' + i)
    assert.deepEqual(resident.drops, reference.drops, 'spray at step ' + i)
    assert.deepEqual(resident.wake.props, reference.wake.props)
    assert.deepEqual(resident.wake.plumes, reference.wake.plumes)
  }
  assert(reference.foam.length > 0)
  reference.contacts.dispose()
  resident.contacts.dispose()
})

test('dry static instances do not transform their bounds again until their world pose changes', () => {
  const { shore, wake } = fixture(false)
  const scene = new Scene(), group = new Group()
  const mesh = new InstancedMesh(new BoxGeometry(1, 1, 1), undefined, 1024)
  for (let i = 0; i < mesh.count; i++) {
    mesh.setMatrixAt(i, new Matrix4().makeTranslation(i, 8, -7))
    mesh.setColorAt(i, new Color())
  }
  group.add(mesh)
  scene.add(group)
  const contacts = geometryContacts(shore, scene)
  let transforms = 0
  const apply = Box3.prototype.applyMatrix4
  Box3.prototype.applyMatrix4 = function (m) {
    transforms++
    return apply.call(this, m)
  }
  try {
    const step = t => contacts.step(t, { x: -12, z: -7 }, wake, null)
    step(0)
    assert.equal(transforms, 1024)
    for (let i = 1; i <= 20; i++) step(i / 30)
    assert.equal(transforms, 1024)
    group.position.y = 0.5
    step(1)
    assert.equal(transforms, 2048)
    step(1.1)
    assert.equal(transforms, 2048)
    mesh.geometry.translate(0, 0.5, 0)
    step(1.2)
    assert.equal(transforms, 3072)
  } finally {
    Box3.prototype.applyMatrix4 = apply
    contacts.dispose()
  }
})


swellTest('fixed water samples retain exact live basin and moving-window levels across wave atlas changes', () => {
  for (const compact of [false, true]) {
    const s = new Swash(compact, true)
    const positions = [[-12.2, -7.75], [-10.9, -4.8], [-8, -2], [-5.4, -2], [-2, 0], [2.4, -2.1], [6.1, 0.25], [0, 65]]
    const samplers = positions.map(([x, z]) => s.fixedLevel(x, z))
    const compare = (t) => positions.forEach(([x, z], i) => assert.equal(samplers[i](t), s.level(x, z, t), `${x},${z},${t}`))
    compare(0.3)
    s.flow.bake()
    s.installPool(compact)
    compare(0.5)
    s.update(1, 12, { x: -5.4, z: 0 })
    compare(1)
    // Same coefficient cache, changed local grids and a fresh outer shore.
    s.update(1.15, 12, { x: 0, z: 65 })
    assert(s.windowActive)
    compare(1.17)
    s.update(1.3, 12, { x: -5.4, z: 0 })
    compare(1.31)
    setSwellField(null)
    compare(1.4)
    setSwellField(raw)
    compare(1.5)
  }
})
