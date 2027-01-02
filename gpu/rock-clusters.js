import { rockHierarchy, rockPageWriter, pageVertices, pageIndices } from '../src/rock-pages.js'

// The first five words are a drawIndexedIndirect command. The following
// counters and priorities return asynchronously. The gather offsets never
// leave the GPU. Use separate dispatches for a device-wide storage barrier.
const header = 9
const gatherGroup = 4
const gatherLanes = 64 / gatherGroup
const maxCores = 36
const activePages = 48
const slots = 2 * activePages
const perFrame = 4
export const rockShader = `
struct Box { centre:vec4f, extent:vec4f }
struct View {
  planes:array<vec4f,6>,
  eyeScale:vec4f,
  counts:vec4u,
  forward:vec4f,
  cores:array<Box,${maxCores}>,
  projectionBound:vec4f,
}
struct Cluster {
  bounds:Box,
  root:vec2u,
  coarse:vec2u,
  distant:vec2u,
  distantError:f32,
  pad:f32,
}
struct Draw {
  indices:atomic<u32>, instances:u32, first:u32, vertex:i32, base:u32,
  outside:atomic<u32>, hidden:atomic<u32>, refined:atomic<u32>,
  simplified:atomic<u32>,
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
  let wasCoarse=draw.data[n+i]==c.coarse.y;
  let wasDistant=draw.data[n+i]==c.distant.y;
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
  let pixels=view.eyeScale.w/max(view.forward.w,z);
  let error=c.bounds.extent.w*pixels;
  let page=source[view.counts.z+i];
  let resident=page!=0u;
  if(error>select(.42,.32,resident)){
    draw.data[i]=u32(min(1.e6,error*select(1000.,1150.,resident)));
    if(resident){
      span=vec2u(view.counts.w+(page>>16u)*${pageIndices}u,page&65535u);
      atomicAdd(&draw.refined,1u);
    }
  }else if(c.distant.y!=0u && z>4. &&
           c.distantError*pixels*view.projectionBound.x<select(.45,.49,wasDistant)){
    span=c.distant;
    atomicAdd(&draw.simplified,1u);
  }else if(c.coarse.y!=0u && z>1.6 && c.bounds.centre.w*pixels<select(.45,.49,wasCoarse)){
    span=c.coarse;
    atomicAdd(&draw.simplified,1u);
  }
  draw.data[n+i]=span.y;
  draw.data[2u*n+i]=span.x;
  draw.data[3u*n+i]=atomicAdd(&draw.indices,span.y);
}

@compute @workgroup_size(64)
fn gather(@builtin(workgroup_id) id:vec3u, @builtin(local_invocation_index) lane:u32) {
  let n=view.counts.x;
  // A span always contains whole triangle pairs. Copy two 16-bit
  // indices per storage word. The indirect count is still in indices.
  // Four neighbouring spans share a workgroup. On a mobile GPU a
  // rejected span no longer ties up 64 lanes by itself.
  let cluster=id.x*${gatherGroup}u+lane/${gatherLanes}u;
  if(cluster>=n){return;}
  let length=draw.data[n+cluster]>>1u;
  if(length==0u){return;}
  let src=draw.data[2u*n+cluster]>>1u;
  let dst=draw.data[3u*n+cluster]>>1u;
  for(var k=lane%${gatherLanes}u; k<length; k+=${gatherLanes}u){visible[dst+k]=source[src+k];}
}`

