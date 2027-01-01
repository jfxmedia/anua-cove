import assert from 'node:assert/strict'
import test from 'node:test'
import { Vector3 } from 'three'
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
    assert(mesh.geometry.index.array.every(j => j < position.count))
    triangles += mesh.geometry.index.count / 3
  }
  assert.equal(meshes.length, 20)
  assert.equal(colliders.length, 19)
  assert(triangles < 55_000, `keep the complete planting within the mesh budget (got ${triangles})`)
  for (const [x, z] of coastalPalms.paurotis.sites) {
    const bank = creekAt(x, z)?.bank
    assert(bank > .6 && bank < 2, 'place paurotis on dry roots alongside freshwater')
  }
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
