import test from 'node:test'
import assert from 'node:assert/strict'
import { describeTiles } from '../gpu/tiles.js'
import { shaderKey } from '../gpu/layout.js'
import { timestamps } from '../gpu/timing.js'
import { compile } from '../tools/gpu-shaders.mjs'

test('WebGPU keeps static, instanced, skinned and expanded points distinct', () => {
  const material = { defines: { FROND: 1 }, vertexShader: 'position', fragmentShader: 'sun' }
  const variants = [
    {},
    { isInstancedMesh: true },
    { isInstancedMesh: true, instanceColor: {} },
    { isSkinnedMesh: true },
    { isPoints: true },
  ]
  const keys = variants.map((v) => shaderKey({ material, ...v }))
  assert.equal(new Set(keys).size, variants.length)
  assert.equal(shaderKey({ material: { ...material } }), keys[0])
  assert.notEqual(shaderKey({ material: { ...material, fragmentShader: 'moon' } }), keys[0])
  assert.deepEqual(material.defines, { FROND: 1 })
})

test('WebGPU packs tile offsets in elements and preserves original triangle order across a turn', () => {
  for (const Index of [Uint16Array, Uint32Array]) {
    const array = Index.from({ length: 9000 }, (_, i) => i)
    const mesh = {
      geometry: { index: { array } },
      _multiDrawCount: 3,
      _multiDrawStarts: [3, 3300, 7101].map((i) => i * array.BYTES_PER_ELEMENT),
      _multiDrawCounts: [3210, 6, 45],
    }
    const table = new Uint32Array(100)
    const { dirty, count, groups } = describeTiles(mesh, table)
    assert(dirty)
    assert.equal(count, 3261)
    assert.equal(groups, 6)
    const output = new Index(count)
    for (let i = 0; i < groups * 3; i += 3) {
      const [start, offset, n] = table.slice(i, i + 3)
      assert(n <= 1024)
      output.set(array.subarray(start, start + n), offset)
    }
    assert.deepEqual(
      [...output],
      [...array.slice(3, 3213), ...array.slice(3300, 3306), ...array.slice(7101, 7146)],
    )
    assert(!describeTiles(mesh, table).dirty)
    mesh._multiDrawStarts[2] -= array.BYTES_PER_ELEMENT * 3
    assert(describeTiles(mesh, table).dirty)
    mesh._multiDrawCount = 2
    assert(!describeTiles(mesh, table).dirty)
  }
})

test('Shader translation tracks exact active bindings, per-stage limits and matrix slots', () => {
  const program = compile({
    defines: { COAST: 1 },
    vert: `uniform mat4 tide;
      varying vec2 coord;
      void main(){coord=uv;gl_Position=projectionMatrix*tide*vec4(position,1.);}`,
    frag: `varying vec2 coord;
      #if defined(COAST) && !defined(SHADOW)
      uniform sampler2DArray shore;
      #else
      uniform sampler2D other;
      #endif
      void main(){gl_FragColor=texture(shore,vec3(coord,0.));}`,
  })
  assert.deepEqual(program.attributes, ['position', 'uv'])
  assert.deepEqual(
    program.uniforms.map((u) => [u.name, u.slot]),
    [
      ['tide', 1],
      ['projectionMatrix', 5],
    ],
  )
  assert.equal(program.slots, 9)
  assert.deepEqual(program.textures, [
    { name: 'shore', type: 'sampler2DArray', binding: 1, visibility: 2 },
  ])
  assert.match(program.fragment, /texture_2d_array/)
  assert(!program.vertex.includes('img_shore'))
  assert(!program.fragment.includes('img_other'))
})

test('GPU timestamp collection stays disabled on unsupported adapters', () => {
  const timer = timestamps({ features: new Set() })
  assert.equal(timer.begin(), null)
  assert.equal(timer.writes(), undefined)
})
