// The resolved depth feeds contact, atmospheric scattering and refraction.
// Keep the depth and wind fields resident on the same device as the island.
import * as T from 'three'

export function depthResolver(device, timer) {
  const pipeline = device.createComputePipeline({
    layout: 'auto',
    compute: {
      module: device.createShaderModule({
        code: `
    @group(0) @binding(0) var terrain: texture_depth_multisampled_2d;
    @group(0) @binding(1) var coast: texture_storage_2d<r32float,write>;
    @compute @workgroup_size(8,8)
    fn main(@builtin(global_invocation_id) id: vec3u) {
      if(any(id.xy>=textureDimensions(coast))){return;}
      let p=vec2i(id.xy);
      // Match the single-sample depth used by the reference water pass.
      textureStore(coast,p,vec4f(textureLoad(terrain,p,0)));
    }`,
      }),
    },
  })
  return (depth, output) => {
    const group = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: depth },
        { binding: 1, resource: output.createView() },
      ],
    })
    return (encoder) => {
      const pass = encoder.beginComputePass({ timestampWrites: timer() })
      pass.setPipeline(pipeline)
      pass.setBindGroup(0, group)
      pass.dispatchWorkgroups(Math.ceil(output.width / 8), Math.ceil(output.height / 8))
      pass.end()
    }
  }
}

export function windField(device, register, size, spectrum, timer, currentBatch) {
  const texture = new T.Texture()
  texture.wrapS = texture.wrapT = T.RepeatWrapping
  texture.generateMipmaps = false
  texture.minFilter = T.LinearFilter
  const field = device.createTexture({
    size: [size, size],
    format: 'rgba8unorm',
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING,
  })
  register(texture, field)
  const clock = device.createBuffer({
    size: 16,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  })
  const seconds = new Float32Array(1)
  const pipeline = device.createComputePipeline({
    layout: 'auto',
    compute: {
      module: device.createShaderModule({
        code: `
      @group(0) @binding(0) var outMap: texture_storage_2d<rgba8unorm,write>;
      @group(0) @binding(1) var<uniform> t: f32;
      @compute @workgroup_size(8,8)
      fn main(@builtin(global_invocation_id) xy:vec3u) {
        let p=(vec2f(xy.xy)+0.5)/vec2f(textureDimensions(outMap));
        var slope=vec2f(0.0);
        ${spectrum}
        textureStore(outMap,xy.xy,vec4f(slope*6.0+0.5,0.0,1.0));
      }`,
      }),
    },
  })
  const group = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: field.createView() },
      { binding: 1, resource: { buffer: clock } },
    ],
  })
  return {
    texture,
    update(time) {
      seconds[0] = time
      device.queue.writeBuffer(clock, 0, seconds)
      const batch = currentBatch?.()
      const commands = batch ?? device.createCommandEncoder()
      const pass = commands.beginComputePass({ timestampWrites: timer() })
      pass.setPipeline(pipeline)
      pass.setBindGroup(0, group)
      pass.dispatchWorkgroups(size / 8, size / 8)
      pass.end()
      if (!batch) device.queue.submit([commands.finish()])
    },
    dispose() {
      field.destroy()
      clock.destroy()
    },
  }
}
