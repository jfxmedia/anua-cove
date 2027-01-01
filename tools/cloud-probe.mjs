// Offline only. Use the actual dome integral and the browser's trilinear
// sampler to check the scalar beam that lights the rest of the island.
import assert from 'node:assert/strict'
import glslang from '@webgpu/glslang'
import { translate } from 'naga-wasm'
import { cloudField, cloudsGLSL, cloudTransmission } from '../src/clouds.js'
import { cloudNoise } from '../src/cloud-noise.js'
import { smooth } from '../src/coast.js'

export async function checkCloudProbe(page) {
  const input = [], reference = []
  for (const [seed, t, hour, moisture, storm] of [
    [0, 150, 8.5, .4, 0], [0, 274, 17, .8, .45], [0, 300, 17, .96, 1],
    [73, 1, 6, .9, 0], [73, 510, 12, .55, 0], [2447, 21600, 18, .82, 0],
  ]) {
    const field = cloudField(seed)
    field.update(t, { x: .21 * t, y: -.075 * t }, moisture, storm, { x: -14, z: 9 }, hour)
    if (storm === .45) field.stormCell.set(-230, 108, 345, .9)
    const state = [field.body, field.edge, field.lift, field.deck, field.stormCell].flatMap(v => v.toArray())
    // Sweep from low angles to overhead without entering the horizon fade.
    for (let i = 0; i < 128; i++) {
      const y = .15 + .85 * i / 127, r = Math.sqrt(1 - y * y)
      const x = r * Math.cos(i * 2.39996), z = r * Math.sin(i * 2.39996)
      input.push(...state, x, y, z, t)
      reference.push(cloudTransmission(field, { x, y, z }))
    }
  }
  const source = glslang().compileGLSL(`#version 450
    #define CELESTIAL_DOME 1
    layout(local_size_x=64) in;
    struct Sample { vec4 body,edge,lift,deck,cell,ray; };
    layout(std430,set=0,binding=0) buffer Batch { Sample probes[]; };
    layout(set=0,binding=1) uniform texture3D volume;
    layout(set=0,binding=2) uniform sampler linearWrap;
    #define skyMap sampler3D(volume,linearWrap)
    vec3 sun,solar;
    float t;
    const vec3 ambient=vec3(.4),horizon=vec3(.8);
    const float air=1.,warm=0.,darkness=0.;
    float sat(float x){return clamp(x,0.,1.);}
    float square(float x){return x*x;}
    ${cloudsGLSL.replace(/\buniform\s+vec4\b/g, 'vec4')}
    void main(){
      uint i=gl_GlobalInvocationID.x;
      Sample s=probes[i];
      stormCell=s.cell; cloudBody=s.body; cloudEdge=s.edge; cloudLift=s.lift; cloudDeck=s.deck;
      sun=normalize(vec3(.4,.8,-.3)); solar=sun; t=s.ray.w;
      probes[i].ray=cloudRay(s.ray.xyz);
    }`, 'compute', true)
  const code = translate({ from: 'spirv', to: 'wgsl', source })
  const { data, width } = cloudNoise().image
  const result = await page.evaluate(async ({ code, input, width, bytes }) => {
    const device = await (await navigator.gpu.requestAdapter()).requestDevice()
    try {
      const { queue } = device, B = GPUBufferUsage, U = GPUTextureUsage
      const pipeline = await device.createComputePipelineAsync({
        layout: 'auto', compute: { module: device.createShaderModule({ code }) },
      })
      const size = input.length * 4
      const buffer = device.createBuffer({ size, usage: B.STORAGE | B.COPY_SRC | B.COPY_DST })
      const read = device.createBuffer({ size, usage: B.MAP_READ | B.COPY_DST })
      queue.writeBuffer(buffer, 0, new Float32Array(input))
      const extent = [width, width, width]
      const texture = device.createTexture({
        dimension: '3d', size: extent, format: 'rgba8unorm', usage: U.TEXTURE_BINDING | U.COPY_DST,
      })
      queue.writeTexture({ texture }, Uint8Array.from(atob(bytes), c => c.charCodeAt(0)),
        { bytesPerRow: 4 * width, rowsPerImage: width }, extent)
      const sampler = device.createSampler({
        addressModeU: 'repeat', addressModeV: 'repeat', addressModeW: 'repeat',
        minFilter: 'linear', magFilter: 'linear',
      })
      const group = device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: [{ buffer }, texture.createView(), sampler].map((resource, binding) => ({ binding, resource })),
      })
      const encoder = device.createCommandEncoder()
      const pass = encoder.beginComputePass()
      pass.setPipeline(pipeline)
      pass.setBindGroup(0, group)
      pass.dispatchWorkgroups(input.length / (24 * 64))
      pass.end()
      encoder.copyBufferToBuffer(buffer, 0, read, 0, size)
      queue.submit([encoder.finish()])
      await read.mapAsync(GPUMapMode.READ)
      const values = new Float32Array(read.getMappedRange())
      return Array.from({ length: input.length / 24 }, (_, i) =>
        Array.from(values.subarray(24 * i + 20, 24 * i + 24)))
    } finally {
      device.destroy()
    }
  }, { code, input, width, bytes: Buffer.from(data).toString('base64') })

  // Match the CPU's near-black cutoff. Allow for hardware interpolation of
  // RGBA8 at cloud edges, but bound both outliers and systematic error.
  assert(reference.some(x => x === 0) && reference.some(x => x > .95) && reference.some(x => x > .1 && x < .9))
  let worst = 0, sum = 0
  assert.equal(result.length, reference.length)
  for (const [i, [r, g, b, beam]] of result.entries()) {
    assert([r, g, b].every(value => Number.isFinite(value) && value >= 0))
    if (beam === 1) assert(r + g + b < .0001)
    if (beam < .5) assert(g > 0)
    assert(beam >= 0 && beam <= 1)
    const delta = beam * smooth(.002, .025, beam) - reference[i]
    sum += delta * delta
    worst = Math.max(worst, Math.abs(delta))
  }
  const rmse = Math.sqrt(sum / result.length)
  console.log('WebGPU cloud transmission', result.length, 'rays, RMSE', rmse.toFixed(5), 'peak', worst.toFixed(5))
  assert(rmse < .016 && worst < .16)
}
