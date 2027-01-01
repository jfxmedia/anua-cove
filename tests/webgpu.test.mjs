import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { tilePlan } from '../gpu/tiles.js'
import { changedBlocks, instanceBatches } from '../gpu/instances.js'
import { sceneryVisibility } from '../src/visibility.js'
import { makeSurface } from '../src/surfaces.js'
import { shaderKey } from '../gpu/layout.js'
import { materialPipelines } from '../gpu/pipelines.js'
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

test('WebGPU spray quads ignore winding while retaining scene and water depth tests', () => {
  const material = new T.ShaderMaterial({ transparent: true, depthWrite: false })
  const point = new T.Points(new T.BufferGeometry(), material)
  const mesh = new T.Mesh(point.geometry, material)
  const pass = {
    setBindGroup() {},
    setPipeline(p) {
      this.pipeline = p
    },
  }
  const device = {
    createShaderModule() {},
    createBindGroupLayout() {},
    createPipelineLayout() {},
    createBindGroup() {},
    createRenderPipeline: (config) => config,
  }
  const programs = {}
  for (const obj of [point, mesh]) programs[shaderKey(obj)] = { slots: 1, textures: [] }
  const geometry = { layout: () => ({ layouts: [] }), draw() {} }
  const renderer = materialPipelines(device, { programs, modules: [] }, geometry, { write: () => 0 })
  for (const screen of [false, true]) {
    const out = { screen, formats: ['rgba8unorm'], sampleCount: 1, depth: true }
    renderer.draw(pass, point, out)
    assert.equal(pass.pipeline.primitive.topology, 'triangle-strip')
    assert.equal(pass.pipeline.primitive.cullMode, 'none')
    assert.equal(pass.pipeline.depthStencil.depthCompare, 'less-equal')
    assert.equal(pass.pipeline.depthStencil.depthWriteEnabled, false)
    renderer.draw(pass, mesh, out)
    assert.equal(pass.pipeline.primitive.topology, 'triangle-list')
    assert.equal(pass.pipeline.primitive.cullMode, 'back')
  }
})

test('WebGPU reuses alternating bindings while checking all inputs and pass boundaries', () => {
  const history = { value: { view: 1 } },
    source = { value: { view: 2 } }
  const mesh = new T.Mesh(new T.BufferGeometry(), new T.ShaderMaterial({ uniforms: { history, source } }))
  const textures = [
    { name: 'history', binding: 1 },
    { name: 'source', binding: 2 },
  ]
  const programs = { [shaderKey(mesh)]: { slots: 1, textures } }
  let reads = 0,
    sets = 0,
    groups = 0
  const device = {
    createShaderModule() {},
    createBindGroupLayout() {},
    createPipelineLayout() {},
    createBindGroup: ({ entries }) => ({ entries, id: ++groups }),
    createRenderPipeline: (config) => config,
  }
  const geometry = { layout: () => ({ layouts: [] }), draw() {} }
  const images = {
    texture(t) {
      reads++
      return t
    },
  }
  const { draw } = materialPipelines(device, { programs, modules: [] }, geometry, { write() {} }, images)
  const pass = {
    setPipeline() {
      sets++
    },
    setBindGroup(index, group) {
      assert.equal(group.entries[1].resource, history.value.view)
      assert.equal(group.entries[2].resource, source.value.view)
    },
  }
  const out = { formats: ['rgba8unorm'], sampleCount: 1 }
  const a = history.value,
    b = { view: 3 }
  let pipeline
  for (const image of [a, b, a, b, b]) {
    history.value = image
    pipeline = draw(pass, mesh, out, null, null, pipeline)
  }
  assert.equal(groups, 2)
  assert.equal(sets, 1)
  assert.equal(reads, 10)
  history.value = a
  source.value = { view: 4 }
  draw(pass, mesh, out)
  assert.equal(groups, 3)
  assert.equal(sets, 2)
})

