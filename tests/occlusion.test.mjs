import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { grid, series } from '../src/geometry.js'
import { sceneryVisibility, tileIndex, viewVolume } from '../src/visibility.js'
import { vegetationOcclusion } from '../src/occlusion.js'

const camera = () => new T.PerspectiveCamera(85, 1, 0.035, 425)
const material = defines => new T.ShaderMaterial({ defines })
function terrain(height, home = true) {
  const xs = series(-8, 8, 32), zs = series(-18, 2, 40)
  const mesh = new T.Mesh(grid(xs, zs, height), material({ GROUND: 1, LOCAL_COLOR: 1 }))
  mesh.userData[home ? 'homeGridSize' : 'gridSize'] = [xs.length, zs.length]
  return mesh
}

function plants(positions, flags) {
  const mesh = new T.InstancedMesh(new T.BoxGeometry(0.2, 0.2, 0.2), material(flags), positions.length)
  mesh.layers.enable(2)
  mesh.layers.enable(3)
  for (const [i, p] of positions.entries()) {
    mesh.setMatrixAt(i, new T.Matrix4().makeTranslation(...p))
    mesh.setColorAt(i, new T.Color())
  }
  return mesh
}

test('all wind bounds must pass under a continuous ridge, including its low gaps and coarse fans', () => {
  const c = camera(), b = vegetationOcclusion()
  const target = new T.Box3(new T.Vector3(-0.25, -1, -12.25), new T.Vector3(0.25, 0, -11.75))
  for (const home of [true, false]) {
    for (const gap of [false, true]) {
      const mesh = terrain((x, z) => Math.abs(z + 6) <= 2 && !(gap && x === 0) ? 2 : -2, home)
      const use = b.ground(mesh)
      b.begin(c, true)
      use()
      assert.equal(b.hidden(target), !gap)
      const tall = target.clone()
      tall.max.y = 4
      assert.equal(b.hidden(tall), false)
      b.begin(c, true)
      assert.equal(b.hidden(target), false)
      mesh.material.depthTest = false
      use()
      assert.equal(b.hidden(target), false)
      mesh.material.depthTest = true
      mesh.position.y = -5
      mesh.updateMatrixWorld()
      use()
      assert.equal(b.hidden(target), false)
    }
  }
  b.begin(c, true)
  b.ground(terrain(() => 1))()
  assert.equal(b.hidden(target), false, 'eye beneath terrain')
})

test('only current, opaque eye blockers affect idle plants, independent of contact, mirror and shadows', () => {
  const c = camera()
  const rock = plants([[0, 0, -5]], { STONE: 1, DOUBLE: 1 })
  rock.name = 'tor'
  rock.geometry = new T.BoxGeometry(1, 1, 1)
  rock.setMatrixAt(0, new T.Matrix4().makeScale(4, 2, 3).setPosition(0, 0, -5))
  const bed = plants([[0, 0, -10], [1.5, 0, -10], [0, 0, -2]], { FOLIAGE: 1, SOFT: 1 })
  const scene = new T.Scene().add(rock, bed)
  const v = sceneryVisibility(scene, new T.Vector3(0, 1, 0), true, null, false, true)
  const contact = new Set([{ pivot: new T.Vector3(0, 0, -10) }])
  const render = (n, active = null, reduced = true) => {
    c.updateMatrixWorld()
    v.cameras(c, c, true, active, c.position, reduced)
    v.prepare(c, 0)
    assert.equal(bed.count, n)
  }
  render(2)
  v.prepare(c, 2)
  assert.equal(bed.count, 3)
  v.prepare(c, 3)
  assert.equal(bed.count, 3)
  render(3, contact)
  render(3, null, false)
  render(2)
  for (const key of ['visible', 'depthTest', 'depthWrite']) {
    rock.material[key] = false
    render(3)
    rock.material[key] = true
  }
  c.position.x = 3
  c.lookAt(0, 0, -10)
  render(3)
  c.position.set(0, 0, -4)
  c.lookAt(0, 0, -10)
  render(2)
  v.prepareAll(0)
  assert.equal(bed.count, 3)
  v.dispose()
})