// Keep hot pages, including a small priority bias for existing residents.
// A delayed request can only affect quality. Missing pages always use the
// exact original survey. Evict only when replacing a slot in the same batch.
export function pageCache(capacity = slots, budget = Math.min(capacity, activePages)) {
  const resident = new Map(), free = Array.from({ length: capacity }, (_, i) => i)
  let queued = [], wanted = new Set()
  return {
    resident,
    get wanted() { return wanted },
    cancel() { queued.length = 0 },
    request(priorities) {
      const ids = []
      for (let i = 0; i < priorities.length; i++) if (priorities[i]) ids.push(i)
      ids.sort((a,b) => priorities[b] - priorities[a] || a-b)
      wanted = new Set(ids.slice(0,budget))
      queued = []
      // Touch hits in priority order, keeping the least recently used
      // standby slots first in the Map when a later turn needs space.
      for (const id of wanted) {
        const slot = resident.get(id)
        if (slot == null) queued.push(id)
        else {
          resident.delete(id)
          resident.set(id,slot)
        }
      }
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
  // A future larger survey can still use the original 32-bit tile path.
  if (attributes.position.count + pageVertices * slots > 65536) return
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
      if ((p.x-14.7)**2 + (p.y-1.4)**2 + (p.z-22)**2 > 14**2 &&
          mesh.geometry.drawRange.count <= 36000) return false
      state ??= allocate(device, programs, tree, buffer)
      state.select(camera, frustum, height, begin)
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
  const { clusters, cores, indices, coarse, distant } = tree
  const n = clusters.length
  const cache = pageCache(), page = rockPageWriter(tree)
  const info = new Float32Array(n * 16), fields = new Uint32Array(info.buffer)
  for (let i = 0; i < n; i++) {
    const c = clusters[i]
    putBox(info, i*16, c.box)
    info[i*16+7] = c.error
    fields[i*16+8] = c.start
    fields[i*16+9] = c.count
    if (c.coarse) {
      info[i*16+3] = c.coarse.error
      fields[i*16+10] = indices.length + c.coarse.start
      fields[i*16+11] = c.coarse.count
    }
    if (c.distant) {
      fields[i*16+12] = indices.length + coarse.length + c.distant.start
      fields[i*16+13] = c.distant.count
      info[i*16+14] = c.distant.error
    }
  }
  const view = new Float32Array(40 + maxCores * 8), counts = new Uint32Array(view.buffer, 112, 4)
  counts[0] = n
  const init = new Uint32Array(header)
  init[1] = 1
  const usage = GPUBufferUsage
  const input = usage.STORAGE | usage.COPY_DST
  const make = (words, usage) => device.createBuffer({ size: words*4, usage })
  const params = make(view.length, usage.UNIFORM | usage.COPY_DST)
  const meta = make(info.length, input)
  // Keep the page table after the static and streamed index words.
  // Updating it leaves the immutable bounds and span table untouched.
  const firstPage = indices.length + coarse.length + distant.length
  const table = (firstPage + slots * pageIndices) / 2
  counts[2] = table
  counts[3] = firstPage
  const source = make(table+n, input)
  const output = make((indices.length + activePages * pageIndices)/2, usage.STORAGE | usage.INDEX)
  const args = make(header + 4*n, input | usage.INDIRECT | usage.COPY_SRC)
  const feedback = make(header+n, usage.MAP_READ | usage.COPY_DST)
  const buffers = [params, meta, source, output, args]
  const group = device.createBindGroup({
    layout: choose.getBindGroupLayout(0),
    entries: buffers.map((buffer, binding) => ({ binding, resource: { buffer } })),
  })
  const queue = device.queue
  queue.writeBuffer(source, 0, indices)
  queue.writeBuffer(source, indices.byteLength, coarse)
  if (distant.length) queue.writeBuffer(source, indices.byteLength + coarse.byteLength, distant)
  queue.writeBuffer(meta, 0, info)
  const sizes = new Uint16Array(slots)
  const published = new Uint32Array(n), next = new Uint32Array(n)
  const stats = { clusters: n, roots: indices.length/3, uploaded: 0, evicted: 0, samples: 0, selections: 0, reused: 0 }
  function write(id, slot, old) {
    const data = page(clusters[id], slot)
    for (const { attribute, data: values } of data.fields) {
      const stride = attribute.itemSize
      queue.writeBuffer(buffer(attribute), data.offset*stride*4, values, 0, data.vertices*stride)
    }
    const start = firstPage + slot*pageIndices
    queue.writeBuffer(source, start*2, data.indices, 0, data.count)
    sizes[slot] = data.count
    if (old != null) stats.evicted++
  }
  let pending, copied = false, disposed = false, skip = 0, epoch = 0
  let refresh = false
  const last = new Float32Array(16).fill(Infinity)
  let dirty = true, scale = 0, horizontal = 0
  const previousView = new Float32Array(view.length).fill(NaN)
  let validSelection = false
  return {
    stats,
    get pending() { return pending },
    select(camera, frustum, height, begin) {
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
        // A solid entirely outside the current pyramid cannot intercept a
        // visible ray beyond its near rectangle. Reduce the per-cluster
        // loop before submitting the remaining certified blockers.
        if (outer.distanceToPoint(eye) <= guard || count >= maxCores ||
            !frustum.intersectsBox(box)) continue
        putBox(view, 36 + 8*count++, box)
      }
      counts[1] = count
      // New far LOD includes off-axis perspective enlargement and the
      // maximum perturbation of depth by a 4 mm displacement.
      view[36+maxCores*8] = Math.hypot(1,
        (1+Math.abs(lens[8])) / Math.abs(lens[0]),
        (1+Math.abs(lens[9])) / Math.abs(lens[5])) / (1-.004/4.)
      const pose = camera.matrixWorld.elements
      // Discard old-camera work on a cut, including a pending readback.
      // The previous geometry can still be reused after fresh feedback.
      const turn = last[8]*pose[8] + last[9]*pose[9] + last[10]*pose[10]
      if (turn < .85 || Math.hypot(last[12]-eye.x,last[13]-eye.y,last[14]-eye.z) > .45) {
        epoch++
        cache.cancel()
        skip = 0
      }
      let changed = false
      const uploads = cache.stream(write)
      if (uploads || refresh) {
        stats.uploaded += uploads
        refresh = false
        next.fill(0)
        for (const id of cache.wanted) {
          const slot = cache.resident.get(id)
          if (slot != null) next[id] = (slot << 16) | sizes[slot]
        }
        if (next.some((value,i) => published[i] !== value)) {
          published.set(next)
          queue.writeBuffer(source, table*4, published)
          changed = dirty = true
        }
      }
      if (scale !== view[27] || horizontal !== lens[0] || pose.some((v,i) => Math.abs(last[i]-v) > .002)) {
        last.set(pose)
        scale = view[27]
        horizontal = lens[0]
        dirty = true
      }
      // Only exact shader inputs are reusable. Compare the packed values
      // consumed by choose, including off-centre planes and all active
      // blockers. Never extrapolate a stale occlusion decision.
      const length = view.length
      if (validSelection && !changed) {
        let same = true
        for (let i = 0; i < length; i++) if (view[i] !== previousView[i]) {
          same = false
          break
        }
        if (same) {
          stats.reused++
          return
        }
      }
      previousView.set(view)
      validSelection = true
      stats.selections++
      const pass = begin()
      queue.writeBuffer(params, 0, view, 0, length)
      queue.writeBuffer(args, 0, init)
      pass.setPipeline(choose)
      pass.setBindGroup(0, group)
      pass.dispatchWorkgroups(Math.ceil(n/64))
      pass.setPipeline(gather)
      pass.dispatchWorkgroups(Math.ceil(n/gatherGroup))
    },
    draw(pass) {
      pass.setIndexBuffer(output, 'uint16')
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
      const requested = epoch
      pending = feedback.mapAsync(GPUMapMode.READ).then(() => {
        if (disposed) return
        if (requested !== epoch) {
          feedback.unmap()
          return
        }
        const report = new Uint32Array(feedback.getMappedRange())
        stats.triangles = report[0]/3
        stats.outside = report[5]
        stats.hidden = report[6]
        stats.refined = report[7]
        stats.simplified = report[8]
        stats.samples++
        cache.request(report.subarray(header))
        refresh = true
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
