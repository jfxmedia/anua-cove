import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { assets, geology, scenery } from '../src/geometry.js'
import { plant } from '../src/vegetation.js'
import { land, placements } from '../src/coast.js'
import { leePalms, mats } from '../src/island.js'
import { indexObstacles, nearby, trunk } from '../src/collisions.js'
import { Walker, resolve } from '../src/physics.js'
import { onFootprint } from '../src/rock-floor.js'

test('each rendered palm, tree instance and mature or daughter banana has a solid base', async (t) => {
  t.mock.method(T.TextureLoader.prototype, 'loadAsync', async () => new T.Texture())
  t.mock.method(GLTFLoader.prototype, 'loadAsync', async function (path) {
    const b = await readFile('public/' + path)
    return this.parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), '')
  })
  const loaded = await assets(() => {})
  const tile = placements(),
    world = new T.Scene(),
    list = []
  const env = scenery(
    world,
    { multisample: { value: true } },
    loaded,
    { brush() {}, flow: { cut() {} } },
    list,
    false,
  )
  geology(env, tile.rocks)
  const plants = plant(env, tile.palms)
  env.flush()
  indexObstacles(list)

  function solid(kind, x, z) {
    const o = nearby(list, x, z).find(
      (o) => o.kind === kind && o.bottom === undefined && onFootprint(o, x, z, 0),
    )
    assert(o, kind + ' missing at ' + x + ',' + z)
  }
  for (const [x, z] of [...tile.palms, ...leePalms]) solid('palm', x, z)
  const pivots = world.getObjectByName('Understory palms').geometry.attributes.hinge
  const roots = new Set()
  for (let i = 0; i < pivots.count; i++) {
    const x = pivots.getX(i),
      z = pivots.getZ(i)
    const id = x + ',' + z
    if (!roots.has(id)) solid('palm', x, z)
    roots.add(id)
  }
  assert.equal(roots.size, plants.palms)
  for (const [, x, z, , a] of mats) {
    solid('banana', x, z)
    solid('banana', x + 0.62 * Math.cos(a + 1.3), z + 0.62 * Math.sin(a + 1.3))
  }
  const matrix = new T.Matrix4()
  for (const name of ['tree', 'tree-lo']) {
    const trees = world.getObjectByName(name)
    assert(trees.count > 0)
    for (let i = 0; i < trees.count; i++) {
      trees.getMatrixAt(i, matrix)
      solid('tree', matrix.elements[12], matrix.elements[14])
    }
  }
  // Isolate each species from neighbouring objects so a rock or a second
  // plant cannot hide a missed contact. Approach along the local minor axis.
  for (const sample of [
    list.find((o) => o.kind === 'tree'),
    list.find((o) => o.kind === 'palm'),
    list.find((o) => o.kind === 'palm' && o.clearance),
    list.find((o) => o.kind === 'banana'),
  ])
    for (const jump of [false, true]) {
      const p = new Walker(
        [sample],
        () => {},
        () => {},
        () => -30,
      )
      p.yaw = p.heading = sample.a
      const dx = Math.sin(p.yaw),
        dz = Math.cos(p.yaw)
      p.x = sample.x + 1.26 * dx
      p.z = sample.z + 1.26 * dz
      p.y = land(p.x, p.z) + 1.62
      if (jump) assert(p.jump(0))
      for (let i = 1; i <= 12; i++) p.move({ forward: 1, side: 0, fast: jump }, 1 / 15, i / 15)
      const distance = (p.x - sample.x) * dx + (p.z - sample.z) * dz
      assert(distance >= sample.rz + 0.1 && distance < sample.rz + 0.27, sample.kind + ' ' + distance)
    }
})

test('an overhead trunk clears a walker below it but stops a rising jumper', () => {
  const o = trunk(0, 0, 0, 0, 0.15, 2.5, 'palm', 2)
  const p = { x: 0.1, z: 0, y: 1.62 }
  resolve(p, [o])
  assert.equal(p.x, 0.1)
  Object.assign(p, { y: 2.02, airborne: true, launchSpeed: 3.4 })
  resolve(p, [o])
  assert(p.x > 0.4)
})