test('grouped contacts and partial instance words keep their original slots', () => {
  const positions = Array.from({ length: 265 }, (_, i) => [i < 32 ? 0 : 5, 0, -12])
  const active = new Set([{ pivot: new T.Vector3(0, 0, -12) }])
  const soft = plants(positions, { FOLIAGE: 1, SOFT: 1 })
  const ridge = plants(positions, { FOLIAGE: 1, RIDGE_LEAF: 1, COMPOUND: 1 })
  ridge.userData.foliageRange = 66
  const hill = terrain((x, z) => Math.abs(z + 6) <= 2 && Math.abs(x) <= 1.5 ? 2 : -2)
  const scene = new T.Scene().add(hill, soft, ridge)
  const masks = new Map()
  const batches = {
    register(mesh) {
      const words = new Uint32Array(2 * Math.ceil(mesh.count / 32))
      masks.set(mesh, words)
      return words
    },
    dispose() {},
  }
  const c = camera()
  const v = sceneryVisibility(scene, new T.Vector3(0, 1, 0), true, batches, false, true)
  for (const touch of [null, active, null]) {
    v.cameras(c, c, true, touch, c.position, true)
    v.prepare(c, 0)
    for (const mesh of [soft, ridge]) {
      const first = touch && mesh === soft ? 32 : 0
      const words = masks.get(mesh)
      assert.equal(mesh.count, first + 233)
      assert.equal(words[1], first ? 0xffffffff : 0)
      assert.equal(words.at(-2), first + 224)
      assert.equal(words.at(-1), 0x1ff)
    }
  }
  v.dispose()
})

test('a custom frustum can still reject individual tiles inside the lens', () => {
  const g = grid(series(-4, 4, 32), series(-16, -12, 16), () => 0)
  const mesh = new T.Mesh(g, material({ LOCAL_COLOR: 1 }))
  const tiles = tileIndex(g, 0.5, undefined, mesh, Infinity, null, true)
  const lens = viewVolume(camera())
  const keep = box => box.max.x >= 0
  tiles.select({ intersectsBox: keep })
  const count = g.drawRange.count
  assert(count > 0 && count < g.index.count)
  lens.intersectsBox = keep
  tiles.select(lens)
  assert.equal(g.drawRange.count, count)
})

test('a custom eye filter can split a fully contained group of compound leaves', () => {
  const positions = Array.from({ length: 257 }, (_, i) => [i % 2 ? -2 : 2, 0, -12])
  const leaves = plants(positions, { FOLIAGE: 1, COMPOUND: 1 })
  leaves.userData.foliageRange = 66
  const words = new Uint32Array(18)
  const batches = { register: () => words, dispose() {} }
  const c = camera()
  const vis = sceneryVisibility(leaves, new T.Vector3(0, 1, 0), true, batches, false, true)
  vis.cameras(c, c, false, null, c.position, true)
  vis.eye.intersectsBox = box => box.max.x >= 0
  vis.prepare(c, 0)
  assert.equal(leaves.count, 129)
  assert.equal(words[1], 0x55555555)
  assert.equal(words.at(-2), 128)
  assert.equal(words.at(-1), 1)
  vis.dispose()
})

test('the full sight line to a distant wave must cross opaque ground, including at saddles', () => {
  const c = camera(), b = vegetationOcclusion()
  const distant = new T.Box3(new T.Vector3(-.25, -1.1, -16), new T.Vector3(.25, 1.1, -15))
  c.position.y = 1.9
  c.updateMatrixWorld()
  for (const gap of [false, true]) {
    const bank = terrain((x, z) => z < -3 && z > -11 && !(gap && x === 0) ? 2.6 : 0)
    const select = b.ground(bank)
    b.begin(c, true)
    select()
    assert.equal(b.behindBank(distant), !gap)
    const falls = distant.clone()
    falls.max.y = 2.73
    assert.equal(b.behindBank(falls), false)
    const near = distant.clone().translate(new T.Vector3(0, 0, 9))
    assert.equal(b.behindBank(near), false)
    b.begin(c, false)
    select()
    assert.equal(b.behindBank(distant), false)
    b.begin(c, true)
    bank.material.depthWrite = false
    select()
    assert.equal(b.behindBank(distant), false)
  }
  c.position.y = 6
  c.updateMatrixWorld()
  b.begin(c, true)
  b.ground(terrain((x, z) => z < -3 && z > -11 ? 2.6 : 0))()
  assert.equal(b.behindBank(distant), false)
})
