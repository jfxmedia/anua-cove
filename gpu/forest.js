// One workgroup per large leaf batch in the eye pass. Each lane owns a
// contiguous slice of the original IDs. Prefixing lane counts in blocks
// of 16 keeps draw order stable without subgroup or atomic dependencies.
export const forestShader = `
struct View {
  planes:array<vec4f,6>,
  sphere:vec4f,
  boundsStart:u32,
  instanceStart:u32,
  size:u32,
  indices:u32,
}
struct Bounds { low:vec4f, high:vec4f }
struct Instance { transform:mat4x4f, tintBlade:vec4f }
struct Draw { indices:u32, instances:u32, first:u32, vertex:i32, base:u32 }
@group(0) @binding(0) var<storage,read> views:array<View>;
@group(0) @binding(1) var<storage,read> bounds:array<Bounds>;
@group(0) @binding(2) var<storage,read> source:array<Instance>;
@group(0) @binding(3) var<storage,read_write> visible:array<Instance>;
@group(0) @binding(4) var<storage,read_write> draws:array<Draw>;
var<workgroup> counts:array<u32,256>;
var<workgroup> sums:array<u32,16>;

fn keep(group:u32, box:Bounds) -> bool {
  let sphere=views[group].sphere;
  let d=sphere.xyz-clamp(sphere.xyz,box.low.xyz,box.high.xyz);
  if(dot(d,d)>sphere.w){return false;}
  for(var i=0u;i<6u;i++){
    let p=views[group].planes[i];
    let corner=select(box.low.xyz,box.high.xyz,p.xyz>vec3f(0.));
    if(dot(p.xyz,corner)+p.w<0.){return false;}
  }
  return true;
}

@compute @workgroup_size(256)
fn main(@builtin(workgroup_id) id:vec3u, @builtin(local_invocation_index) lane:u32){
  let group=id.x;
  let size=views[group].size;
  let width=(size+255u)/256u;
  let start=lane*width;
  var mask=0u;
  for(var i=start;i<min(start+width,size);i++){
    if(keep(group,bounds[views[group].boundsStart+i])){mask|=1u<<(i-start);}
  }
  counts[lane]=countOneBits(mask);
  workgroupBarrier();
  if(lane<16u){
    var sum=0u;
    for(var i=0u;i<16u;i++){sum+=counts[lane*16u+i];}
    sums[lane]=sum;
  }
  workgroupBarrier();
  if(lane==0u){
    var total=0u;
    for(var i=0u;i<16u;i++){total+=sums[i];}
    draws[group]=Draw(views[group].indices,total,0u,0,0u);
  }
  if(mask==0u){return;}
  let base=views[group].instanceStart;
  var dst=base;
  for(var i=0u;i<lane/16u;i++){dst+=sums[i];}
  for(var i=lane/16u*16u;i<lane;i++){dst+=counts[i];}
  while(mask!=0u){
    visible[dst]=source[base+start+countTrailingZeros(mask)];
    mask&=mask-1u;
    dst++;
  }
}`

// 32 IDs per private mask. Oversized or unsupported batches stay on the
// existing CPU selector, including the entire shadow and mirror paths.
export function forestCulling(device) {
  const limits = device.limits
  if (!(limits.maxComputeInvocationsPerWorkgroup >= 256 && limits.maxComputeWorkgroupSizeX >= 256 &&
        limits.maxStorageBuffersPerShaderStage >= 5 && limits.maxComputeWorkgroupStorageSize >= 1088)) return
  const batches = []
  let count = 0, queued = 0, gpu
  function register(batch, boxes) {
    if (boxes.length < 256 || boxes.length > 8192 ||
        batches.length >= limits.maxComputeWorkgroupsPerDimension) return
    const forest = { boxes, start: count, planes: null }
    batch.forest = forest
    batches.push(forest)
    count += boxes.length
    return forest
  }
  function allocate({ source, visible }) {
    // The instance buffer limit already covers the smaller bounds,
    // parameters and commands. Each selected batch has at least 256 IDs.
    const data = new Float32Array(8 * count)
    for (const entry of batches) {
      let k = entry.start * 8
      for (const box of entry.boxes) {
        box.min.toArray(data, k)
        box.max.toArray(data, k + 4)
        k += 8
      }
    }
    const storage = (label, size, usage = GPUBufferUsage.COPY_DST) =>
      device.createBuffer({ label, size, usage: GPUBufferUsage.STORAGE | usage })
    const bounds = storage('Forest wind bounds', data.byteLength)
    device.queue.writeBuffer(bounds, 0, data)
    const table = new Float32Array(32 * batches.length)
    const views = storage('Forest views', table.byteLength)
    const draws = storage('Forest draws', batches.length * 20, GPUBufferUsage.INDIRECT)
    const pipeline = device.createComputePipeline({
      layout: 'auto', compute: { module: device.createShaderModule({ code: forestShader }) },
    })
    const group = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [views, bounds, source, visible, draws].map((buffer, binding) => ({ binding, resource: { buffer } })),
    })
    return { pipeline, group, bounds, views, draws, table, words: new Uint32Array(table.buffer) }
  }
  function enqueue(batch, mesh, instances) {
    const { forest } = batch
    gpu ??= allocate(instances)
    const { table, words, draws } = gpu
    const k = 32 * queued
    // A 5 mm guard covers float32 rounding of survey coordinates, planes
    // and sphere tests across the island. Keep extra boundary instances.
    for (let i = 0; i < 6; i++) {
      const plane = forest.planes[i]
      plane.normal.toArray(table, k + i * 4)
      table[k + i * 4 + 3] = plane.constant + 0.005
    }
    const origin = mesh.userData.fadeSphere
    origin.toArray(table, k + 24)
    table[k + 27] = (origin.w + 0.005) ** 2
    words[k + 28] = forest.start
    words[k + 29] = batch.base
    words[k + 30] = batch.size
    words[k + 31] = mesh.geometry.index.count
    forest.draws = draws
    forest.offset = 20 * queued++
  }
  function dispatch(begin) {
    if (!queued) return
    device.queue.writeBuffer(gpu.views, 0, gpu.table, 0, 32 * queued)
    const pass = begin()
    pass.setPipeline(gpu.pipeline)
    pass.setBindGroup(0, gpu.group)
    pass.dispatchWorkgroups(queued)
    queued = 0
  }
  function dispose() {
    if (gpu) for (const buffer of [gpu.bounds, gpu.views, gpu.draws]) buffer.destroy()
    batches.length = count = queued = 0
    gpu = null
  }
  return { register, enqueue, dispatch, dispose, get enabled() { return count > 0 } }
}
