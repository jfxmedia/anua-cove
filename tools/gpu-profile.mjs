// Run the material's profile through the same GLSL -> SPIR-V -> WGSL
// translation used by the island. Only this offline probe reads back results.
import glslang from '@webgpu/glslang'
import { translate } from 'naga-wasm'

// Each row has two workgroups of 64 vec4 samples.
export async function readProfiles(page, shader, count, initial) {
  const source = glslang().compileGLSL(shader, 'compute', true)
  const code = translate({ from: 'spirv', to: 'wgsl', source })
  return readComputeRows(page, code, count, { initial })
}

export function readComputeRows(page, code, count, { entryPoint, binding = 0, groups = 2, initial } = {}) {
  return page.evaluate(async ({ code, count, entryPoint, binding, groups, initial }) => {
    const device = await (await navigator.gpu.requestAdapter()).requestDevice()
    try {
      const pipeline = await device.createComputePipelineAsync({
        layout: 'auto',
        compute: { module: device.createShaderModule({ code }), entryPoint },
      })
      const size = 128 * count * 16
      const usage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC
      const buffer = device.createBuffer({ size, usage: initial ? usage | GPUBufferUsage.COPY_DST : usage })
      if (initial) device.queue.writeBuffer(buffer, 0, new Float32Array(initial))
      const read = device.createBuffer({ size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ })
      const group = device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: [{ binding, resource: { buffer } }],
      })
      const encoder = device.createCommandEncoder()
      const pass = encoder.beginComputePass()
      pass.setPipeline(pipeline)
      pass.setBindGroup(0, group)
      pass.dispatchWorkgroups(groups, count)
      pass.end()
      encoder.copyBufferToBuffer(buffer, 0, read, 0, size)
      device.queue.submit([encoder.finish()])
      await read.mapAsync(GPUMapMode.READ)
      const data = new Float32Array(read.getMappedRange())
      return Array.from({ length: count }, (_, i) => [...data.slice(512 * i, 512 * (i + 1))])
    } finally {
      device.destroy()
    }
  }, { code, count, entryPoint, binding, groups, initial })
}
