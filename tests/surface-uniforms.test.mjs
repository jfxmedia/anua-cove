import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { parameters } from '../gpu/buffers.js'
import { foliageOrder } from '../gpu/renderer.js'
import { makeSurface } from '../src/surfaces.js'

function fixture(t) {
  const usage = globalThis.GPUBufferUsage
  globalThis.GPUBufferUsage = { UNIFORM: 1, COPY_DST: 2 }
  t.after(() => {
    if (usage) globalThis.GPUBufferUsage = usage
    else delete globalThis.GPUBufferUsage
  })
  let bytes
  const params = parameters({
    limits: { minUniformBufferOffsetAlignment: 256 },
    createBuffer: () => ({}),
    queue: { writeBuffer(_, offset, data, start, length) { bytes = data.slice(start, start + length) } },
  })
  const uniforms = [
    { name: 'modelMatrix', slot: 1, count: 1 },
    { name: 'viewMatrix', slot: 5, count: 1 },
    { name: 'fadeSphere', slot: 9, count: 1 },
    { name: 'sun', slot: 10, count: 1 },
  ]
  const program = { slots: 11, uniforms }
  const camera = { width: 809, height: 1465, direction: 1, viewMatrix: new T.Matrix4() }
  const sun = { value: new T.Vector3(1, 2, 3) }
  function surface() {
    const m = new T.Mesh()
    m.material = { sunPass: {}, uniforms: { sun, fadeSphere: { value: new T.Vector4(0, 0, 0, 30) } } }
    return m
  }
  return {
    params, surface, camera, sun, program,
    draw: (m, shader = program) => params.write(shader, m, camera),
    flush() { params.upload(); return bytes },
  }
}

test('scenery shares aligned offsets only for matching layouts, transforms, fades and world uniforms', t => {
  const { surface, program, draw, flush } = fixture(t)
  const a = surface(), b = surface()
  b.userData.fadeSphere = new T.Vector4(0, 0, 0, 30)
  assert.equal(draw(a), 0)
  assert.equal(draw(b, structuredClone(program)), 0)
  const moved = surface()
  moved.matrixWorld.makeTranslation(5, 6, 7)
  assert.equal(draw(moved), 256)
  const near = surface()
  near.userData.fadeSphere = new T.Vector4(0, 0, 0, 12)
  assert.equal(draw(near), 512)
  const local = surface()
  local.material.uniforms.sun = { value: new T.Vector3(4, 5, 6) }
  local.userData.fadeSphere = near.userData.fadeSphere
  assert.equal(draw(local), 768)
  const other = structuredClone(program)
  other.uniforms.at(-1).slot = 11
  other.slots++
  assert.equal(draw(local, other), 1024)
  const data = flush()
  assert.equal(data[64 + 16], 5)
  assert.equal(data[128 + 39], 12)
  assert.equal(data[192 + 40], 4)
  assert.equal(data[256 + 44], 4)
})

test('camera changes inside a submission and subsequent uploads get fresh surface values', t => {
  const { params, surface, camera, sun, draw, flush } = fixture(t)
  const m = surface()
  params.beginPass()
  assert.equal(draw(m), 0)
  params.beginPass()
  camera.viewMatrix.makeTranslation(9, 0, 0)
  sun.value.x = 7
  assert.equal(draw(m), 256)
  const data = flush()
  assert.equal(data[40], 1)
  assert.equal(data[64 + 40], 7)
  assert.equal(data[64 + 32], 9)
  sun.value.x = 8
  assert.equal(draw(m), 0)
  assert.equal(flush()[40], 8)
  m.isSkinnedMesh = true
  assert.equal(draw(m), 0)
  assert.equal(draw(m), 256)
  delete m.isSkinnedMesh
  delete m.material.sunPass
  assert.equal(draw(m), 512)
  assert.equal(draw(m), 768)
})

test('shadow materials still distinguish different local fields and slot positions', t => {
  const { surface, draw, program, flush } = fixture(t)
  const a = surface(), b = surface()
  for (const m of [a, b]) {
    delete m.material.sunPass
    m.material.defines = { SUN_PASS: 1 }
  }
  const swapped = structuredClone(program)
  swapped.uniforms[2].slot = 10
  swapped.uniforms[3].slot = 9
  assert.equal(draw(a), 0)
  assert.equal(draw(b), 0)
  assert.equal(draw(b, swapped), 256)
  assert.equal(draw(a, swapped), 256)
  const data = flush()
  assert.equal(data[39], 30)
  assert.equal(data[40], 1)
  assert.equal(data[64 + 43], 30)
  assert.equal(data[64 + 36], 1)
})

test('phone scenery preserves explicit order, transparent draws and ties inside each foliage group', () => {
  const surface = (id, ...flags) => new T.Mesh(undefined,
    makeSurface({ multisample: { value: true } }, {}, id, flags))
  const offshore = surface('earth', 'CANOPY')
  const palm = surface('frond', 'FOLIAGE', 'FROND')
  const fern = surface('fern', 'FOLIAGE', 'SOFT')
  const inland = surface('earth', 'CANOPY', 'DISTANT')
  const tree = surface('tree', 'WOOD')
  const other = new T.Mesh(undefined, tree.material)
  const crown = surface('pachira', 'FOLIAGE', 'COMPOUND')
  const blade = surface('blade', 'FOLIAGE', 'BLADE')
  const sky = new T.Mesh()
  sky.renderOrder = 2000
  const mist = surface('mist', 'SOFT')
  const spray = surface('spray', 'BLADE')
  mist.material.transparent = spray.material.transparent = true
  const list = [spray, mist, sky, inland, fern, palm, other, offshore, blade, crown, tree]
  const expected = [palm, tree, other, crown, blade, fern, offshore, inland, sky, mist, spray]
  assert.deepEqual(list.sort(foliageOrder).map(m => m.id), expected.map(m => m.id))
  assert.equal(fern.material.alphaToCoverage, true)
  assert.equal(blade.material.alphaToCoverage, true)
})
