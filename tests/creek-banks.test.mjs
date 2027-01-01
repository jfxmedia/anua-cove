import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { land } from '../src/coast.js'
import { BrushField } from '../src/brush.js'
import { foliageBed } from '../src/botany.js'
import { cascadeFlow } from '../src/cascade.js'
import { SprayFronds } from '../src/spray-fronds.js'
import { creekPlants, creekStones } from '../src/creek-banks.js'
import { locate } from '../src/climb-route.js'
import { indexObstacles } from '../src/collisions.js'
import { creekAt, falls, fallsView, landing, pool } from '../src/jungle-creek.js'
import { Walker } from '../src/physics.js'
import { standingHeight } from '../src/rock-floor.js'

const meshes = {}, batches = [], objects = [], colliders = []
const loader = new GLTFLoader()
for (const name of ['tor', 'granite', 'shard', 'reef', 'pebble']) {
  for (const id of [name, name + '-lo']) {
    const bytes = await readFile('public/assets/' + id + '.glb')
    const { scene } = await loader.parseAsync(Uint8Array.from(bytes).buffer, '')
    const g = scene.children[0].geometry
    g.computeBoundingBox()
    const center = g.boundingBox.getCenter(new Vector3())
    const size = g.boundingBox.getSize(new Vector3())
    const scale = 1 / Math.max(size.x, size.z)
    g.translate(-center.x, -g.boundingBox.min.y, -center.z).scale(scale, scale, scale)
    meshes[id] = g
  }
}
const env = {
  meshes, colliders, material: id => id, batch: (...args) => batches.push(args),
  add(geometry) {
    const mesh = { geometry, userData: {} }
    objects.push(mesh)
    return mesh
  },
}
creekStones(env)
indexObstacles(colliders)

test('the scree meets the bed and an open channel feeds the waterfall lip', () => {
  let blocks = 0, fragments = 0
  for (const [id, , x, y, z, sx, sy, sz, yaw] of batches) {
    if (x < falls.x - 3.3 || Math.abs(z - falls.z) > 2.85) continue
    if (sx >= .58) blocks++
    else fragments++
    const p = meshes[id].attributes.position
    const c = Math.cos(yaw), s = Math.sin(yaw)
    let buried = false, exposed = false
    for (let i = 0; i < p.count; i++) {
      const X = x + sx * p.getX(i) * c + sz * p.getZ(i) * s
      const Y = y + sy * p.getY(i)
      const Z = z + sz * p.getZ(i) * c - sx * p.getX(i) * s
      if (X <= falls.x && Y > falls.y) assert(Math.abs(Z - falls.z) > .6)
      if (buried && exposed) continue
      if (Y < land(X, Z)) buried = true
      else exposed = true
    }
    assert(buried && exposed, id + ' at ' + [x, z])
  }
  assert(blocks > 8 && fragments > 20)
  // A single forward ray used to terminate on the source plug. Check
  // a swath of the actual moving surface from the lip past that block.
  for (let x = falls.x + .1; x < falls.x + 2.9; x += .05) {
    for (const z of [falls.z - .18, falls.z, falls.z + .18]) {
      const c = creekAt(x, z)
      assert(c && c.depth > .025)
      assert(colliders.every(o => o.shape.height(x, z) < c.level))
    }
  }
})

test('broken rock frames the upper feeder with wet faces and submerged gravel on both banks', () => {
  const sides = [-1, 1].map(() => ({ crest: false, wet: false, gravel: false }))
  for (const [id, , x, y, z, sx, sy, sz, yaw] of batches) {
    if (x <= falls.x || x > falls.x + 1 || Math.abs(z - falls.z) > .82) continue
    assert(!colliders.some(o => o.x === x && o.z === z))
    const bank = sides[Number(z > falls.z)]
    const p = meshes[id].attributes.position, c = Math.cos(yaw), s = Math.sin(yaw)
    let low = Infinity, high = -Infinity
    for (let i = 0; i < p.count; i++) {
      const X = x + sx * p.getX(i) * c + sz * p.getZ(i) * s
      const Y = y + sy * p.getY(i)
      const Z = z + sz * p.getZ(i) * c - sx * p.getX(i) * s
      assert(X > falls.x && Math.abs(Z - falls.z) > .24)
      if (Y <= land(X, Z)) continue
      const height = Y - creekAt(X, Z).level
      low = Math.min(low, height)
      high = Math.max(high, height)
    }
    if (high > .12) bank.crest = true
    if (low < -.01 && high > .025) bank.wet = true
    if (id === 'pebble-lo' && Number.isFinite(high) && high < 0) bank.gravel = true
  }
  for (const bank of sides) assert(bank.crest && bank.wet && bank.gravel)
})

