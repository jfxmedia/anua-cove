import assert from 'node:assert/strict'
import test from 'node:test'
import sharp from 'sharp'
import { Triangle, Vector3 } from 'three'
import { inset, land, pigments, shore, verge } from '../src/coast.js'
import { nearestTrail } from '../src/mountain.js'
import { BrushField } from '../src/brush.js'
import { coastalPalms, plantCoastalPalms } from '../src/coastal-palms.js'
import { creekAt } from '../src/jungle-creek.js'

function survey(brush, compact = false) {
  const meshes = []
  const colliders = []
  plantCoastalPalms({
    brush, colliders, compact,
    material: name => name,
    add(geometry, material) {
      const mesh = { geometry, material, userData: {} }
      meshes.push(mesh)
      return mesh
    },
  })
  return { meshes, colliders }
}

test('the three short palms keep the same crown geometry and stem collisions across profiles', () => {
  const { meshes, colliders } = survey()
  const compact = survey(undefined, true)
  assert.deepEqual(compact.colliders, colliders)
  let triangles = 0
  for (const [i, mesh] of meshes.entries()) {
    const { position, normal } = mesh.geometry.attributes
    assert.deepEqual(compact.meshes[i].geometry.attributes.position.array, position.array)
    assert(normal.array.every(Number.isFinite))
    if (mesh.name.endsWith(' fronds')) {
      for (let j = 0; j < position.count; j++)
        assert(position.getY(j) > land(position.getX(j), position.getZ(j)), mesh.name + ' clears the bank')
    }
    assert(mesh.geometry.index.array.every(j => j < position.count))
    triangles += mesh.geometry.index.count / 3
  }
  assert.equal(meshes.length, 20)
  assert.equal(colliders.length, 19)
  assert(triangles < 100_000, `keep the complete planting within the mesh budget (got ${triangles})`)
  for (const [x, z] of coastalPalms.paurotis.sites) {
    const bank = creekAt(x, z)?.bank
    assert(bank > .6 && bank < 2, 'place paurotis on dry roots alongside freshwater')
  }
})

test('short palms occupy sandy edges, dry woodland gaps and unflooded creek banks', () => {
  const { silver, buccaneer, paurotis } = coastalPalms
  for (const [x, z] of silver.sites) {
    const y = land(x, z)
    assert(y > .4 && Math.min(z - shore(x), inset(x, z)) > 3.5)
    assert(pigments(x, z, y)[0] < .5, 'sand still dominates at the edge of the scrub')
  }
  for (const [x, z] of buccaneer.sites) {
    const y = land(x, z)
    const [forest, damp] = pigments(x, z, y)
    assert(y > .8 && forest > .65 && damp < .45 && !creekAt(x, z))
  }
  const { colliders } = survey()
  const roots = colliders.map(stem => {
    // The trunk footprint spans the root and the top of the curved cane.
    const dx = (stem.rx - stem.rz) * Math.cos(stem.a)
    const dz = -(stem.rx - stem.rz) * Math.sin(stem.a)
    const x = stem.x - dx, z = stem.z - dz
    assert(verge(x, z) > 1 && (nearestTrail(x, z)?.distance ?? Infinity) > 1.5)
    return { x, z, topX: stem.x + dx, topZ: stem.z + dz }
  })
  for (const [X, Z] of paurotis.sites) {
    const clump = roots.filter(({ x, z }) => Math.hypot(X - x, Z - z) < .6)
    assert.equal(clump.length, paurotis.canes.length)
    for (const { x, z } of clump) {
      const { bank, level } = creekAt(x, z)
      assert(bank > .25 && bank < 2 && land(x, z) > level)
    }
    const lead = clump.find(({ x, z }) => Math.hypot(X - x, Z - z) < .01)
    assert(creekAt(lead.topX, lead.topZ).bank < creekAt(X, Z).bank, 'lead cane leans into the opening')
  }
})

