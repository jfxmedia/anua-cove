import { rockHierarchy, rockPageWriter, pageVertices, pageIndices } from '../src/rock-pages.js'

// The first five words are a drawIndexedIndirect command. The following
// counters and priorities return asynchronously. The gather offsets never
// leave the GPU. Use separate dispatches for a device-wide storage barrier.
const header = 8
const maxCores = 36
const slots = 48
const perFrame = 4
export const rockShader = `
struct Box { centre:vec4f, extent:vec4f }
struct View {
  planes:array<vec4f,6>,
  eyeScale:vec4f,
  counts:vec4u,
  forward:vec4f,
  cores:array<Box,${maxCores}>,
}
struct Cluster {
  bounds:Box,
  root:vec2u,
  child:vec2u,
}
struct Draw {
  indices:atomic<u32>, instances:u32, first:u32, vertex:i32, base:u32,
  outside:atomic<u32>, hidden:atomic<u32>, refined:atomic<u32>,
  data:array<u32>,
}
@group(0) @binding(0) var<uniform> view:View;
@group(0) @binding(1) var<storage,read> clusters:array<Cluster>;
@group(0) @binding(2) var<storage,read> source:array<u32>;
@group(0) @binding(3) var<storage,read_write> visible:array<u32>;
@group(0) @binding(4) var<storage,read_write> draw:Draw;

// Every ray to the cluster crosses an opaque solid if a single scaled
// copy of its entire box fits strictly inside that solid. No history,
// depth pyramid, or assumption that water or foliage blocks the view.
fn hidden(delta:vec3f, extent:vec3f) -> bool {
  let tiny=vec3f(.000001);
  for(var i=0u; i<view.counts.y; i++){
    let core=view.cores[i];
    let d=core.centre.xyz-view.eyeScale.xyz;
    // Find the first fraction where even the trailing corner has
    // entered each slab, then check the entire footprint at that depth.
    let approach=select(-delta,delta,d>vec3f(0.))-extent;
    let entry=(abs(d)-core.extent.xyz+vec3f(.001))/max(tiny,approach);
    let t=max(max(entry.x,entry.y),entry.z);
    if(t>0. && t<.999 && all(abs(delta*t-d)+extent*t<core.extent.xyz)){return true;}
  }
  return false;
}

@compute @workgroup_size(64)
fn choose(@builtin(global_invocation_id) id:vec3u) {
  let i=id.x;
  let n=view.counts.x;
  if(i>=n){return;}
  let c=clusters[i];
  let p=c.bounds.centre.xyz;
  let radius=c.bounds.extent.xyz;
  draw.data[i]=0u;
  draw.data[n+i]=0u;
  for(var j=0u; j<6u; j++){
    let plane=view.planes[j];
    if(dot(plane.xyz,p)+plane.w+dot(abs(plane.xyz),radius)<0.){
      atomicAdd(&draw.outside,1u);
      return;
    }
  }
  let delta=p-view.eyeScale.xyz;
  if(hidden(delta,radius)){
    atomicAdd(&draw.hidden,1u);
    return;
  }
  var span=c.root;
  let z=dot(delta,view.forward.xyz)-dot(radius,abs(view.forward.xyz));
  let error=c.bounds.extent.w*view.eyeScale.w/max(view.forward.w,z);
  let resident=c.child.y!=0u;
  if(error>select(.42,.32,resident)){
    draw.data[i]=u32(min(1.e6,error*select(1000.,1150.,resident)));
    if(resident){
      span=c.child;
      atomicAdd(&draw.refined,1u);
    }
  }
  draw.data[n+i]=span.y;
  draw.data[2u*n+i]=span.x;
  draw.data[3u*n+i]=atomicAdd(&draw.indices,span.y);
}

@compute @workgroup_size(64)
fn gather(@builtin(workgroup_id) id:vec3u, @builtin(local_invocation_index) lane:u32) {
  let n=view.counts.x;
  let length=draw.data[n+id.x];
  if(length==0u){return;}
  let src=draw.data[2u*n+id.x];
  let dst=draw.data[3u*n+id.x];
  for(var k=lane; k<length; k+=64u){visible[dst+k]=source[src+k];}
}`