test('the trailing ferns anchor on exposed rock faces and leave the flow open', () => {
  creekPlants(env)
  const mesh = objects.find(o => o.name === 'Ferns in spring fractures')
  const { hinge, position } = mesh.geometry.attributes
  let previous, roots = 0
  for (let i = 0; i < position.count; i++) {
    assert(Math.abs(position.getZ(i) - falls.z) > .55)
    assert(position.getY(i) > falls.y)
    const x = hinge.getX(i), y = hinge.getY(i), z = hinge.getZ(i)
    if (previous === x) continue
    previous = x
    roots++
    const first = Math.min(...colliders.map(o => o.shape.face(12, z, 1, 0, y)))
    assert(Math.abs(12 + first - x) < .009)
  }
  assert(roots > 24)
})

test('curled pinnae expose both sides to spray while preserving the planted rib and player contacts', () => {
  function frond(pinnae) {
    const contacts = [], sites = []
    const brush = {
      register: () => 1,
      sample: (...args) => contacts.push(args),
      spray: { sample: (...args) => sites.push(args) },
    }
    let position
    const { leaf, finish } = foliageBed({ ...env, brush, add(geometry) {
      position = geometry.attributes.position
      return { userData: {} }
    } })
    const tip = leaf(new Vector3(14, 1, 23), 'maidenhair', 3, .35, .066, .3, 1.1, [1, 1, 1],
      { steps: 5, cols: pinnae ? 4 : 2, pinnae, twist: .5, swerve: .3 })
    finish('test', 14, true)
    return { contacts, sites, tip, point: i => new Vector3().fromBufferAttribute(position, i) }
  }
  const before = frond(false), after = frond(true)
  assert.deepEqual(after.contacts, before.contacts)
  assert.deepEqual(after.tip, before.tip)
  for (let row = 0; row <= 5; row++)
    assert.deepEqual(after.point(10 * row + 2), before.point(3 * row + 1))
  assert.equal(after.sites.length, 18)
  const { point } = after
  for (let row = 5; row <= 10; row++) {
    const k = row * 5
    const rim = point(k).lerp(point(k + 4), .5).sub(point(k + 2))
    const trough = point(k + 1).lerp(point(k + 3), .5).sub(point(k + 2))
    assert(rim.dot(trough) < 0)
    for (let j = 0; j < 3; j++) {
      const [id, x, y, z, r] = after.sites[3 * (row - 5) + j]
      assert.equal(id, 1)
      assert(point(k + j + 1).distanceTo(new Vector3(x, y, z)) < .000002)
      assert(r < before.sites[0][4])
    }
  }
})

test('the real fracture planting intercepts intermittent spray on a few separate hinges', () => {
  const brush = new BrushField()
  const spray = brush.spray = new SprayFronds(brush)
  creekPlants({ ...env, brush, batch() {}, add: geometry => ({ geometry, userData: {} }) })
  spray.setup(colliders)
  const flow = cascadeFlow()
  flow.enableFluid()
  const seen = new Set()
  let peak = 0
  for (let i = 0; i < 60; i++) {
    flow.advance(i, (x, z, base) => base, () => {})
    spray.step(flow)
    for (const blade of spray.active) {
      seen.add(blade.hinge.id)
      peak = Math.max(peak, Math.abs(blade.rib.x))
    }
  }
  assert(seen.size > 2 && seen.size < spray.blades.size / 4)
  assert(peak > .004 && peak <= .024)
  flow.reset()
  spray.step(flow)
  assert.equal(spray.air.length + spray.active.size, 0)
  assert(brush.data.slice(spray.start, spray.start + spray.count).every(v => !v))
  flow.fluid.dispose()
  brush.dispose()
})

