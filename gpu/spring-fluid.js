import { poly6, supportRadius } from '../src/particle-pressure.js'
import { createSpringPool } from './spring-pool.js'
import { rockProjection, springSections } from './spring-rock.js'

// Same two Jacobi projections as createPressure.solve(). Each dispatch
// consumes the previous dispatch's completed array. Only four storage
// bindings, no floating-point atomics or per-neighbour readback.
const code = `
struct Parcel { posVolume: vec4f, velocity: vec4f }
@group(0) @binding(0) var<storage, read> parcels: array<Parcel>;
@group(0) @binding(1) var<storage, read> graph: array<u32>;
@group(0) @binding(2) var<storage, read_write> scratch: array<vec4f>;
@group(0) @binding(3) var<storage, read_write> result: array<vec4f>;
override stepIndex: u32;

const h: f32 = ${supportRadius};
const kernel: f32 = ${poly6};

${rockProjection}

fn offset(i: u32) -> vec3f {
  if (stepIndex == 0u) { return vec3f(0.0); }
  return scratch[graph[0] + i].xyz;
}

fn direction(delta: vec3f, d: f32, i: u32, j: u32) -> vec3f {
  if (d > 1e-5) { return delta / d; }
  return vec3f(select(-1.0, 1.0, j > i), 0.0, 0.0);
}

@compute @workgroup_size(64)
fn measure(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= graph[0]) { return; }
  let p = parcels[i].posVolume;
  let shift = offset(i);
  let wi = p.w * kernel;
  var rho = wi;
  var grad = vec3f(0.0);
  var norm = 0.0;
  var total = 0.0;
  for (var e = graph[i+1u]; e < graph[i+2u]; e++) {
    let j = graph[e];
    let r = parcels[j].posVolume;
    let delta = (r.xyz - p.xyz) / h + (offset(j) - shift);
    let d2 = dot(delta, delta);
    if (d2 >= 1.0) { continue; }
    let d = sqrt(d2);
    let wj = r.w * kernel;
    let g = (64.0 / 7.0) * (1.0-d) * (1.0-d);
    let w = 1.0 - d2;
    rho += wj * w * w * w;
    grad += g * wj * direction(delta, d, i, j);
    norm += g * wj * g * wi;
    total += g * wj;
  }
  let lambda = -max(0.0, rho - 1.0) / (dot(grad, grad) + norm + 0.01);
  scratch[i] = vec4f(lambda, rho, total, wi);
}

@compute @workgroup_size(64)
fn correct(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= graph[0]) { return; }
  let p = parcels[i];
  let shift = offset(i);
  let a = scratch[i];
  var displacement = vec3f(0.0);
  var dv = vec3f(0.0);
  for (var e = graph[i+1u]; e < graph[i+2u]; e++) {
    let j = graph[e];
    let r = parcels[j];
    let delta = (r.posVolume.xyz - p.posVolume.xyz) / h + (offset(j) - shift);
    let d2 = dot(delta, delta);
    if (d2 >= 1.0) { continue; }
    let d = sqrt(d2);
    let n = direction(delta, d, i, j);
    let b = scratch[j];
    let bound = 0.035 / max(1e-5, max(a.z, b.z));
    let lambda = a.x + b.x - 0.008 * max(0.0, 1.0 - d / 0.32);
    displacement += max(-bound, lambda) * (64.0 / 7.0) * b.w * (1.0-d) * (1.0-d) * n;
    if (stepIndex != 0u) {
      let density = max(a.y, b.y);
      let w = 1.0 - d2;
      let weight = b.w * w * w * w / max(1.0, density);
      let cohesion = 0.15 * max(0.0, d - 0.28) * clamp(10.0 * (1.0 - density), 0.0, 1.0);
      let shear = clamp(r.velocity.xyz - p.velocity.xyz, vec3f(-2.0), vec3f(2.0));
      dv += weight * (0.055 * shear + cohesion * n);
    }
  }
  if (stepIndex == 0u) {
    scratch[graph[0] + i] = vec4f(displacement, 0.0);
  } else {
    var change = (shift + displacement) * h * 60.0 + dv;
    if (p.velocity.w > 0.0) { change = slide(p, change); }
    result[i] = vec4f(change, a.y);
  }
}
`

