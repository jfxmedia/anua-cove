import assert from 'node:assert/strict'
import test from 'node:test'
import { definesFor } from '../gpu/layout.js'
import { makeSurface } from '../src/surfaces.js'
import { compile } from '../tools/gpu-shaders.mjs'

function surface(id, flags, mesh = {}, depth = true) {
  const lit = makeSurface({ multisample: { value: true } }, { 'pachira-n': {} }, id, flags)
  const material = depth ? lit.sunPass : lit
  return compile({
    defines: definesFor({ material, ...mesh }),
    vert: material.vertexShader,
    frag: material.fragmentShader,
  })
}
const instanced = { isInstancedMesh: true, instanceColor: {} }
const matrix = ['column0', 'column1', 'column2', 'column3']
const names = (items) => items.map((item) => item.name)

test('shadow streams retain wind, rain, contact and cutouts without fetching lighting inputs', () => {
  const flags = ['FOLIAGE', 'LOCAL_COLOR', 'COMPOUND', 'DOUBLE']
  const crown = surface('pachira', flags, instanced)
  assert.deepEqual(crown.attributes, ['breeze', 'position', 'uv', ...matrix])
  assert.deepEqual(names(crown.textures), ['rainCurve', 'ridgeCover', 'albedo'])
  assert.equal(crown.textures[0].visibility, 1)
  assert.deepEqual(names(crown.uniforms), ['rainTrack', 't', 'modelMatrix', 'viewMatrix', 'projectionMatrix'])
  const lit = surface('pachira', flags, instanced, false)
  for (const input of ['normal', 'shade', 'instanceColor']) assert(lit.attributes.includes(input))

  const leaf = surface('arum', ['DOUBLE', 'FOLIAGE', 'SOFT'], instanced)
  assert.deepEqual(leaf.attributes, ['hinge', 'firstBlade', 'position', 'uv', ...matrix])
  assert.deepEqual(names(leaf.textures), ['rainCurve', 'rotations', 'ridgeCover', 'albedo'])
  for (const name of ['fadeSphere', 'activeHinges', 't']) assert(names(leaf.uniforms).includes(name))
  assert.match(leaf.fragment, /discard/)

  const grass = surface('grass', ['FOLIAGE', 'LOCAL_COLOR', 'GRASS', 'FLEX'])
  assert.deepEqual(grass.attributes, ['hinge', 'breeze', 'position'])
  assert.deepEqual(names(grass.textures), ['rainCurve', 'rotations', 'ridgeCover'])
  assert.match(grass.fragment, /discard/)
})

test('opaque casters skip UVs while floor cutouts and animated hair keep theirs', () => {
  for (const flags of [['GROUND', 'LOCAL_COLOR'], ['GROUND', 'LOCAL_COLOR', 'CLIFF'], ['HEADLAND']]) {
    const slope = surface(flags.includes('HEADLAND') ? 'earth' : 'sand', flags)
    assert.deepEqual(slope.attributes, ['position'])
    assert.deepEqual(slope.textures, [])
  }
  const trunk = surface('tree', ['LOCAL_COLOR', 'BARK'], instanced)
  assert.deepEqual(trunk.attributes, ['position', ...matrix])
  assert.deepEqual(names(trunk.uniforms), ['modelMatrix', 'viewMatrix', 'projectionMatrix'])
  assert.deepEqual(trunk.textures, [])
  const floor = surface('sward', ['FLOOR_PATCH'], instanced)
  assert.deepEqual(floor.attributes, ['position', 'uv', ...matrix])
  assert(names(floor.uniforms).includes('floorEye'))
  assert.deepEqual(names(floor.textures), ['albedo'])
  const hair = surface('hair', ['TRAVELER', 'PART_HAIR'], { isSkinnedMesh: true })
  assert.deepEqual(hair.attributes, ['position', 'uv', 'skinIndex', 'skinWeight'])
  assert.deepEqual(names(hair.textures), ['boneTexture', 'albedo'])
})
