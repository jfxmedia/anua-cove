// Predict the undisturbed pool on the same command stream as the jets.
// Each invocation reads the last complete tick. Strike corrections and
// the mean-velocity constraint remain ordered with contact on the CPU.
export function createSpringPool(device, poolData) {
  const { count, input, stencil, travel, survival, vent } = poolData
  const code = `
struct Cell {
  height: f32, speed: f32,
  bubbles: vec2f, flow: vec2f,
}
struct Links {
  l: u32, r: u32, b: u32, t: u32,
  bl: u32, br: u32, tl: u32, tr: u32,
  gain: f32, drag: f32,
}
struct Prediction { speed: f32, film: f32, air: f32 }
@group(0) @binding(0) var<storage, read> water: array<Cell>;
@group(0) @binding(1) var<storage, read> links: array<Links>;
@group(0) @binding(2) var<storage, read_write> result: array<Prediction>;

@compute @workgroup_size(64)
fn transport(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= arrayLength(&water)) { return; }
  let c = water[i];
  let s = links[i];
  let l = water[s.l];
  let r = water[s.r];
  let b = water[s.b];
  let t = water[s.t];
  let sides = l.height + r.height + b.height + t.height - 4.0 * c.height;
  let corners = water[s.bl].height + water[s.br].height
              + water[s.tl].height + water[s.tr].height - 4.0 * c.height;
  let viscous = l.speed + r.speed + b.speed + t.speed - 4.0 * c.speed;
  let speed = c.speed * s.drag + (4.0 * sides + corners) * s.gain + 0.016 * viscous;

  // Transport surface film and rapidly vented air with the same bounded
  // upwind step. Only the diffusion and survival rates differ.
  let v = abs(c.flow);
  let shift = v * min(${travel}, 0.68 / max(1e-8, v.x + v.y));
  let x = select(l.bubbles, r.bubbles, c.flow.x < 0.0);
  let z = select(b.bubbles, t.bubbles, c.flow.y < 0.0);
  let spread = l.bubbles + r.bubbles + b.bubbles + t.bubbles - 4.0 * c.bubbles;
  let advected = c.bubbles + shift.x * (x - c.bubbles) + shift.y * (z - c.bubbles);
  let bubbles = vec2f(${survival}, ${vent}) * (advected + vec2f(0.024, 0.054) * spread);
  result[i] = Prediction(speed, bubbles.x, bubbles.y);
}
`
  const module = device.createShaderModule({ label: 'Spring pool', code })
  const pipeline = device.createComputePipeline({ layout: 'auto', compute: { module, entryPoint: 'transport' } })
  const U = GPUBufferUsage
  const bytes = count * 12
  const state = device.createBuffer({ size: input.byteLength, usage: U.STORAGE | U.COPY_DST })
  const topology = device.createBuffer({ size: stencil.byteLength, usage: U.STORAGE | U.COPY_DST })
  const buffer = device.createBuffer({ size: bytes, usage: U.STORAGE | U.COPY_SRC })
  device.queue.writeBuffer(topology, 0, stencil)
  const group = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [state, topology, buffer].map((buffer, binding) => ({ binding, resource: { buffer } })),
  })
  return {
    bytes, buffer,
    encode(pass, data) {
      device.queue.writeBuffer(state, 0, data.input)
      pass.setPipeline(pipeline)
      pass.setBindGroup(0, group)
      pass.dispatchWorkgroups(Math.ceil(count / 64))
    },
    dispose() {
      state.destroy()
      topology.destroy()
      buffer.destroy()
    },
  }
}
