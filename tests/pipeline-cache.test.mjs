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
