// Run the material's profile through the same GLSL -> SPIR-V -> WGSL
// translation used by the island. Only this offline probe reads back results.
import assert from 'node:assert/strict'
import glslang from '@webgpu/glslang'
import { translate } from 'naga-wasm'
import { swashFrontGLSL } from '../src/swash-front.js'

export async function checkSwashFront(page) {
  // One sample per millimetre along a 15% gradient. Rotate the beach
  // and flip screen Y independently to test the derivative convention.
  const shader = `#version 450
    layout(local_size_x=64) in;
    layout(set=0,binding=0,std430) buffer Profile { vec4 samples[]; };
    ${swashFrontGLSL}
    void main(){
      uint i=gl_GlobalInvocationID.x;
      uint k=gl_GlobalInvocationID.y;
      float h=(float(i)+.5)*.00015;
      vec3 dx=vec3(.001,0.,.00015),dy=vec3(0.,.001,0.);
      vec2 v=vec2(-.6,0.);
      if(k==1)dy=-dy;
      if(k==2){dx=dx.yxz;dy=dy.yxz;v=v.yx;}
      if(k==3)v=-v;
      if(k==4)v=v.yx;
      if(k==5)v=vec2(.0);
      if(k==6)dx.z=0.;
      if(k==7)dx*=100.;
      vec4 toe=swashFront(dx,dy,h,k==8?0.:h,v,k==9?0.:1.,.5);
      samples[128*k+i]=k==2?toe.yxzw:toe;
    }`
  const source = glslang().compileGLSL(shader, 'compute', true)
  const code = translate({ from: 'spirv', to: 'wgsl', source })
  const rows = await page.evaluate(async (code) => {
    const device = await (await navigator.gpu.requestAdapter()).requestDevice()
    try {
      const pipeline = await device.createComputePipelineAsync({
        layout: 'auto',
        compute: { module: device.createShaderModule({ code }) },
      })
      const size = 128 * 10 * 16
      const buffer = device.createBuffer({ size, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC })
      const read = device.createBuffer({ size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ })
      const group = device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: [{ binding: 0, resource: { buffer } }],
      })
      const encoder = device.createCommandEncoder()
      const pass = encoder.beginComputePass()
      pass.setPipeline(pipeline)
      pass.setBindGroup(0, group)
      pass.dispatchWorkgroups(2, 10)
      pass.end()
      encoder.copyBufferToBuffer(buffer, 0, read, 0, size)
      device.queue.submit([encoder.finish()])
      await read.mapAsync(GPUMapMode.READ)
      const data = new Float32Array(read.getMappedRange())
      return Array.from({ length: 10 }, (_, i) => [...data.slice(512 * i, 512 * (i + 1))])
    } finally {
      device.destroy()
    }
  }, code)
  const [advance, flipped, rotated, ...quiet] = rows
  for (const row of [flipped, rotated])
    assert(row.every((value, i) => Math.abs(value - advance[i]) < 1e-5))
  const roll = advance.filter((_, i) => i % 4 === 2)
  const peak = roll.indexOf(Math.max(...roll))
  assert(roll[peak] > 0.99 && peak >= 24 && peak <= 29)
  assert(advance[16 * 4] > 0.09 && advance[52 * 4] < -0.07)
  assert(advance[16 * 4 + 3] > 0.35)
  for (const row of [...quiet, advance.slice(0, 4), advance.slice(80 * 4)])
    assert(row.every((value) => value === 0))
  console.log('WebGPU swash profile and orientation verified, peak at', peak + 0.5, 'mm')
}
