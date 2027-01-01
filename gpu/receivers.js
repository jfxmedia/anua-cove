// Every invocation proves the same boolean over its 2x2 tile of depth
// pixels. Stop at the first possible receiver rather than contending on
// the global result for four neighbouring pixels. Check odd image edges
// explicitly: no subsampling, no missed thin receivers.
export const receiverWGSL = `
@group(0) @binding(0) var terrain: texture_2d<f32>;
@group(0) @binding(1) var<uniform> limit: vec4f;
@group(0) @binding(2) var<storage,read_write> possible: atomic<u32>;
@compute @workgroup_size(8,8)
fn main(@builtin(global_invocation_id) id:vec3u) {
  let size = textureDimensions(terrain);
  let first = id.xy*2u;
  if (any(first >= size)) { return; }
  for (var dy=0u; dy<2u; dy++) {
    for (var dx=0u; dx<2u; dx++) {
      let pixel = first+vec2u(dx,dy);
      if (all(pixel < size)) {
        let xy = (vec2f(pixel)+0.5)*2.0/vec2f(size)-1.0;
        let z = textureLoad(terrain, vec2i(pixel), 0).r*2.0-1.0;
        if (dot(limit,vec4f(xy,z,1.0)) <= 0.0) {
          atomicStore(&possible,1u);
          return;
        }
      }
    }
  }
}`

// Query the resolved depth only on elevated views. With the eye above
// the highest receiver, every visible ray must end above it to skip work.
// The four-byte result is asynchronous. Never stall a frame for this hint.
export function receiverProbe(device, images) {
  const U = GPUBufferUsage
  const plane = device.createBuffer({ size: 16, usage: U.UNIFORM | U.COPY_DST })
  const flag = device.createBuffer({ size: 4, usage: U.STORAGE | U.COPY_SRC | U.COPY_DST })
  const result = device.createBuffer({ size: 4, usage: U.COPY_DST | U.MAP_READ })
  const layout = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: GPUShaderStage.COMPUTE, texture: { sampleType: 'unfilterable-float' } },
      { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: {} },
      { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
    ],
  })
  const pipeline = device.createComputePipeline({
    layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }),
    compute: {
      module: device.createShaderModule({
        code: receiverWGSL,
      }),
    },
  })
  const data = new Float32Array(4)
  let busy = false,
    failed = false
  return {
    get available() { return !busy && !failed },
    sample(depth, inverse, report) {
      if (busy || failed) return
      busy = true
      // Homogeneous world y - 1.5w. Covers the +/-1.1m water bounds,
      // the spring and the wet sand reflection band up to 48cm.
      const m = inverse.elements
      for (let i = 0; i < 4; i++) data[i] = m[i * 4 + 1] - 1.5 * m[i * 4 + 3]
      device.queue.writeBuffer(plane, 0, data)
      const { view, image } = images.texture(depth)
      const group = device.createBindGroup({
        layout,
        entries: [
          { binding: 0, resource: view },
          { binding: 1, resource: { buffer: plane } },
          { binding: 2, resource: { buffer: flag } },
        ],
      })
      const encoder = device.createCommandEncoder()
      encoder.clearBuffer(flag)
      const pass = encoder.beginComputePass()
      pass.setPipeline(pipeline)
      pass.setBindGroup(0, group)
      pass.dispatchWorkgroups(Math.ceil(image.width / 16), Math.ceil(image.height / 16))
      pass.end()
      encoder.copyBufferToBuffer(flag, 0, result, 0, 4)
      device.queue.submit([encoder.finish()])
      result.mapAsync(GPUMapMode.READ).then(
        () => {
          const empty = new Uint32Array(result.getMappedRange())[0] === 0
          result.unmap()
          busy = false
          report(empty)
        },
        () => {
          failed = true
        },
      )
    },
    dispose() {
      plane.destroy()
      flag.destroy()
      result.destroy()
    },
  }
}