test('WebGPU slides visible tiles, skips resident indices and forgets stale suffixes', () => {
  for (const Index of [Uint16Array, Uint32Array]) {
    const array = Index.from({ length: 9000 }, (_, i) => i)
    const mesh = {
      geometry: { index: { array }, drawRange: {} },
      _multiDrawStarts: new Int32Array(12),
      _multiDrawCounts: new Int32Array(12),
    }
    const plan = tilePlan(mesh)
    const output = new Uint32Array(array.length).fill(0xffffffff)
    function draw(runs) {
      mesh._multiDrawCount = runs.length
      const expected = []
      for (const [i, [start, count]] of runs.entries()) {
        mesh._multiDrawStarts[i] = start * array.BYTES_PER_ELEMENT
        mesh._multiDrawCounts[i] = count
        expected.push(...array.subarray(start, start + count))
      }
      mesh.geometry.drawRange.count = expected.length
      const { first, groups } = plan.update()
      assert(first >= 0 && first + expected.length <= output.length)
      let copied = 0
      for (let i = 0; i < groups * 3; i += 3) {
        const [start, offset, n] = plan.table.subarray(i, i + 3)
        assert(n <= 1024 && n > 0)
        assert(offset >= first && offset + n <= first + expected.length)
        output.set(array.subarray(start, start + n), offset)
        copied += n
      }
      assert.deepEqual([...output.subarray(first, first + expected.length)], expected)
      return copied
    }
    const runs = [[3, 3210], [3300, 6], [7101, 45]]
    assert.equal(draw(runs), 3261)
    assert.equal(draw(runs), 0)
    assert.equal(draw(runs.slice(1)), 0)
    assert.equal(draw([[3240, 9], ...runs.slice(1)]), 9)
    assert.equal(draw([[3240, 9], [3300, 6]]), 0)
    assert.equal(draw([[3240, 9], [3300, 6], [7101, 45]]), 45)
    // Grow through both ends of a resident run. Its middle remains in
    // place, while the second run has to slide to make room.
    draw([[300, 1500], [4002, 30]])
    assert.equal(draw([[210, 1800], [4002, 30]]), 330)
    assert.equal(draw([[210, 1911], [4002, 30]]), 141)
    assert.equal(draw([[180, 1941], [4002, 30]]), 30)
    // Merge two ranges and keep the larger intersection. A small gap
    // inside one chunk should never force a second workgroup.
    assert.equal(draw([[180, 3852], [5001, 6]]), 1917)
    draw([[210, 90], [501, 15]])
    assert.equal(draw([[180, 150], [501, 15]]), 150)
    // Occupy every run slot. Early gathers can overwrite already consumed
    // candidates, while the last run must still be reused at its offset.
    const packed = Array.from({ length: 12 }, (_, i) => [i * 90, 36])
    draw(packed)
    const shifted = packed.map(([start, count], i) => [i < 11 ? start + 45 : start, count])
    assert.equal(draw(shifted), 11 * 36)
    // Exercise alternating views, subsets of previous runs and near-full
    // buffers where a matching range would move the draw out of bounds.
    for (let mask = 3; mask < 256; mask++) {
      const view = []
      for (let i = 0; i < 8; i++) if (mask & (1 << i)) view.push([i * 1125, 1122])
      draw(view)
    }
  }
})

test('scenery masks retain stable source IDs across camera cuts and empty blocks', () => {
  const mesh = new T.InstancedMesh(new T.BoxGeometry(), new T.ShaderMaterial(), 67)
  const hinges = new T.InstancedBufferAttribute(Float32Array.from({ length: 67 }, (_, i) => 2 * i), 1)
  mesh.geometry.setAttribute('firstBlade', hinges)
  for (let i = 0; i < mesh.count; i++) {
    const front = [0, 31, 64, 66].includes(i)
    mesh.setMatrixAt(i, new T.Matrix4().makeTranslation(0, 0, front ? -5 : 5))
    mesh.setColorAt(i, new T.Color(i, 1, 0))
  }
  const batches = instanceBatches({
    limits: { maxStorageBufferBindingSize: 65536, maxComputeWorkgroupsPerDimension: 64 },
  })
  const visibility = sceneryVisibility(mesh, new T.Vector3(0, 1, 0), true, batches)
  const batch = batches.get(mesh)
  const table = new Uint32Array(9)
  const camera = new T.PerspectiveCamera(60, 1, 0.1, 30)
  function select(sign) {
    camera.lookAt(0, 0, sign)
    camera.updateMatrixWorld()
    visibility.prepare(camera, 0)
    return [...table.subarray(0, changedBlocks(batch, table, 0))]
  }
  const front = [0, 0, 0x80000001, 64, 2, 5]
  assert.deepEqual(select(-1), front)
  assert.equal(mesh.count, 4)
  assert.deepEqual(select(-1), [])
  assert.deepEqual(select(1), [0, 0, 0x7ffffffe, 32, 30, 0xffffffff, 64, 62, 2])
  assert.equal(mesh.count, 63)
  assert.deepEqual(select(-1), front)
  assert.equal(mesh.instanceMatrix.array[30], 5)
  assert.equal(mesh.instanceColor.array[3], 1)
  assert.equal(hinges.array[1], 2)
  assert.equal(changedBlocks(batch, table, 0), 0)
  visibility.dispose()
  assert.equal(batches.get(mesh), undefined)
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
    { name: 'shore', type: 'sampler2DArray', binding: 1, visibility: 2, samplerVisibility: 2 },
  ])
  assert.match(program.fragment, /texture_2d_array/)
  assert(!program.vertex.includes('img_shore'))
  assert(!program.fragment.includes('img_other'))
})

