import { rainBeam } from '../src/shower-field.js'
import { showerAt } from '../src/rain-cycle.js'
import assert from 'node:assert/strict'
import { Vector3, Vector4 } from 'three'
import { cloudTransmission } from '../src/clouds.js'
import { covePose } from './cove-start.mjs'

// Hold the real island at noon and look up through a changing bank.
export async function checkClouds(page) {
  const samples = await page.evaluate(async ([x, z]) => {
    const { view, player, renderer } = anua
    view.reset()
    player.reset()
    player.third = false
    const u = view.water.surfaceMaterial.uniforms
    // Probe 64 texel centres in the actual offscreen pass. This catches
    // inverted Z, stale bindings and offsets applied twice. Test only.
    const device = islandContext.getConfiguration().device
    const B = GPUBufferUsage
    const samples = device.createBuffer({ size: 256, usage: B.STORAGE | B.COPY_SRC })
    const read = device.createBuffer({ size: 256, usage: B.MAP_READ | B.COPY_DST })
    const pipeline = await device.createComputePipelineAsync({
      layout: 'auto', compute: { module: device.createShaderModule({ code: `
        @group(0) @binding(0) var shade: texture_2d<f32>;
        @group(0) @binding(1) var<storage,read_write> beam: array<f32>;
        @compute @workgroup_size(64) fn main(@builtin(local_invocation_index) i: u32) {
          let cell = vec2u(14+28*(i%8),12+24*(i/8));
          beam[i] = textureLoad(shade,cell,0).r;
        }` }) },
    })
    async function survey() {
      const { view } = renderer.initTexture(u.cloudShade.value)
      const group = device.createBindGroup({ layout: pipeline.getBindGroupLayout(0),
        entries: [{ binding: 0, resource: view }, { binding: 1, resource: { buffer: samples } }] })
      const encoder = device.createCommandEncoder()
      const pass = encoder.beginComputePass()
      pass.setPipeline(pipeline)
      pass.setBindGroup(0, group)
      pass.dispatchWorkgroups(1)
      pass.end()
      encoder.copyBufferToBuffer(samples, 0, read, 0, 256)
      device.queue.submit([encoder.finish()])
      await read.mapAsync(GPUMapMode.READ)
      const values = Array.from(new Float32Array(read.getMappedRange()))
      read.unmap()
      return values
    }
    async function draw(t, yaw = 0, hour = 12) {
      anua.frame(x, z, yaw, 1.098, t, hour)
      await renderer.settle()
      if (!u.skyMap.value.isData3DTexture || renderer.info.render.calls < 10)
        throw Error('Missing cloud volume or island draw')
      return {
        t, stormCell: u.stormCell.value.toArray(), body: u.cloudBody.value.toArray(), edge: u.cloudEdge.value.toArray(),
        lift: u.cloudLift.value.toArray(), deck: u.cloudDeck.value.toArray(),
        direct: u.direct.value.r, diffuse: u.ambient.value.g,
        sun: u.sun.value.toArray(), origin: u.cloudOrigin.value.toArray(), beam: await survey(),
      }
    }
    const frames = [await draw(150), await draw(150 + 1 / 30), await draw(300),
      await draw(300, 1.6), await draw(340), await draw(150), await draw(314, 0, 8.5), await draw(314, 0, 17)]
    samples.destroy()
    read.destroy()
    return frames
  }, covePose)
  const [clear, moving, storm, turned, recovered, replay] = samples
  assert.notDeepEqual(clear.body, moving.body)
  assert.notDeepEqual(clear.edge, moving.edge)
  assert.notDeepEqual(clear.deck, moving.deck)
  assert(storm.stormCell[3] > .9 && clear.stormCell[3] === 0)
  assert(clear.direct > 2 && storm.direct === 0 && storm.diffuse > 0 && recovered.direct > 2)
  assert.deepEqual(turned, storm)
  assert.deepEqual(replay, clear)
  const [morning, evening] = samples.slice(-2)
  for (const { beam } of [morning, evening])
    assert(Math.min(...beam) < .05 && Math.max(...beam) > .95)
  assert(morning.beam.some((b, i) => Math.abs(b - evening.beam[i]) > .8))
  let worst = 0
  for (const frame of samples) {
    const field = Object.fromEntries(['body', 'edge', 'lift', 'deck', 'stormCell'].map(k =>
      [k, new Vector4(...frame[k])]))
    const sun = new Vector3(...frame.sun)
    for (const [i, value] of frame.beam.entries()) {
      const x = 256 + 8 * (14 + 28 * (i % 8) - 111.5)
      const z = 64 + 8 * (12 + 24 * Math.floor(i / 8) - 95.5)
      const expected = cloudTransmission(field, sun, null, x - frame.origin[0], z - frame.origin[2]) *
        rainBeam(showerAt(frame.t, x, z))
      worst = Math.max(worst, Math.abs(value - expected))
    }
  }
  console.log('Cloud drift, solar occlusion, turn, clearing, replay and shadow probes, peak error', worst)
  assert(worst < .16)
}