// Keep hot pages, including a small priority bias for existing residents.
// A delayed request can only affect quality. Missing pages always use the
// exact original survey. Evict only when replacing a slot in the same batch.
export function pageCache(capacity = slots) {
  const resident = new Map(), free = Array.from({ length: capacity }, (_, i) => i)
  let queued = [], wanted = new Set()
  return {
    resident,
    request(priorities) {
      const ids = []
      for (let i = 0; i < priorities.length; i++) if (priorities[i]) ids.push(i)
      ids.sort((a,b) => priorities[b] - priorities[a] || a-b)
      wanted = new Set(ids.slice(0,capacity))
      queued = [...wanted].filter(i => !resident.has(i))
    },
    stream(write, limit = perFrame) {
      let uploaded = 0
      while (queued.length && uploaded < limit) {
        const id = queued.shift()
        let slot = free.pop(), old
        if (slot == null) {
          for (const [other, value] of resident) {
            if (wanted.has(other)) continue
            old = other
            slot = value
            break
          }
        }
        write(id, slot, old)
        if (old != null) resident.delete(old)
        resident.set(id,slot)
        uploaded++
      }
      return uploaded
    },
  }
}

function putBox(array, offset, { min, max }) {
  array[offset] = (min.x + max.x) / 2
  array[offset+1] = (min.y + max.y) / 2
  array[offset+2] = (min.z + max.z) / 2
  array[offset+4] = (max.x - min.x) / 2
  array[offset+5] = (max.y - min.y) / 2
  array[offset+6] = (max.z - min.z) / 2
}

function pipelines(device) {
  const module = device.createShaderModule({ code: rockShader, label: 'Spring rock selection' })
  const entries = ['uniform','read-only-storage','read-only-storage','storage','storage']
    .map((type,binding) => ({ binding, visibility: GPUShaderStage.COMPUTE, buffer: { type } }))
  const layout = device.createBindGroupLayout({ entries })
  const shared = device.createPipelineLayout({ bindGroupLayouts: [layout] })
  return Promise.all(['choose','gather'].map(entryPoint =>
    device.createComputePipelineAsync({ layout: shared, compute: { module, entryPoint } })))
}

export function springClusters(device, rock, reserve, buffer) {
  const { mesh, attributes } = rock
  for (const attr of Object.values(attributes)) reserve.set(attr, pageVertices * slots)
  // Build the survey once while the world loads, outside the first turn.
  const tree = rockHierarchy(rock)
  let programs, state, disposed = false
  const ready = pipelines(device).then(p => { programs = p }, () => {
    // The ordinary tile path remains valid while compiling or on failure.
    if (!disposed) console.warn('Spring rock detail unavailable')
  })
  return {
    mesh, ready,
    get pending() { return state?.pending },
    get stats() { return state?.stats },
    prepare(camera, frustum, height, begin) {
      if (!programs || disposed || !camera.isPerspectiveCamera ||
          mesh.geometry.drawRange.count <= 3 || mesh.material.transparent ||
          !mesh.material.depthWrite || !mesh.material.depthTest) return false
      const p = camera.position
      if ((p.x-14.7)**2 + (p.y-1.4)**2 + (p.z-22)**2 > 14**2) return false
      state ??= allocate(device, programs, tree, buffer)
      state.select(camera, frustum, height, begin())
      return true
    },
    feedback(commands) { state.feedback(commands) },
    submitted() { state.submitted() },
    draw(pass) { state.draw(pass) },
    dispose() {
      disposed = true
      state?.dispose()
    },
  }
}

