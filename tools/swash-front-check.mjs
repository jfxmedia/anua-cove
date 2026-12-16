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
      // Weak current at a coarse shoreline, rising or draining.
      if(k==10||k==11)v=vec2(-.04,0.);
      float rise=k==10?.09:(k==11?-.09:0.);
      vec4 toe=swashFront(dx,dy,h,k==8?0.:h,v,rise,k==9?0.:1.,.5);
      vec4 value=k==2?toe.yxzw:toe;
      if(k==12)value=vec4(swashFoam(toe.zw,.25,.0,.0),
                          swashFoam(toe.zw,.65,1.,.0),
                          swashFoam(toe.zw,.65,1.,1.),
                          swashFoam(vec2(.0),.65,1.,1.));
      if(k==13){
        vec2 p=vec2(.001*float(i),.01);
        value=vec4(swashBead(p,.0,.001),swashBead(p,.18,.001));
      }
      if(k==14){
        // A wave moves 32 mm over water already 16 cm deep.
        float x=float(i)*.001;
        vec2 slope=vec2(-.3,0.);
        value=vec4(breakerFoot(vec2(.3*(.048-x),.3),slope,v,.0,.16),
                   breakerFoot(vec2(.3*(.080-x),.3),slope,v,.0,.16));
      }
      if(k==15){
        vec2 g=vec2(.16,0.);
        value=vec4(breakerFoot(vec2(.01,-.3),g,v,.0,.16).y,
                   breakerFoot(vec2(.01,.3),g,v,.0,1.).y,
                   breakerFoot(vec2(0.),g,v,1.,.024).y,
                   breakerFoot(vec2(0.),g,-v,1.,.024).y);
      }
      samples[128*k+i]=value;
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
      const count = 16
      const size = 128 * count * 16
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
      pass.dispatchWorkgroups(2, count)
      pass.end()
      encoder.copyBufferToBuffer(buffer, 0, read, 0, size)
      device.queue.submit([encoder.finish()])
      await read.mapAsync(GPUMapMode.READ)
      const data = new Float32Array(read.getMappedRange())
      return Array.from({ length: count }, (_, i) => [...data.slice(512 * i, 512 * (i + 1))])
    } finally {
      device.destroy()
    }
  }, code)
  const [advance, flipped, rotated, ...quiet] = rows.slice(0, 10)
  const [rising, draining, foam, beads, roller, limits] = rows.slice(10)
  for (const row of [flipped, rotated, rising])
    assert(row.every((value, i) => Math.abs(value - advance[i]) < 1e-5))
  const roll = advance.filter((_, i) => i % 4 === 2)
  const peak = roll.indexOf(Math.max(...roll))
  assert(roll[peak] > 0.99 && peak >= 24 && peak <= 29)
  assert(advance[16 * 4] > 0.09 && advance[52 * 4] < -0.07)
  assert(advance[16 * 4 + 3] > 0.35)
  for (const row of [...quiet, draining, advance.slice(0, 4), advance.slice(80 * 4), foam.slice(80 * 4)])
    assert(row.every((value) => value === 0))
  const fringe = foam.filter((_, i) => i % 4 === 2)
  const front = fringe.indexOf(Math.max(...fringe))
  assert(front > 0 && front < peak && fringe[front] > 0.95 && fringe[60] < 0.36)
  for (let i = 0; i < foam.length; i += 4) {
    assert(foam[i] <= foam[i + 1] && foam[i + 1] <= foam[i + 2] && foam[i + 3] === 0)
  }
  assert(beads.every((v) => v >= 0 && v <= 1))
  assert(beads.some((v, i) => i % 4 === 0 && v > 0.7 && beads[i + 1] < 0.2))
  assert(beads.some((v, i) => i % 4 === 0 && Math.abs(v - beads[i + 2]) > 0.25))
  const crossing = (offset) => roller.findIndex((v, i) => i % 4 === offset && v < 0) >> 2
  assert.equal(crossing(2) - crossing(0), 32)
  assert(roller.every((v, i) => i % 2 === 0 || v === 1))
  assert.deepEqual(limits.slice(0, 4), [0, 0, 1, 0])
  console.log('WebGPU swash verified, roll and bubble peaks in mm', peak + 0.5, front + 0.5)
}
