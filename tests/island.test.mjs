import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { assets, geology, scenery } from '../src/geometry.js'
import { batchBeachRocks, batchBeachShadows, batchCoastCells } from '../src/beach-mesh.js'
import { plant } from '../src/vegetation.js'
import { groundCover } from '../src/understory.js'
import { land, crossing, placements, islandSurvey, forestSurvey } from '../src/coast.js'
import { creekAt } from '../src/jungle-creek.js'
import { BrushField } from '../src/brush.js'
import { indexObstacles, nearby } from '../src/collisions.js'
import { Walker, resolve } from '../src/physics.js'
import { traveler } from '../src/traveler.js'

test('original planting survey, raised interior, and the eastern land bridge', () => {
  for (const [x, z, y] of [
    [-7.78, -1, -0.1353952141],
    [-5, 1.5, 0.2260563049],
    [12, 3, 0.4599921822],
    [7, 14, -0.6563368918],
    [0, 4, 0.3420154048],
    [5, 1, 0.1519537776],
    [-14, -7, -0.2691577999],
  ])
    assert(Math.abs(islandSurvey(x, z) - y) < 1e-8)
  for (let z = -36; z <= 70; z += 0.5) {
    assert(land(-48, z) < 0 && land(1104, z) < 0)
    for (let x = -48; x <= 48; x += 0.5) {
      const h = land(x, z)
      if (z === -36 || (z === 70 && x < 7)) assert(h < 0)
      if (z > 20) assert(h < (x <= -28 ? 3.55 : 7.5))
      if (z > 24 && z < 53 && Math.abs(x) < 35) assert(h > 0.28 || creekAt(x, z)?.bank < 0)
    }
  }
})

test('sand rises through the old shelf and eases into the higher island', () => {
  for (const x of [-6, -4, -2.7, -1.7, 0, 1.8, 2.8]) {
    for (let z = 4; z < 10; z += 0.25) {
      const grade = (land(x, z + 0.25) - land(x, z)) * 4
      assert(grade > 0.035 && grade < 0.21, `grade ${grade} at ${x},${z}`)
    }
    assert(land(x, 10) > 1)
  }
  for (const [x, z] of [
    [-7.78, -1],
    [12, -2],
    [0, -4],
  ])
    assert(Math.abs(land(x, z) - islandSurvey(x, z)) < 1e-8)
  for (const [x, z] of [
    [0, 24],
    [-12, 24],
    [17, 24],
    [0, 23],
  ])
    assert(Math.abs(forestSurvey(x, z) - islandSurvey(x, z) - 0.9) < 1e-8)
})

