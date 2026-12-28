import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { materialPipelines } from '../gpu/pipelines.js'
import { shaderKey } from '../gpu/layout.js'

test('stable main and mirror draws reuse pipeline keys, but preserve bindings, winding and material changes', () => {
  const mesh = new T.Mesh(new T.BoxGeometry(), new T.ShaderMaterial({
    vertexShader: 'void main(){gl_Position=vec4(position,1.);}',
    fragmentShader: 'void main(){gl_FragColor=vec4(1.);}',
    uniforms: { reflected: { value: false } },
  }))
  const programs = {[shaderKey(mesh)]: {
    slots: 2, textures: [], vertex: 0, fragment: 1, mirrorVariant: true,
  }}
  const descriptor = []
  const bindings = []
  let draws=0, uniforms=0, keys=0
  const fakeDevice = {
    createShaderModule: () => ({}),
    createBindGroupLayout: () => ({}),
    createPipelineLayout: () => ({}),
    createBindGroup: () => ({}),
    createRenderPipeline(d) { descriptor.push(d); return d },
  }
  const materials = materialPipelines(fakeDevice, {programs, modules: ['','']}, {
    layout: () => ({layouts: [], attrs: [], key: 'position'}),
    draw: () => {draws++},
  }, {buffer: {},write: () => ++uniforms * 256}, {})
  const pass = {
    setPipeline() {},
    setBindGroup(_, group, offset) {bindings.push(offset[0])},
  }
  const main = {formats:['rgba8unorm'],sampleCount:4,depth:{}}
  const mirror = {formats:['rgba8unorm'],sampleCount:1,depth:{}}
  const draw = out => materials.draw(pass, mesh, out, {}, {}, null)
  // This is a JS API-work counter, not a GPU frame rate benchmark.
  const join = Array.prototype.join
  Array.prototype.join = function (sep) {
    if (sep === '/' && this.length===13 && Array.isArray(this[1])) keys++
    return join.call(this, sep)
  }
  try {
    let first, reflected
    for(let i=0;i<500;i++) {
      mesh.material.uniforms.reflected.value=false
      const a=draw(main)
      mesh.material.uniforms.reflected.value=true
      const b=draw(mirror)
      if (!i) { first=a; reflected=b }
      assert.equal(a,first); assert.equal(b,reflected)
    }
    assert.equal(keys,2)
    assert.equal(descriptor.length,2)
    assert.equal(draws,1000)
    assert.equal(uniforms,1000)
    assert.equal(bindings.at(-1),256000)
    mesh.material.uniforms.reflected.value=false
    mesh.scale.x=-1; mesh.updateMatrixWorld()
    const reversed=draw(main)
    assert.notEqual(reversed,first)
    assert.notEqual(reversed.primitive.frontFace,first.primitive.frontFace)
    mesh.scale.x=1;mesh.updateMatrixWorld()
    assert.equal(draw(main),first)
    mesh.material.depthWrite=false
    assert.equal(draw(main).depthStencil.depthWriteEnabled,false)
    mesh.material.depthWrite=true
    assert.equal(draw(main),first)
    mesh.material.alphaToCoverage=true
    assert.equal(draw(main).multisample.alphaToCoverageEnabled,true)
    mesh.material.alphaToCoverage=false
    assert.equal(draw(main),first)
    main.sampleCount=1
    assert.equal(draw(main).multisample.count,1)
    main.sampleCount=4
    assert.equal(draw(main),first)
    main.depth=undefined
    assert.equal(draw(main).depthStencil,undefined)
    main.depth={}
    assert.equal(draw(main),first)
    mesh.material.transparent=true
    assert(draw(main).fragment.targets[0].blend)
    mesh.material.transparent=false
    assert.equal(draw(main),first)
    const resized={...main,formats:['rgba8unorm']}
    assert.equal(draw(resized),first)
    assert.equal(draw(resized),first)
    assert.equal(uniforms,draws)
  } finally {
    Array.prototype.join=join
  }
})

function oceanPipeline(compile, profile, variants = {}) {
  const uniforms = {}
  for (const [key, value] of Object.entries({
    solar: { y: 0.81 }, sun: { y: 0.81 }, plankton: 0, darkness: 0, showSurface: true,
    showMesh: false, phoneEffects: true, reducedEffects: true, particleEffects: false,
  })) uniforms[key] = { value }
  const mesh = new T.Mesh(new T.PlaneGeometry(), new T.ShaderMaterial({ uniforms }))
  const source = { daylightVariant: true, slots: 1, textures: [], vertex: 0, fragment: 1, ...variants }
  const device = {
    createShaderModule: () => ({}), createBindGroupLayout: () => ({}),
    createPipelineLayout: () => ({}), createBindGroup: () => ({}),
    createRenderPipeline: descriptor => descriptor, createRenderPipelineAsync: compile,
  }
  const library = { programs: { [shaderKey(mesh)]: source }, modules: ['', ''] }
  const geometry = { layout: () => ({ layouts: [], attrs: [], key: 'ocean' }), draw() {} }
  const material = materialPipelines(device, library, geometry, { buffer: {}, write: () => 0 }, {}, profile)
  const target = { formats: ['rgba8unorm'], sampleCount: 1, depth: {} }
  const pass = { setPipeline() {}, setBindGroup() {} }
  return { uniforms, target, mesh, draw: (out = target, object = mesh) => material.draw(pass, object, out, {}, {}, null) }
}