export function createSpringFluid(device) {
  const U = GPUBufferUsage
  const types = ['read-only-storage', 'read-only-storage', 'storage', 'storage']
  const bindings = device.createBindGroupLayout({
    entries: types.map((type, binding) => ({ binding, visibility: GPUShaderStage.COMPUTE, buffer: { type } })),
  })
  const layout = device.createPipelineLayout({ bindGroupLayouts: [bindings] })
  const module = device.createShaderModule({ label: 'Spring fluid', code })
  // Specialize before dispatch. The first projection never needs to
  // fetch a neighbour's offset or evaluate shear and rock gradients.
  const steps = [0, 1].map(stepIndex => {
    const pipeline = entryPoint => device.createComputePipeline({
      layout, compute: { module, entryPoint, constants: { stepIndex } },
    })
    return [pipeline('measure'), pipeline('correct')]
  })
  const buffers = []
  // A late intermediate step must not occupy the next frame's readback.
  // All other buffers are shared in queue order, with copies before reuse.
  const slots = [{}, {}]
  let capacity = 0, disposed = false
  let parcels, graph, result, group, pool

  function allocate(size, usage) {
    const buffer = device.createBuffer({ size, usage })
    buffers.push(buffer)
    return buffer
  }

  function release() {
    for (const buffer of buffers) buffer.destroy()
    for (const slot of slots) {
      slot.buffer?.destroy()
      slot.buffer = null
    }
    pool?.dispose()
    pool = null
    buffers.length = 0
    capacity = 0
  }

  function reserve(pressure) {
    if (capacity >= pressure.capacity) return
    release()
    const n = pressure.capacity
    parcels = allocate(pressure.input.byteLength, U.STORAGE | U.COPY_DST)
    graph = allocate(pressure.neighbors.byteLength, U.STORAGE | U.COPY_DST)
    const sections = springSections()
    const scratch = allocate(32 * n + sections.byteLength, U.STORAGE | U.COPY_DST)
    device.queue.writeBuffer(scratch, 32 * n, sections)
    result = allocate(16 * n, U.STORAGE | U.COPY_SRC)
    group = device.createBindGroup({
      layout: bindings,
      entries: [parcels, graph, scratch, result].map((buffer, binding) => ({ binding, resource: { buffer } })),
    })
    capacity = n
  }

  function available(intermediate) {
    return !disposed && !slots[intermediate ? 1 : 0].busy
  }

  async function dispatch(pressure, water, slot, current) {
    try {
      reserve(pressure)
      const { count, input, neighbors } = pressure
      const bytes = 16 * count
      if (water) pool ??= createSpringPool(device, water)
      const extra = water ? pool.bytes : 0
      const size = 16 * capacity + extra
      if (!slot.buffer || slot.buffer.size < size) {
        slot.buffer?.destroy()
        slot.buffer = device.createBuffer({ size, usage: U.MAP_READ | U.COPY_DST })
      }
      const readback = slot.buffer
      device.queue.writeBuffer(parcels, 0, input, 0, 8 * count)
      device.queue.writeBuffer(graph, 0, neighbors, 0, neighbors[count + 1])
      const encoder = device.createCommandEncoder()
      const pass = encoder.beginComputePass()
      pass.setBindGroup(0, group)
      for (const [measure, correct] of steps) {
        pass.setPipeline(measure)
        pass.dispatchWorkgroups(Math.ceil(count / 64))
        pass.setPipeline(correct)
        pass.dispatchWorkgroups(Math.ceil(count / 64))
      }
      if (water) pool.encode(pass, water)
      pass.end()
      encoder.copyBufferToBuffer(result, 0, readback, 0, bytes)
      if (water) encoder.copyBufferToBuffer(pool.buffer, 0, readback, bytes, extra)
      device.queue.submit([encoder.finish()])
      await readback.mapAsync(GPUMapMode.READ, 0, bytes + extra)
      try {
        // A CPU fallback or reset can retire this prediction while mapping.
        // Still unmap and release its slot, without copying a stale pool.
        if (current && !current()) return
        const data = new Float32Array(readback.getMappedRange(0, bytes + extra)).slice()
        if (!water) return data
        const correction = data.subarray(0, count * 4)
        correction.pool = data.subarray(count * 4)
        return correction
      } finally {
        readback.unmap()
      }
    } finally {
      slot.busy = false
    }
  }

  return {
    projectsRock: true,
    available,
    submit(pressure, water, intermediate = false, current) {
      if (!available(intermediate) || !pressure.count) return null
      const slot = slots[intermediate ? 1 : 0]
      slot.busy = true
      return dispatch(pressure, water, slot, current)
    },
    dispose() {
      disposed = true
      release()
    },
  }
}