function wade(x, z, yaw) {
  const player = new Walker(colliders, () => {}, () => {}, (x, z) => creekAt(x, z).level)
  return Object.assign(player, { x, z, y: land(x, z) + 1.62, yaw, heading: yaw })
}

test('forward wading climbs the two rock shelves and reaches the feeder on foot', () => {
  for (const [x, z, yaw, hz, forward] of [
    [fallsView[0], fallsView[1], fallsView[2], 60, 1],
    [pool.x, 21.84, -Math.PI / 2, 30, 0.52],
    [pool.x, 22, -Math.PI / 2, 60, 1],
    [pool.x, 22.12, -Math.PI / 2, 30, 0.52],
    [pool.x, 22.25, -Math.PI / 2, 60, 1],
  ]) {
    const p = wade(x, z, yaw)
    const supports = []
    let t = 0, entered = false
    while (p.x < falls.x + 0.16 && t < 10) {
      const { x, y, z, climb } = p
      t += 1 / hz
      p.move({ forward, side: 0 }, 1 / hz, t)
      if (Math.abs(p.x - landing) < 0.1 && Math.abs(p.z - falls.z) < 0.4) entered = true
      assert(!p.airborne && !p.swimming)
      assert(Math.hypot(p.x - x, p.z - z) * hz < 3 && Math.abs(p.y - y) * hz < 3)
      if (climb && climb !== p.climb) {
        // A display frame can include the first substep of the next climb.
        const [u, v] = locate(climb, climb.end)
        const floor = Math.max(land(u, v), ...colliders.map(o => o.shape.height(u, v)))
        assert(Math.abs(climb.base + climb.rise - floor) < 1e-5)
        assert(Math.hypot(u - p.x, v - p.z) < 0.05)
        supports.push(floor)
      }
    }
    assert(entered && p.x >= falls.x + 0.16)
    assert(supports.some(y => y > 0.9 && y < 1.3))
    assert(supports.some(y => y > 1.5 && y < 1.9))
    assert(standingHeight(p) > 2.1 && creekAt(p.x, p.z).depth > 0.02)
    for (let i = 0; i < hz * 4 && p.x > pool.x + 0.5; i++) {
      t += 1 / hz
      p.move({ forward: -1, side: 0 }, 1 / hz, t)
      assert(!p.climb)
    }
    assert(p.x < pool.x + 0.6 && !p.support && !p.airborne && p.depth > 0.15)
  }
})

test('a wader can wait under the falling water or back out of the first grip', () => {
  const p = wade(pool.x, pool.z, -Math.PI / 2)
  let t = 0
  function move(forward) {
    t += 1 / 60
    p.move({ forward, side: 0 }, 1 / 60, t)
  }
  while (!p.climb && t < 3) move(1)
  assert.equal(p.climb?.kind, 'mantle')
  const { x, z } = p.climb
  for (let i = 0; i < 8; i++) move(1)
  while (p.climb && t < 4) move(-1)
  assert(!p.climb && !p.support)
  for (let i = 0; i < 30; i++) move(0)
  // The shallower floor brings the first grip within reach sooner.
  // Backing out should still leave the body within the jet footprint.
  assert(Math.hypot(p.x - x, p.z - z) < 0.02)
  assert(Math.hypot(p.x - landing, p.z - falls.z) < 0.16 && p.depth > .44)
  assert(!p.climb && !p.airborne)
})

test('a stationary wader can request a reach at the falls with Jump', () => {
  const p = wade(landing, pool.z, -Math.PI / 2)
  p.move({ forward: 0, side: 0 }, 0.75, 0.75)
  assert(!p.climb && !p.airborne)
  assert(p.jump(0.75) && p.climb?.cascade)
})