test('sea and ripple pipelines isolate the immutable water choice through daylight promotion', async () => {
  for (const daylightVariant of [false, true]) {
    const pending = []
    const { mesh, draw, target } = oceanPipeline(d => new Promise(resolve => {
      pending.push({ descriptor: d, resolve })
    }), null, { adaptiveVariant: true, daylightVariant })
    mesh.material.uniforms.adaptiveWater = { value: false }
    const alternate = new T.Mesh(mesh.geometry, mesh.material.clone())
    alternate.material.uniforms.adaptiveWater.value = true
    const base = draw(), adaptive = draw(target, alternate)
    assert.deepEqual(base.fragment.constants, { 2: 0 })
    assert.deepEqual(adaptive.fragment.constants, { 2: 1 })
    assert.equal(base.fragment.module, adaptive.fragment.module)
    assert.equal(draw(), base)
    assert.equal(draw(target, alternate), adaptive)
    assert.equal(pending.length, daylightVariant ? 2 : 0)
    if (!daylightVariant) continue
    // Complete the experimental pipeline first. Neither material should
    // pick up the other's override, even when the render target changes.
    for (const i of [1, 0]) {
      assert.deepEqual(pending[i].descriptor.fragment.constants, { 1: 1, 2: i })
      pending[i].resolve(pending[i].descriptor)
      await Promise.resolve()
      assert.equal(draw(), i ? base : pending[0].descriptor)
      assert.equal(draw({ ...target }, alternate), pending[1].descriptor)
    }
    alternate.material.uniforms.darkness.value = 1
    assert.equal(draw(target, alternate), adaptive)
  }
})

test('the current light and layers select the ocean pipeline even on cache hits', async () => {
  const pending = []
  const { uniforms: u, target, draw } = oceanPipeline(descriptor => new Promise(resolve => {
    pending.push({ descriptor, resolve })
  }))
  u.phoneEffects.value = false
  const base = draw()
  assert.equal(pending.length, 0)
  u.phoneEffects.value = true
  assert.equal(draw(), base)
  assert.equal(draw(), base)
  assert.equal(pending.length, 1)
  const bright = pending[0].descriptor
  assert.deepEqual(bright.fragment.constants, { 1: 1 })
  assert.equal(bright.fragment.module, base.fragment.module)
  assert.equal(bright.layout, base.layout)
  assert.equal(bright.vertex, base.vertex)
  assert.equal(base.fragment.constants, undefined)
  const other = { ...target, sampleCount: 4 }
  const second = draw(other)
  assert.notEqual(base, second)
  assert.equal(pending.length, 2)
  u.particleEffects.value = true
  pending[0].resolve(bright)
  await Promise.resolve()
  assert.equal(draw(), base)
  u.particleEffects.value = false
  assert.equal(draw(), bright)
  assert.equal(draw(other), second)
  pending[1].resolve(pending[1].descriptor)
  await Promise.resolve()
  assert.equal(draw(other), pending[1].descriptor)
  assert.equal(draw({ ...target }), bright)
  for (const [name, value] of Object.entries({
    solar: { y: 0.28 }, sun: { y: 0 }, darkness: 0.01, plankton: 0.001,
    phoneEffects: false, reducedEffects: false, showSurface: false, showMesh: true, particleEffects: true,
  })) {
    const saved = u[name].value
    u[name].value = value
    assert.equal(draw(), base, name)
    u[name].value = saved
    assert.equal(draw(), bright)
  }
  assert.equal(pending.length, 2)
})

test('daylight failure keeps the complete ocean available with no retries or diagnostic changes', async () => {
  for (const compile of [() => { throw Error() }, () => Promise.reject(Error())]) {
    let attempts = 0
    const start = () => { attempts++; return compile() }
    const { draw } = oceanPipeline(start)
    const fallback = draw()
    await Promise.resolve()
    assert.equal(draw(), fallback)
    assert.equal(attempts, 1)
    const diagnostic = oceanPipeline(start, 'full')
    assert.equal(diagnostic.draw(), diagnostic.draw())
    assert.equal(attempts, 1)
  }
  const { draw } = oceanPipeline(undefined)
  assert.equal(draw(), draw())
})

test('only adjacent draws with the same pipeline, group and offset can skip a bind', () => {
  const first = {}, second = {}
  const mesh = new T.Mesh(new T.BoxGeometry(), new T.ShaderMaterial({
    uniforms: { albedo: { value: first } },
  }))
  const p = { slots: 1, vertex: 0, fragment: 1, textures: [
    { name: 'albedo', type: 'sampler2D', binding: 1, visibility: 2 },
  ] }
  const library = { programs: { [shaderKey(mesh)]: p }, modules: ['', ''] }
  const device = {
    createBindGroupLayout: () => ({}), createBindGroup: () => ({}),
    createShaderModule: () => ({}), createPipelineLayout: () => ({}),
    createRenderPipeline: () => ({}),
  }
  let offset = 0, uploads = 0, draws = 0
  const geometry = {
    layout: () => ({ layouts: [], attrs: [], key: '' }),
    draw() { draws++ },
  }
  const m = materialPipelines(device, library, geometry, { buffer: {}, write: () => offset }, {
    texture(t) { uploads++; return t },
  })
  const binds = []
  const pass = { setPipeline() {}, setBindGroup(i, g, offsets) { binds.push([g, offsets[0]]) } }
  const out = { formats: ['rgba8unorm'], sampleCount: 4, depth: {} }
  let pipeline
  function draw() { pipeline = m.draw(pass, mesh, out, {}, {}, pipeline) }
  draw()
  draw()
  offset = 256
  draw()
  mesh.material.uniforms.albedo.value = second
  draw()
  mesh.material.depthWrite = false
  draw()
  pipeline = undefined
  draw()
  assert.equal(draws, 6)
  assert.equal(uploads, 6)
  assert.deepEqual(binds.map(row => row[1]), [0, 256, 256, 256, 256])
  assert.equal(binds[0][0], binds[1][0])
  assert.notEqual(binds[1][0], binds[2][0])
  assert.equal(binds[2][0], binds[3][0])
})