test('overlapping leaf blades fill the inner crown at every site and retain separate springs', () => {
  const brush = new BrushField()
  const { meshes } = survey(brush)
  const face = new Triangle(), center = new Vector3(), pivot = new Vector3()
  const sampled = new Set()
  for (const cell of brush.cells.values())
    for (const point of cell) sampled.add(point.hinge.id)
  for (const mesh of meshes.filter(m => m.name.endsWith(' fronds'))) {
    const { index, attributes: { position, uv, hinge } } = mesh.geometry
    const fronds = new Set()
    let inner = 0
    for (let i = 0; i < index.count; i += 3) {
      const a = index.getX(i)
      if (uv.getX(a) >= .875) continue // exclude ribs and unopened spears
      fronds.add(hinge.getW(a))
      face.setFromAttributeAndIndices(position, a, index.getX(i + 1), index.getX(i + 2))
      face.getMidpoint(center)
      pivot.fromBufferAttribute(hinge, a)
      if (center.distanceToSquared(pivot) < .75 ** 2) inner += face.getArea()
    }
    // One-sided blade area within 75 cm of the individual attachments.
    // The sparse crowns had under 1.6 square metres even in the clumps.
    assert(inner > 4, mesh.name)
    const minimum = mesh.name.startsWith('Paurotis') ? 40 : 18
    assert(fronds.size >= minimum)
    for (const slot of fronds) assert(sampled.has(slot), 'each leaf responds to contact')
  }
  brush.dispose()
})

test('a passing body bends sampled fronds from each species and releases them', () => {
  const brush = new BrushField()
  const { meshes } = survey(brush)
  const samples = new Map()
  for (const cell of brush.cells.values())
    for (const sample of cell)
      if (sample.y < sample.hinge.pivot.y + .3) samples.set(sample.hinge.id, sample)
  for (const species of Object.values(coastalPalms)) {
    const mesh = meshes.find(m => m.name === species.name + ' fronds')
    const { hinge } = mesh.geometry.attributes
    const ids = new Set()
    for (let i = 0; i < hinge.count; i++) ids.add(hinge.getW(i))
    const point = [...ids].map(id => samples.get(id)).find(Boolean)
    assert(point, species.name)
    const a = new Vector3(point.x - .22, point.y + .04, point.z)
    const b = new Vector3(point.x + .22, point.y + .04, point.z)
    brush.reset()
    brush.step([{ a, b, radius: .10 }], 0)
    assert(brush.active.has(point.hinge))
    assert(point.hinge.angle.lengthSq() > 0)
    for (let frame = 1; frame <= 160; frame++) brush.step([], frame / 60)
    assert.equal(point.hinge.angle.lengthSq(), 0)
  }
  brush.dispose()
})

test('articulated fans, pinnae and ribs keep separate registered scan strips', async () => {
  const { meshes } = survey()
  const lanes = new Set()
  for (const mesh of meshes) {
    if (mesh.name.endsWith(' stems')) {
      assert.equal(mesh.material, 'bark')
      continue
    }
    assert.equal(mesh.material, 'coastal-leaf')
    const { index, attributes: { uv } } = mesh.geometry
    const lane = i => Math.floor(uv.getX(index.getX(i)) * 8)
    for (let i = 0; i < index.count; i += 3) {
      const strip = lane(i)
      assert.equal(lane(i + 1), strip)
      assert.equal(lane(i + 2), strip)
      lanes.add(strip)
      if (strip < 6) assert.equal(strip >= 3, mesh.name.startsWith('Buccaneer'))
    }
  }
  assert.equal(lanes.size, 8)
  const color = sharp('public/assets/coastal-leaf.webp')
  const finish = sharp('public/assets/coastal-leaf-n.webp')
  for (const map of [color, finish]) {
    const { width, height, channels } = await map.metadata()
    assert.deepEqual([width, height, channels], [512, 1024, 4])
  }
  const alpha = await color.extractChannel(3).raw().toBuffer()
  const at = (x, y) => alpha[y * 512 + x]
  for (let strip = 0; strip < 3; strip++) {
    const x = strip * 64
    assert(at(x + 32, 978) < 100 && at(x + 18, 978) > 200 && at(x + 46, 978) > 200)
  }
  assert(alpha.every((a, i) => i % 512 < 448 || a === 255), 'solid petiole')
  const tissue = await finish.extractChannel(3).raw().toBuffer()
  assert(new Set(tissue).size > 20)
})
