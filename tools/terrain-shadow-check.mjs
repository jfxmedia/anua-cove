import assert from 'node:assert/strict'

// Measure one real depth texel per site, offline only. No readback or
// extra bindings in the game. The shadow target is snapped to the player.
export async function checkTerrainShadows(page) {
  const distances = await page.evaluate(async () => {
    const { player, renderer, view } = anua
    const { fixedVP, shadowTex, sun } = view.dew.points.material.uniforms
    view.reset()
    player.reset()
    player.third = false
    let device
    const encode = GPUDevice.prototype.createCommandEncoder
    try {
      GPUDevice.prototype.createCommandEncoder = function (...args) {
        device = this
        return encode.apply(this, args)
      }
      anua.frame(416, 172, -1, .12, 2, 8.5)
    } finally {
      GPUDevice.prototype.createCommandEncoder = encode
    }
    const module = device.createShaderModule({ code: `
      @group(0) @binding(0) var terrain: texture_depth_2d;
      @group(0) @binding(1) var<storage, read_write> depth: f32;
      @compute @workgroup_size(1) fn main(){
        depth = textureLoad(terrain, vec2i(textureDimensions(terrain) / 2u), 0);
      }` })
    const program = await device.createComputePipelineAsync({ layout: 'auto', compute: { module, entryPoint: 'main' } })
    const value = device.createBuffer({ size: 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC })
    const staging = device.createBuffer({ size: 4, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST })
    async function distance() {
      const commands = device.createCommandEncoder()
      const pass = commands.beginComputePass()
      pass.setPipeline(program)
      pass.setBindGroup(0, device.createBindGroup({
        layout: program.getBindGroupLayout(0), entries: [
          { binding: 0, resource: renderer.initTexture(shadowTex.value).view },
          { binding: 1, resource: { buffer: value } },
        ],
      }))
      pass.dispatchWorkgroups(1)
      pass.end()
      commands.copyBufferToBuffer(value, 0, staging, 0, 4)
      device.queue.submit([commands.finish()])
      await staging.mapAsync(GPUMapMode.READ)
      const hit = 2 * new Float32Array(staging.getMappedRange())[0] - 1
      staging.unmap()
      const eye = sun.value.clone().set(player.x, player.y, player.z)
      const z = eye.clone().applyMatrix4(fixedVP.value).z
      const next = eye.add(sun.value).applyMatrix4(fixedVP.value).z
      return (hit - z) / (next - z)
    }
    try {
      const results = [await distance()]
      // An upstream ridge beyond the moving shadow range, a distant
      // sunrise blocker across the island and a clear summit at noon.
      for (const [x, z, hour] of [[362, 214, 8.5], [2, 40, 6.5], [458, 160, 12]]) {
        anua.frame(x, z, -1, .12, 2, hour)
        results.push(await distance())
      }
      await renderer.settle()
      return results
    } finally {
      staging.destroy()
      value.destroy()
    }
  })
  const [near, far, sunrise, summit] = distances
  assert(near > 9 && far > 70 && sunrise > 490 && summit < 0, JSON.stringify(distances))
  console.log('Terrain intercepted sunlight at three sheltered viewpoints and cleared the summit', distances)
}
