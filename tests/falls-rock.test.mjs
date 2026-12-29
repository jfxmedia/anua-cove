import assert from 'node:assert/strict'
import test from 'node:test'
import { definesFor } from '../gpu/layout.js'
import { textureRequirements } from '../gpu/texture-limits.js'
import { cascadeFlow, rate } from '../src/cascade.js'
import { fallsGeology } from '../src/falls-geology.js'
import { ledgeBack, ledgeFront, ledgeHeight, ledgeWall } from '../src/falls-rock.js'
import { falls } from '../src/jungle-creek.js'
import { makeSurface } from '../src/surfaces.js'
import { compile } from '../tools/gpu-shaders.mjs'

const colliders = []
const textures = { reef: {}, 'reef-n': {} }
let mesh
fallsGeology({
  colliders,
  add(geometry, material, cast, reflect) {
    mesh = { geometry, material, cast, reflect }
    return mesh
  },
  material: (id, flags) => makeSurface({ multisample: { value: false } }, textures, id, flags),
})
const { shape } = colliders[0]

test('both impacts and the running films meet the actual stone collision triangles', () => {
  for (let j = -32; j <= 32; j++) {
    const z = falls.z + .02 * j
    for (const stage of [0, 1]) {
      const front = ledgeFront(stage, z)
      const impact = stage ? 14.37 : 15.05
      const end = stage ? ledgeFront(0, z) - .2 : ledgeBack(z)
      assert(front < impact && impact < end)
      for (const x of [front + .004, (front + impact) * .5, impact, end - .01]) {
        assert(Math.abs(shape.height(x, z) - ledgeHeight(stage, x, z)) < .003)
      }
    }
    if (Math.abs(z - falls.z) <= falls.width / 2) {
      // The jet must clear the cliff rather than disappear into the stone.
      for (let x = falls.x; x > 15.06; x -= .01) {
        const t = (falls.x - x) / falls.speed
        assert(shape.height(x, z) < falls.y + falls.drop - 4.905 * t * t)
      }
    }
  }
})

test('slow outer strands emerge clear of the chute and land on the mesh', () => {
  const flow = cascadeFlow()
  for (let i = 0; i < 2 * rate; i++) {
    flow.advance(i, () => falls.y, () => {})
    for (const parcel of flow.row(i)) {
      for (const arc of parcel.arcs.slice(0, 2)) {
        assert(Math.abs(shape.height(arc.hx, arc.hz) - arc.hy) < .003)
      }
    }
  }
})

test('foam and bubble contact follows both undercuts and the submerged toe', () => {
  for (const stage of [0, 1]) {
    for (let j = -32; j <= 32; j++) {
      const z = falls.z + .02 * j
      const lip = ledgeHeight(stage, ledgeFront(stage, z), z)
      for (let y = stage ? falls.y - .18 : 1.26; y < lip - .02; y += .033) {
        const hit = 13 + shape.face(13, z, 1, 0, y)
        assert(Math.abs(hit - ledgeWall(stage, y, z)) < .006)
      }
    }
  }
})

test('wet stone projects the reef scan, samples the pool and casts shadows in the mobile layout', () => {
  assert(mesh.cast && mesh.reflect)
  assert.equal(mesh.material.uniforms.albedo.value, textures.reef)
  assert.equal(mesh.material.uniforms.normalTex.value, textures['reef-n'])
  function program(material) {
    return compile({
      defines: definesFor({ material }),
      vert: material.vertexShader,
      frag: material.fragmentShader,
    })
  }
  const lit = program(mesh.material)
  const bindings = lit.textures.map((t) => t.name)
  for (const key of ['poolMap', 'albedo', 'normalTex', 'intertidal']) assert(bindings.includes(key))
  const limits = textureRequirements([lit])
  assert(limits.maxSampledTexturesPerShaderStage <= 16 && limits.maxSamplersPerShaderStage <= 16)
  assert.deepEqual(program(mesh.material.sunPass).attributes, ['position'])
})