test('walk both ways between beaches through the planted scene', async (t) => {
  t.mock.method(T.TextureLoader.prototype, 'loadAsync', async () => new T.Texture())
  t.mock.method(GLTFLoader.prototype, 'loadAsync', async function (path) {
    const b = await readFile('public/' + path)
    return this.parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), '')
  })
  const loaded = await assets(() => {}),
    world = new T.Scene(),
    tile = placements()
  const u = { multisample: { value: true }, soles: { value: new T.Vector4() } }
  const colliders = [],
    brush = new BrushField()
  const env = scenery(world, u, loaded, { brush() {}, flow: { cut() {} } }, colliders, false)
  env.brush = brush
  geology(env, tile.rocks)
  const plants = plant(env, tile.palms)
  t.diagnostic(JSON.stringify(plants))
  assert(plants.seedlings > 2000 && plants.saplings > 1800 && plants.palms > 400)
  assert(plants.climbers > 100 && plants.spans > 45 && plants.trailers > 12)
  assert(plants.fernMats > 130 && plants.fronds > 1600)
  assert(plants.bromeliads > 50 && plants.airPlants > 50 && plants.runners > 30)
  assert(plants.flowers > 8 && plants.flowers < plants.bromeliads / 2)
  assert(plants.maidenhairs > 200 && plants.spikemoss > 200 && plants.litter > 1000)
  // Cell culling and batching must keep every surface on the correct pivot.
  const parts = [
    'Understory and climbing leaves',
    'Forest seedlings',
    'Understory palms',
    'Sapling stems',
    'Woody lianas',
  ]
  let triangles = 0
  for (const name of parts) {
    const mesh = world.getObjectByName(name)
    assert(mesh.userData.foliageRange <= 30)
    const { position, hinge } = mesh.geometry.attributes
    const indices = mesh.geometry.index.array
    triangles += indices.length / 3
    mesh.geometry.computeBoundingSphere()
    assert(Number.isFinite(mesh.geometry.boundingSphere.radius))
    if (!hinge) {
      assert.equal(name, 'Woody lianas')
      continue
    }
    assert.equal(position.count, hinge.count)
    for (let i = 0; i < indices.length; i += 3) {
      const slot = hinge.getW(indices[i])
      assert(brush.hinges[slot])
      assert.equal(hinge.getW(indices[i + 1]), slot)
      assert.equal(hinge.getW(indices[i + 2]), slot)
    }
  }
  assert(triangles < 650000)
  const bananas = world.getObjectByName('Banana mats').geometry
  const { uv, hinge, position } = bananas.attributes
  assert(bananas.index.count / 3 < 149474, 'stay below the old 19-mat triangle count')
  const dry = new Set()
  let drop = 0
  for (let i = 0; i < position.count; i++) {
    if (Math.floor(uv.getX(i) * 4) !== 2) continue
    dry.add(hinge.getW(i))
    drop = Math.max(drop, hinge.getY(i) - position.getY(i))
  }
  assert(!dry.has(0) && dry.size > 10 && drop > 1, 'hanging dry leaves have live pivots')
  // These batches share a material. Slot zero is for fixed moss and litter.
  const gardens = world.getObjectByName('Bark gardens')
  const banks = world.getObjectByName('Fern banks and leaf litter')
  assert.equal(banks.material, gardens.material)
  assert(gardens.material.defines.NORMAL_MAP)
  assert(gardens.layers.isEnabled(1) && !banks.layers.isEnabled(1))
  const fronds = new Set()
  let added = 0
  for (const { geometry: g } of [gardens, banks]) {
    const { position, hinge, breeze, uv } = g.attributes
    const indices = g.index.array
    added += indices.length / 3
    assert.equal(position.count, hinge.count)
    for (let i = 0; i < position.count; i++) {
      assert(hinge.getZ(i) > 13)
      const slot = hinge.getW(i)
      if (!slot) assert.equal(breeze.getX(i), 0)
      else assert(brush.hinges[slot])
      if (uv.getY(i) < 0.5 && g === gardens.geometry) fronds.add(slot)
    }
    for (let i = 0; i < indices.length; i += 3) {
      assert.equal(hinge.getW(indices[i]), hinge.getW(indices[i + 1]))
      assert.equal(hinge.getW(indices[i]), hinge.getW(indices[i + 2]))
    }
  }
  assert.equal(fronds.size, plants.fronds)
  assert(added < 340000)
  // Probe an eye-level fern with a fingertip, then let it settle. Its
  // attachment must be on a rendered trunk triangle even after contact.
  const sites = Array.from(brush.cells.values()).flat()
  const lobe = sites.find(
    (s) =>
      fronds.has(s.hinge.id) &&
      Math.abs(s.hinge.pivot.x + 2.21) < 0.22 &&
      Math.abs(s.hinge.pivot.z - 20.65) < 0.2 &&
      Math.abs(s.y - land(s.x, s.z) - 1.5) < 0.21,
  )
  assert(lobe)
  const fixed = lobe.hinge.pivot.clone()
  const triangle = new T.Triangle(),
    closest = new T.Vector3()
  assert(
    world.children.some((o) => {
      if (o.name !== 'Coconut trunks') return false
      const g = o.geometry
      for (let i = 0; i < g.index.count; i += 3) {
        for (const [k, v] of [triangle.a, triangle.b, triangle.c].entries())
          v.fromBufferAttribute(g.attributes.position, g.index.getX(i + k))
        if (triangle.closestPointToPoint(fixed, closest).distanceTo(fixed) < 0.00001) return true
      }
      return false
    }),
  )
  const finger = new T.Vector3(lobe.x + 0.021, lobe.y, lobe.z)
  brush.step([{ a: finger, b: finger, radius: 0.045 }], 0)
  assert(lobe.hinge.angle.length() > 0)
  for (let i = 1; i <= 60; i++) brush.step([], i / 30)
  assert.equal(lobe.hinge.angle.length(), 0)
  assert.deepEqual(lobe.hinge.pivot, fixed)
  brush.reset()
  // Select a reachable pendant shoot by its high pivot and low contact
  // site. Its leaves must move on contact without moving the anchor.
  const stems = world.getObjectByName('Sapling stems').geometry.attributes.hinge
  const trailers = new Set()
  for (let i = 0; i < stems.count; i++) {
    if (stems.getY(i) - land(stems.getX(i), stems.getZ(i)) > 2.4) trailers.add(stems.getW(i))
  }
  assert.equal(trailers.size, plants.trailers)
  const tip = sites.find((s) => trailers.has(s.hinge.id) && s.y - land(s.x, s.z) < 1.62)
  assert(tip)
  const anchor = tip.hinge.pivot.clone()
  const hand = new T.Vector3(tip.x + 0.048, tip.y, tip.z)
  brush.step([{ a: hand, b: hand, radius: 0.072 }], 0)
  assert(tip.hinge.angle.length() > 0)
  assert.deepEqual(tip.hinge.pivot, anchor)
  brush.reset()
  groundCover(env)
  env.flush()
  for (const id of ['limpet', 'shelf', 'shelf-lo', 'limpet-lo', 'whelk', 'coral', 'driftwood']) {
    const mesh = world.getObjectByName(id)
    assert(mesh?.count > 0, id)
    const { albedo, normalTex, drainageMap } = mesh.material.uniforms
    assert.equal(albedo.value, loaded.tex.strand)
    assert.equal(normalTex.value, loaded.tex['strand-n'])
    assert.equal(drainageMap.value, loaded.tex['strand-runoff'])
    assert(mesh.material.defines.RUNOFF)
  }
  const stones = world.children.filter(m => ['limpet', 'shelf'].includes(m.material?.name))
  const indices = stones.reduce((n, m) => n + m.count * m.geometry.index.count, 0)
  const beach = batchBeachRocks(world, env)
  assert(stones.every(m => !m.parent))
  assert.equal(beach.geometry.index.count, indices)
  assert.equal(beach.geometry.attributes.shade.count, beach.geometry.attributes.position.count)
  assert.equal(beach.material.uniforms.armTex.value, loaded.tex['strand-arm'])
  assert(beach.userData.surveyedWater && beach.layers.isEnabled(1) && beach.layers.isEnabled(2))
  const debris = world.children.filter(m =>
    ['driftwood', 'shell', 'whelk', 'coral', 'pebble-lo'].includes(m.name))
  const casters = debris.filter(m => m.layers.isEnabled(1))
  const shadowIndices = casters.reduce((n, m) => n + m.geometry.index.count *
    (m.userData.sunCasters?.filter(Boolean).length ?? m.count), 0)
  const shadow = batchBeachShadows(world, env)
  assert.equal(shadow.geometry.index.count, shadowIndices)
  assert.equal(shadow.layers.mask, 2)
  assert(debris.every(m => !m.layers.isEnabled(1) && m.layers.isEnabled(0)))
  const cells = new Map()
  for (const name of ['Stranded wood', 'Exposed roots', 'Petioles'])
    cells.set(name, world.children.filter(m => m.name === name))
  batchCoastCells(world, env)
  for (const [name, sources] of cells) {
    assert(sources.length > 1)
    const visible = world.children.filter(m => m.name === name && m.visible)
    assert.equal(visible.length, 1)
    const [batch] = visible
    assert.equal(batch.userData.waterContact, false)
    assert(batch.layers.isEnabled(1) && !batch.layers.isEnabled(2))
    assert.equal(batch.geometry.index.count, sources.reduce((n, m) => n + m.geometry.index.count, 0))
    if (name === 'Petioles') {
      let i = 0
      for (const m of sources) {
        const hinges = m.geometry.attributes.hinge.array
        assert.deepEqual(batch.geometry.attributes.hinge.array.subarray(i, i + hinges.length), hinges)
        i += hinges.length
      }
    } else assert(sources.every(m => m.parent === world && !m.visible && !m.layers.mask))
  }
  indexObstacles(colliders)
  // Each connected frond stays rigid under contact, including paired
  // calathea stalks and blades, even in the reduced geometry batches.
  const expected = { fern: 20, arum: 9, calathea: 8 }
  for (const [id, count] of Object.entries(expected)) {
    for (const suffix of ['', '-lo']) {
      const mesh = world.getObjectByName(id + suffix)
      const { hinge, firstBlade } = mesh.geometry.attributes
      const slots = new Set()
      for (let i = 0; i < hinge.count; i++) slots.add(hinge.getW(i))
      assert.equal(slots.size, count, id + suffix)
      const index = mesh.geometry.index.array
      for (let j = 0; j < index.length; j += 3) {
        assert.equal(hinge.getW(index[j]), hinge.getW(index[j + 1]))
        assert.equal(hinge.getW(index[j]), hinge.getW(index[j + 2]))
      }
      if (mesh.count > 1) assert.equal(firstBlade.getX(1) - firstBlade.getX(0), count)
    }
  }
  assert(brush.hinges.length < 56000)
  const avatar = traveler(world, env, loaded, u)
  const p = new Walker(colliders, () => {})
  assert.equal(avatar.body.length, 15)
  for (const side of ['L', 'R'])
    assert(avatar.body.some(({ from, to }) => from.name === 'Hand' + side && to.name === 'Tips' + side))
  const full = colliders.slice()
  for (const o of colliders) {
    const a = { x: o.x + 0.075, z: o.z - 0.055 },
      b = { ...a }
    resolve(a, colliders)
    resolve(b, full)
    assert.deepEqual(a, b)
  }
  assert(nearby(colliders, 0, 17).length < colliders.length / 10)
  p.x = crossing(1)
  p.z = 1
  p.y = land(p.x, p.z) + 1.62
  let peak = 0
  const times = []
  brush.rotations.onUpdate()
  let frames = 0,
    touches = 0
  for (const sign of [1, -1]) {
    const goal = sign === 1 ? 66 : 0.3
    for (let i = 0; i < 1200 && (goal - p.z) * sign > 0; i++) {
      const time = ++frames / 30
      p.yaw = Math.atan2(p.x - crossing(p.z + 0.8 * sign), -0.8 * sign)
      p.move({ forward: 1, side: 0 }, 1 / 30, time)
      assert(!p.swimming)
      avatar.update(p, time, sign > 0)
      const before = performance.now()
      brush.step(avatar.body, time)
      times.push(performance.now() - before)
      peak = Math.max(peak, brush.active.size)
      brush.rotations.clearUpdateRanges()
      brush.rotations.onUpdate()
      if (brush.active.size) touches++
    }
    assert((goal - p.z) * sign <= 0, 'blocked at ' + p.x + ',' + p.z)
  }
  assert(touches > 0)
  times.sort((a, b) => a - b)
  t.diagnostic(
    JSON.stringify({
      frames,
      touches,
      peak,
      hinges: brush.hinges.length - 1,
      brushP95Ms: times[Math.floor(0.95 * frames)],
      brushMeanMs: times.reduce((a, b) => a + b) / frames,
    }),
  )
  // Cross the two former lateral walls well away from the path.
  for (const sign of [-1, 1]) {
    p.reset()
    p.x = sign * 13.25
    p.z = 42
    p.y = land(p.x, p.z) + 1.62
    p.yaw = -sign * Math.PI * 0.5
    for (let i = 1; i <= 540; i++) p.move({ forward: 1, side: 0 }, 1 / 30, i / 30)
    assert(sign * p.x > 44, 'blocked on lateral traverse at ' + p.x + ',' + p.z)
  }
  avatar.dispose()
  brush.dispose()
})