function allocate(device, [choose, gather], tree, buffer) {
  const { clusters, cores, indices } = tree
  const n = clusters.length
  const cache = pageCache(), page = rockPageWriter(tree)
  const info = new Float32Array(n * 12), fields = new Uint32Array(info.buffer)
  for (let i = 0; i < n; i++) {
    const c = clusters[i]
    putBox(info, i*12, c.box)
    info[i*12+7] = c.error
    fields[i*12+8] = c.start
    fields[i*12+9] = c.count
  }
  const view = new Float32Array(36 + maxCores * 8), counts = new Uint32Array(view.buffer, 112, 4)
  counts[0] = n
  const init = new Uint32Array(header)
  init[1] = 1
  const usage = GPUBufferUsage
  const input = usage.STORAGE | usage.COPY_DST
  const make = (words, usage) => device.createBuffer({ size: words*4, usage })
  const params = make(view.length, usage.UNIFORM | usage.COPY_DST)
  const meta = make(info.length, input)
  const capacity = indices.length + slots * pageIndices
  const source = make(capacity, input)
  const output = make(capacity, usage.STORAGE | usage.INDEX)
  const args = make(header + 4*n, input | usage.INDIRECT | usage.COPY_SRC)
  const feedback = make(header+n, usage.MAP_READ | usage.COPY_DST)
  const buffers = [params, meta, source, output, args]
  const group = device.createBindGroup({
    layout: choose.getBindGroupLayout(0),
    entries: buffers.map((buffer, binding) => ({ binding, resource: { buffer } })),
  })
  const queue = device.queue
  queue.writeBuffer(source, 0, indices)
  queue.writeBuffer(meta, 0, info)
  const stats = { clusters: n, roots: indices.length/3, uploaded: 0, evicted: 0, samples: 0 }
  function write(id, slot, old) {
    const data = page(clusters[id], slot)
    for (const { attribute, data: values } of data.fields) {
      const stride = attribute.itemSize
      queue.writeBuffer(buffer(attribute), data.offset*stride*4, values, 0, data.vertices*stride)
    }
    const start = indices.length + slot*pageIndices
    queue.writeBuffer(source, start*4, data.indices, 0, data.count)
    if (old != null) {
      fields[old*12+11] = 0
      stats.evicted++
    }
    fields[id*12+10] = start
    fields[id*12+11] = data.count
  }
  let pending, copied = false, disposed = false, skip = 0
  const last = new Float32Array(16).fill(Infinity)
  let dirty = true, scale = 0, horizontal = 0
  return {
    stats,
    get pending() { return pending },
    select(camera, frustum, height, pass) {
      const uploads = cache.stream(write)
      if (uploads) {
        stats.uploaded += uploads
        queue.writeBuffer(meta, 0, info)
        dirty = true
      }
      const eye = camera.position, lens = camera.projectionMatrix.elements
      for (let i = 0; i < 6; i++) {
        const p = frustum.planes[i]
        p.normal.toArray(view, 4*i)
        view[4*i+3] = p.constant
      }
      eye.toArray(view, 24)
      view[27] = height * Math.abs(lens[5]) * .5
      // Never use a core if the near plane might already be inside its
      // block. The entire near rectangle fits inside this camera sphere.
      const guard = camera.near * Math.hypot(1, (1+Math.abs(lens[8]))/lens[0], (1+Math.abs(lens[9]))/lens[5])
      const m = camera.matrixWorldInverse.elements
      view[32] = -m[2]
      view[33] = -m[6]
      view[34] = -m[10]
      view[35] = camera.near
      let count = 0
      for (const { box, outer } of cores) {
        if (outer.distanceToPoint(eye) <= guard || count >= maxCores) continue
        putBox(view, 36 + 8*count++, box)
      }
      counts[1] = count
      const pose = camera.matrixWorld.elements
      if (scale !== view[27] || horizontal !== lens[0] || pose.some((v,i) => Math.abs(last[i]-v) > .002)) {
        last.set(pose)
        scale = view[27]
        horizontal = lens[0]
        dirty = true
      }
      queue.writeBuffer(params, 0, view, 0, 36 + count*8)
      queue.writeBuffer(args, 0, init)
      pass.setPipeline(choose)
      pass.setBindGroup(0, group)
      pass.dispatchWorkgroups(Math.ceil(n/64))
      pass.setPipeline(gather)
      pass.dispatchWorkgroups(n)
    },
    draw(pass) {
      pass.setIndexBuffer(output, 'uint32')
      pass.drawIndexedIndirect(args, 0)
    },
    feedback(commands) {
      if (!dirty || pending || skip-- > 0) return
      commands.copyBufferToBuffer(args, 0, feedback, 0, feedback.size)
      copied = true
      dirty = false
      skip = 2
    },
    submitted() {
      if (!copied) return
      copied = false
      pending = feedback.mapAsync(GPUMapMode.READ).then(() => {
        if (disposed) return
        const report = new Uint32Array(feedback.getMappedRange())
        stats.triangles = report[0]/3
        stats.outside = report[5]
        stats.hidden = report[6]
        stats.refined = report[7]
        stats.samples++
        cache.request(report.subarray(header))
        feedback.unmap()
      }, () => { dirty = true }).finally(() => { pending = null })
    },
    dispose() {
      disposed = true
      feedback.destroy()
      for (const b of buffers) b.destroy()
    },
  }
}
