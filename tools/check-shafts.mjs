import assert from 'node:assert/strict'

// Instrument only the offline WebGPU check. Reduce the actual scattering
// and mist channels to sums on the GPU, without copying any scene images.
export async function checkShafts(page) {
  const result = await page.evaluate(async () => {
    const { view, renderer, player } = anua
    view.reset()
    player.reset()
    player.third = false
    anua.frame(.38, 28.13, -1.97, .18, 6, 8.5)
    await renderer.settle()
    const u = view.water.surfaceMaterial.uniforms
    const device = islandContext.getConfiguration().device
    const B = GPUBufferUsage
    const sums = device.createBuffer({ size: 12, usage: B.STORAGE | B.COPY_SRC | B.COPY_DST })
    const read = device.createBuffer({ size: 12, usage: B.MAP_READ | B.COPY_DST })
    const pipeline = await device.createComputePipelineAsync({
      layout: 'auto', compute: { module: device.createShaderModule({ code: `
        @group(0) @binding(0) var field: texture_2d<f32>;
        @group(0) @binding(1) var<storage,read_write> output: array<atomic<u32>,3>;
        @compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) i: vec3u) {
          let p = ((2u*i.xy+1u)*textureDimensions(field))/128u;
          let q = textureLoad(field,p,0);
          atomicAdd(&output[0],u32(round(q.g*q.g*65535.)));
          atomicAdd(&output[1],u32(round(q.a*255.)));
          if(q.b < .45){ atomicAdd(&output[2],u32(round(q.g*q.g*65535.))); }
        }` }) },
    })
    function texture(uniform) { return renderer.initTexture(uniform.value).view }
    async function measure() {
      renderer.info.reset()
      view.lighting.render(renderer, view.camera)
      const bind = device.createBindGroup({ layout: pipeline.getBindGroupLayout(0),
        entries: [{ binding: 0, resource: texture(u.lightField) }, { binding: 1, resource: { buffer: sums } }] })
      const encoder = device.createCommandEncoder()
      encoder.clearBuffer(sums)
      const pass = encoder.beginComputePass()
      pass.setPipeline(pipeline)
      pass.setBindGroup(0, bind)
      pass.dispatchWorkgroups(8, 8)
      pass.end()
      encoder.copyBufferToBuffer(sums, 0, read, 0, 12)
      device.queue.submit([encoder.finish()])
      await read.mapAsync(GPUMapMode.READ)
      const [beam, fog, near] = new Uint32Array(read.getMappedRange())
      read.unmap()
      return { beam, fog, near }
    }
    // Hold depth, camera, weather and sun still. Replace just one physical
    // input per comparison, then invalidate the affected maps.
    function setMap(depth, value) {
      const encoder = device.createCommandEncoder()
      encoder.beginRenderPass(depth ? {
        colorAttachments: [],
        depthStencilAttachment: { view: texture(u.movingTex), depthClearValue: value,
          depthLoadOp: 'clear', depthStoreOp: 'store' },
      } : { colorAttachments: [{ view: texture(u.cloudShade), loadOp: 'clear', storeOp: 'store',
        clearValue: [value, 0, 0, 1] }] }).end()
      device.queue.submit([encoder.finish()])
    }
    const previous = renderer.getRenderTarget()
    const eye = u.eyeDepth.value, solar = u.solar.value.y, humidity = u.humidity.value
    const rain = u.rainState.value.x
    try {
      const actual = await measure(), replay = await measure()
      setMap(false, 0)
      const overcast = await measure()
      setMap(false, 1)
      const open = await measure()
      u.humidity.value = .19
      const dry = await measure()
      u.humidity.value = 1.42
      const humid = await measure()
      u.rainState.value.x = .23
      const drizzle = await measure()
      u.rainState.value.x = rain
      u.humidity.value = humidity
      u.solar.value.y = -.3
      const night = await measure()
      u.solar.value.y = solar
      u.eyeDepth.value = .2
      const submerged = await measure()
      u.eyeDepth.value = eye
      setMap(true, 0)
      const closed = await measure()
      setMap(true, 1)
      const gap = await measure()
      await renderer.settle()
      return { actual, replay, overcast, open, dry, humid, drizzle, night, submerged, closed, gap }
    } finally {
      sums.destroy()
      read.destroy()
      u.eyeDepth.value = eye
      u.humidity.value = humidity
      u.rainState.value.x = rain
      u.solar.value.y = solar
      renderer.setRenderTarget(previous)
      view.reset()
    }
  })
  console.log('Shaft response', JSON.stringify(result))
  const { actual, replay, overcast, open, dry, humid, drizzle, night, submerged, closed, gap } = result
  assert.deepEqual(actual, replay)
  assert(actual.beam > 0 && actual.beam <= open.beam)
  assert.equal(overcast.beam, 0)
  assert.equal(overcast.fog, open.fog)
  assert.equal(night.beam, 0)
  assert.equal(submerged.beam + submerged.fog, 0)
  assert(humid.beam > dry.beam && humid.fog > dry.fog)
  assert.notEqual(drizzle.beam, humid.beam)
  assert(gap.near > open.near && open.near > closed.near)
}
