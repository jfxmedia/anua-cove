import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three'
import { rockGrit } from '../src/rock-grit.js'

function setup(random = () => 0.39) {
  const world = new T.Scene(),
    actor = new T.Group()
  for (const name of ['HandL', 'HandR', 'FootL', 'FootR']) {
    const joint = new T.Object3D()
    joint.name = name
    joint.position.set(name.endsWith('L') ? -0.21 : 0.21, name.startsWith('Hand') ? 3.5 : 2.45, 0)
    actor.add(joint)
  }
  actor.updateMatrixWorld()
  const grit = rockGrit(world, new T.BoxGeometry(), new T.MeshBasicMaterial(), actor, random)
  const mesh = world.getObjectByName('Loose stone')
  const matrix = new T.Matrix4()
  function point(i = 0) {
    mesh.getMatrixAt(i, matrix)
    return new T.Vector3().setFromMatrixPosition(matrix)
  }
  const shape = { height: (_x, z) => (z > 0 ? -Infinity : 4) }
  const player = { plants: [null, null], support: null, surface: () => -5, climb: null }
  const hold = (t, hand) => {
    const pt = [hand ? 0.44 : 0.324, hand ? 1.5 : 0.45, hand ? -0.21 : 0.21, 0, 1]
    return [
      [0, 0, 0, 0, 0, 0],
      [t, ...pt],
      [t + 0.32, ...pt],
    ]
  }
  const r = {
    x: 0,
    z: 0.5,
    dx: 0,
    dz: -1,
    base: 2,
    rise: 2,
    face: () => 0.5,
    rock: { shape },
    tracks: [[], hold(0.18, true), [], [], hold(0.38, false)],
  }
  function draw(t) {
    r.clipTime = t
    grit.update(player, t)
    assert(mesh.count <= 16)
  }
  return { player, r, mesh, point, draw, grit, shape, actor }
}

test('wall grips and toe braces release separate falling chips once per plant at different frame rates', () => {
  for (const hz of [30, 60, 144]) {
    const { player, r, mesh, point, draw } = setup()
    player.climb = r
    for (let i = 0; i < 0.18 * hz; i++) draw(i / hz)
    assert(!mesh.visible)
    const contact = Math.ceil(0.18 * hz)
    draw(contact / hz)
    assert.equal(mesh.count, 2)
    const start = point()
    assert(Math.abs(start.x + 0.21) < 0.04 && Math.abs(start.y - 3.5) < 0.04 && start.z > 0)
    draw(contact / hz)
    assert.deepEqual(point(), start)
    assert.equal(mesh.count, 2)
    for (let i = contact + 1; i <= 0.36 * hz; i++) draw(i / hz)
    assert(point().y < start.y - 0.08 && point().z > start.z)
    draw(0.39)
    assert.equal(mesh.count, 4)
    assert(Math.abs(point(2).x - 0.21) < 0.05 && Math.abs(point(2).y - 2.45) < 0.05)
    player.climb = null
    for (let i = 4; i <= 16; i++) draw(i / 10)
    assert(!mesh.visible && !mesh.count)
  }
})

test('grit respects contact reach, backing out, chance, water and reset', () => {
  for (const reason of ['reach', 'release', 'random', 'water']) {
    const { player, r, mesh, draw, actor } = setup(() => (reason === 'random' ? 0.94 : 0.34))
    player.climb = r
    if (reason === 'reach') {
      actor.position.x = 2
      actor.updateMatrixWorld()
    }
    if (reason === 'release') r.reverse = true
    if (reason === 'water') player.surface = () => 5
    draw(0)
    draw(0.19)
    assert(!mesh.visible, reason)
  }
  const { player, mesh, grit, shape, draw } = setup()
  player.plants[0] = { x: 0.13, z: -0.1, heading: 0 }
  draw(0)
  assert(!mesh.visible)
  player.support = { shape }
  player.supportY = 4
  player.landedAgo = 0
  player.plants[1] = { x: -0.15, z: -0.1, heading: 0 }
  draw(0.02)
  draw(0.03)
  assert.equal(mesh.count, 2)
  grit.reset()
  assert(!mesh.visible && !mesh.count)
})