test('leaves retain cutouts, lighting and contact without binding wet surface inputs', () => {
  function surface(id, flags, multisample) {
    const m = makeSurface({ multisample: { value: multisample } }, { [id + '-n']: {} }, id, flags)
    return compile({ defines: m.defines, vert: m.vertexShader, frag: m.fragmentShader })
  }
  const wet = ['shoreMap', 'skyMap', 'twilightMap', 'causticMap', 'sandReflection']
  for (const msaa of [true, false]) {
    const leaf = surface('blade', ['FOLIAGE', 'LOCAL_COLOR', 'DOUBLE', 'BLADE', 'FLEX'], msaa)
    const textures = leaf.textures.map(t => t.name)
    for (const name of ['albedo', 'normalTex', 'shadowTex', 'movingTex', 'rotations', 'grit'])
      assert(textures.includes(name), name)
    assert.deepEqual(textures.filter(name => wet.includes(name)), [])
    for (const name of ['focus', 'multisample']) assert(leaf.uniforms.some(u => u.name === name), name)
    // Three 256-byte blocks, even for the flexible, normal-mapped undergrowth.
    assert(leaf.slots * 16 <= 768)
    assert.equal(leaf.mirrorVariant, true)
    assert.doesNotMatch(leaf.fragment, /textureSampleCompare\(/)
    assert.match(leaf.fragment, /textureSampleCompareLevel\(img_shadowTex,/)
    assert.match(leaf.fragment, /textureSampleCompareLevel\(img_movingTex,/)
    assert.match(leaf.fragment, /fwidth\([\s\S]*discard/)
  }
  const sand = surface('sand', ['GROUND', 'LOCAL_COLOR'], true)
  for (const name of wet) assert(sand.textures.some(t => t.name === name), name)
  assert.doesNotMatch(sand.fragment, /textureSampleCompare\(img_(shadowTex|movingTex),/)
  for (const name of ['shadowTex', 'movingTex'])
    assert(sand.fragment.includes('textureSampleCompareLevel(img_' + name + ','))
})

test('GPU timestamp collection stays disabled on unsupported adapters', () => {
  const timer = timestamps({ features: new Set() })
  assert.equal(timer.begin(), null)
  assert.equal(timer.writes(), undefined)
})

test('growing a tile output rebuilds even runs at the same offset', () => {
  const mesh = {
    geometry: { index: { array: new Uint32Array(65536) }, drawRange: { count: 3000 } },
    _multiDrawCount: 2,
    _multiDrawStarts: [0, 9000 * 4],
    _multiDrawCounts: [1500, 1500],
  }
  const plan = tilePlan(mesh)
  const cold = plan.update(4096, true)
  assert(cold.first + 3000 <= 4096)
  assert.equal(plan.update(4096).groups, 0)
  mesh._multiDrawCounts[1] = 6000
  mesh.geometry.drawRange.count = 7500
  const grown = plan.update(8192, true)
  assert(grown.first + 7500 <= 8192)
  let copied = 0
  for (let i = 0; i < grown.groups; i++) copied += plan.table[3 * i + 2]
  assert.equal(copied, 7500)
  assert.equal(plan.update(8192).groups, 0)
})
