// One workgroup resolves a pair of opposing sheets. All 96 vertices
// share an 8 x 6 x 8 staggered grid. The 384 nodes use
// 13,824 bytes of shared storage, within WebGPU's 16 KiB baseline.
// Trilinear APIC transfer follows Jiang et al. (2015), section 5.
// https://www.cs.ucr.edu/~craigs/papers/2015-apic/paper.pdf
// Full detail can draw every tracked impact. Keep the smaller portable dispatch.
export const portablePatchLimit = 16
export const historySlots = 24
export const verticesPerPatch = 2 * 3 * 16
export const trianglesPerPatch = 4 * 15 * 2
export const patchRate = 90
export const patchStride = 20

export const breakerShader = `
struct Patch {
  origin: vec4f,     // world xz, pressure grid scale, normal impact speed
  axis: vec4f,       // normal xz, relative roller speed, seed
  clock: vec4f,      // sheet slot, old tick (-1 on birth), new tick, carry speed
  surface: vec4f,    // level at moving centre, slopes along and across, water depth
  flow: vec4f,      // signed inward speeds (y <= 0 for a spill), tangent speed, rise
}
struct Vertex {
  p: vec3f, hit: f32, v: vec3f,
  cx: vec3f, cy: vec3f, cz: vec3f, // affine velocity rows per grid cell
}
@group(0) @binding(0) var<uniform> events: array<Patch,${historySlots}>;
@group(0) @binding(1) var<storage,read_write> state: array<Vertex>;
// Match the tightly packed Three.js mesh buffers.
@group(0) @binding(2) var<storage,read_write> xyz: array<f32>;
@group(0) @binding(3) var<storage,read_write> film: array<f32>;
@group(0) @binding(4) var<storage,read_write> skin: array<u32>;

const dt = 1.0 / ${patchRate}.0;
const dx = 0.04;
const vertices = ${verticesPerPatch}u;
const facesPerPatch = ${trianglesPerPatch}u;
const stride = vec3u(1,8,48);
const basis = mat3x3f(vec3f(1,0,0),vec3f(0,1,0),vec3f(0,0,1));
// Three axes of 384 faces. A 16-byte stride for a pair of atomics
// would take the workgroup to 23,040 bytes on some desktop backends.
// Separate scalar arrays keep the six face channels at 9,216 bytes.
var<workgroup> faceMass: array<atomic<i32>,1152>;
var<workgroup> faceMomentum: array<atomic<i32>,1152>;
var<workgroup> owner: array<atomic<u32>,384>;
var<workgroup> pressure: array<f32,384>;
var<workgroup> scratch: array<f32,384>;

fn faceIndex(a: u32, i: u32) -> u32 { return a*384u+i; }
fn node(p: vec3u) -> u32 { return p.x + 8u*p.y + 48u*p.z; }
fn corner(k: u32) -> vec3u { return (vec3u(k) >> vec3u(0,1,2)) & vec3u(1); }
fn random(key: u32) -> f32 {
  var x = key*747796405u+2891336453u;
  x = ((x >> ((x >> 28u)+4u)) ^ x)*277803737u;
  return f32(x ^ (x >> 22u)) * (1.0/4294967296.0);
}

// Each sheet spans three rows. Every vertex transfers its momentum to
// the same pressure grid. Work vertically relative to the moving surface.
fn incoming(e: Patch, lane: u32) -> Vertex {
  let back = lane>=48u;
  let side = select(1.0,-1.0,back);
  let lead = f32((lane/16u)%3u)*0.5;
  let col = f32(lane%16u)/15.0-0.5;
  let key = u32(e.axis.w)+lane;
  let noise = vec3f(random(key),random(key+171u),random(key+29u))-0.5;
  let lobe = sin(17.0*col+e.axis.w*0.002+lead*1.2);
  let speed = select(e.flow.x,-e.flow.y,back);
  let reach = min(0.074,0.028+0.087*abs(speed-e.clock.w));
  // Keep every seed inside the active grid, including its outer columns
  // at 20 mm pitch. This also refines the particle spacing (14 to 7 mm).
  let fine = min(1.0,e.origin.z);
  var q: Vertex;
  q.p = vec3f(-side*(0.006+reach*(1.0-lead))*fine,0.001+lead*(0.006+0.003*lobe),
              col*0.21*e.origin.z)+noise*(0.006*fine);
  q.v = vec3f(speed, min(0.5,e.flow.w)*(0.34+0.54*lead),
              e.origin.w*(0.26*col+0.1*noise.z));
  if(e.flow.y<=0.0 && !back){
    // The feeding sheet descends towards the slower toe. Partition
    // its available head between elevation and downward velocity.
    let head = e.origin.w*e.origin.w/19.62;
    let height = min(0.024,head*(0.75-0.5*lead));
    q.p.y += height;
    q.v.y = -sqrt(19.62*max(0.0,head-height))*lead;
  }
  return q;
}

// Redirect closing momentum once, only where a row reaches the seam.
// Pressure distributes that impulse through the adjacent sheet. Trapped
// air sinks a few millimetres, rises, then follows the surface again.
fn collide(input: Vertex, e: Patch, age: f32, lane: u32) -> Vertex {
  var q = input;
  let speed = e.origin.w;
  let variation = random(u32(e.axis.w)+lane+211u);
  if(q.hit==0.0){
    let side = select(1.0,-1.0,lane>=48u);
    let separation = side*(e.clock.w*age-q.p.x);
    let inward = side*(q.v.x-e.clock.w);
    if(separation < 0.021*min(1.0,e.origin.z) && inward > 0.0){
      let leading = 0.5*f32((lane/16u)%3u);
      let fold = 0.5+0.5*sin(q.p.z*93.0+0.002*e.axis.w);
      let jet = speed*(0.54+0.68*fold+0.28*variation);
      q.v.y = max(q.v.y,(0.17+0.83*leading)*jet+0.35*inward);
      let carry = e.axis.z*leading*(0.38+0.24*fold);
      q.v.x = e.clock.w + carry + side*(0.34*inward+jet*(0.36*leading-0.43*variation*variation));
      q.v.z += speed*(0.38*(variation-0.5)+1.9*q.p.z);
      if(e.flow.y<=0.0){
        // A spilling lip turns forward over its slower foot. Limit the
        // redirected energy in the moving frame to the local head and
        // incoming normal kinetic energy. The lower bank absorbs more.
        let toe = side < 0.0;
        let available = max(0.0,speed*speed + inward*inward - 19.62*max(q.p.y,0.0));
        let v = vec3f(q.v.x-e.clock.w,q.v.y,q.v.z);
        let gain = select(0.88,0.43,toe)*min(1.0,sqrt(available/max(dot(v,v),1e-6)));
        q.v = vec3f(e.clock.w,0,0) + v*gain;
      }
      q.hit = 1.0;
    }
    q.p.y = max(0.0,q.p.y);
  }else if(q.hit==1.0 && q.p.y<=0.0 && q.v.y<0.0){
    q.hit = 2.0;
    q.v.y = max(-0.22,0.23*q.v.y);
  }else if(q.hit==2.0){
    q.v.y = clamp(q.v.y+dt*24.0,-0.22,0.27);
    q.p.y = max(q.p.y,-min(0.012,0.6*e.surface.w));
    if(q.p.y>=0.0){ q.hit=3.0; }
  }else if(q.hit==3.0){
    q.p.y = 0.001+0.003*variation;
    q.v.y = 0.0;
  }
  return q;
}

// Trilinear MAC splat. WGSL has integer atomics, so accumulate Q16
// mass and momentum. At most 96 bounded velocities reach any one face.
fn scatter(a: u32, p: vec3f, v: f32, c: vec3f) {
  let cell = p - 0.5 + 0.5*basis[a];
  let base = vec3u(cell);
  let f = fract(cell);
  for(var k=0u;k<8u;k++){
    let b = corner(k);
    let r = vec3f(b)-f;
    let w = 1.0-abs(r);
    let mass = i32(round(65536.0*w.x*w.y*w.z));
    let i = faceIndex(a,node(base+b));
    atomicAdd(&faceMass[i],mass);
    atomicAdd(&faceMomentum[i],i32(round(f32(mass)*(v+dot(c,r)))));
  }
}
fn speed(a: u32, i: u32) -> f32 {
  let j = faceIndex(a,i);
  return f32(atomicLoad(&faceMomentum[j]))/f32(max(1,atomicLoad(&faceMass[j])));
}
fn divergenceAt(i: u32) -> f32 {
  return speed(0u,i+1u)-speed(0u,i)
       + speed(1u,i+8u)-speed(1u,i)
       + speed(2u,i+48u)-speed(2u,i);
}
fn project(i: u32, lane: u32) {
  // The last vertex to mark a cell solves it. Every contender reads
  // the same accumulated grid, so the choice of lane cannot affect pressure.
  // All lanes must reach each barrier, including vertices outside the grid.
  let solve = atomicLoad(&owner[i]) == lane+1u;
  var d = 0.0;
  if(solve){ d = divergenceAt(i); }
  for(var iter=0u;iter<3u;iter++){
    if(solve){
      // The first Jacobi sweep starts with zero pressure everywhere.
      if(iter==0u){
        scratch[i] = -d/6.0;
      }else{
        scratch[i] = (pressure[i-1u]+pressure[i+1u]+pressure[i-8u]+pressure[i+8u]
                     +pressure[i-48u]+pressure[i+48u]-d)/6.0;
      }
    }
    workgroupBarrier();
    if(solve){
      pressure[i] = (scratch[i-1u]+scratch[i+1u]+scratch[i-8u]+scratch[i+8u]
                   +scratch[i-48u]+scratch[i+48u]-d)/6.0;
    }
    workgroupBarrier();
  }
}

// Transfer the projected velocity and the pressure impulse separately.
// The gradient of the trilinear weights gives the next APIC affine row.
fn gather(a: u32, p: vec3f, v: f32) -> vec4f {
  let cell = p - 0.5 + 0.5*basis[a];
  let base = vec3u(cell);
  let f = fract(cell);
  var pic = 0.0;
  var flip = v;
  var c = vec3f(0);
  for(var k=0u;k<8u;k++){
    let b = corner(k);
    let w = 1.0-abs(vec3f(b)-f);
    let i = node(base+b);
    let delta = pressure[i-stride[a]]-pressure[i];
    let after = speed(a,i)+delta;
    pic += w.x*w.y*w.z*after;
    flip += w.x*w.y*w.z*delta;
    c += after*(2.0*vec3f(b)-1.0)*w.yzx*w.zxy;
  }
  return vec4f(clamp(c,vec3f(-0.65),vec3f(0.65)),mix(pic,flip,0.76));
}
fn step(q: Vertex, centre: f32, lane: u32, scale: f32) -> Vertex {
  var out = q;
  let p = (q.p-vec3f(centre,0,0))/(dx*scale) + vec3f(4,2,4);
  let inside = all(p>=vec3f(1)) && all(p<vec3f(7,5,7));
  for(var i=lane;i<384u;i+=vertices){
    atomicStore(&owner[i],0u);
    pressure[i]=0.0;
    scratch[i]=0.0;
    for(var a=0u;a<3u;a++){
      let j = faceIndex(a,i);
      atomicStore(&faceMass[j],0);
      atomicStore(&faceMomentum[j],0);
    }
  }
  workgroupBarrier();
  var cell = 0u; // padding is never occupied
  if(inside){
    cell = node(vec3u(p));
    atomicStore(&owner[cell],lane+1u);
    scatter(0u,p,q.v.x,q.cx);
    scatter(1u,p,q.v.y,q.cy);
    scatter(2u,p,q.v.z,q.cz);
  }
  workgroupBarrier();
  project(cell,lane);
  if(inside){
    let x=gather(0u,p,q.v.x);
    let y=gather(1u,p,q.v.y);
    let z=gather(2u,p,q.v.z);
    out.cx=x.xyz;
    out.cy=y.xyz;
    out.cz=z.xyz;
    // Refinement changes spatial resolution, not the bulk carry speed.
    let limit = 2.0 * max(1.0,scale);
    out.v=clamp(vec3f(x.w,y.w,z.w),vec3f(-limit),vec3f(limit));
  }
  // Gravity is uniform. Detached vertices outside the grid continue in flight.
  out.p += dt*out.v - vec3f(0,4.905*dt*dt,0);
  out.v.y -= 9.81*dt;
  workgroupBarrier();
  return out;
}

// Reuse the pressure solver's scratch space after the last substep.
// Store all positions before any lane reads a neighbouring vertex.
fn share(lane: u32, p: vec3f, gap: f32) {
  scratch[3u*lane]=p.x;
  scratch[3u*lane+1u]=p.y;
  scratch[3u*lane+2u]=p.z;
  pressure[lane]=gap;
  workgroupBarrier();
}
fn at(i: u32) -> vec3f {
  return vec3f(scratch[3u*i],scratch[3u*i+1u],scratch[3u*i+2u]);
}
fn strain(a: u32, b: u32, length: f32) -> f32 {
  let d=at(a)-at(b);
  return dot(d,d)/(length*length);
}
// Two strips per bank. Separate the banks even where the sheets overlap
// and cut stretched faces before they become long spikes.
fn triangle(face: u32, width: f32) -> vec3u {
  let strip = face/30u;
  let a = 16u*(strip+strip/2u)+(face/2u)%15u;
  let b = a+16u;
  let shift = face&1u;
  let across = select(a,b,shift==1u);
  let tear = max(strain(across,across+1u,width),strain(a+shift,b+shift,0.033));
  let tri = select(vec3u(a,b,a+1u),vec3u(a+1u,b,b+1u),shift==1u);
  let top = max(pressure[tri.x],max(pressure[tri.y],pressure[tri.z]));
  return select(tri,vec3u(a),tear>2.56 || top < -0.008);
}

@compute @workgroup_size(${verticesPerPatch})
fn main(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) lane: u32) {
  let e = events[group.x];
  let scale = e.origin.z;
  let id = u32(e.clock.x)*vertices+lane;
  var q: Vertex;
  if(e.clock.y<0.0){ q=incoming(e,lane); }else{ q=state[id]; }
  for(var j=max(0,i32(e.clock.y));j<i32(e.clock.z);j++){
    q=step(q,f32(j)*dt*e.clock.w,lane,scale);
    q=collide(q,e,f32(j+1)*dt,lane);
  }
  if(e.clock.y<0.0 || i32(e.clock.y)<i32(e.clock.z)){ state[id]=q; }
  // Render the fraction between solver ticks without feeding it back
  // into the next transfer. Both 30 and 60 Hz views use the same state.
  let remainder = fract(e.clock.z)*dt;
  q.p += q.v*remainder - vec3f(0,4.905*remainder*remainder,0);
  let age = dt*e.clock.z;
  let dir = e.axis.xy;
  let side = vec2f(-dir.y,dir.x);
  let horiz = e.origin.xy+dir*q.p.x+side*(q.p.z+e.flow.z*age);
  let gap = q.p.y;
  q.p.y += dot(e.surface.yz,vec2f(q.p.x-e.clock.w*age,q.p.z));
  share(lane,q.p,gap);
  let width = (0.21/15.0)*scale;
  for(var face=lane;face<facesPerPatch;face+=vertices){
    let tri = triangle(face,width)+vec3u(group.x*vertices);
    let k = (group.x*facesPerPatch+face)*3u;
    skin[k]=tri.x;
    skin[k+1u]=tri.y;
    skin[k+2u]=tri.z;
  }
  let wet = smoothstep(0.003,0.026,e.surface.w);
  let visible = wet*smoothstep(-0.008,0.005,gap)*(1.0-smoothstep(0.16,0.26,age/scale));
  let i = group.x*vertices+lane;
  xyz[3u*i]=horiz.x;
  xyz[3u*i+1u]=e.surface.x+q.p.y;
  xyz[3u*i+2u]=horiz.y;
  let col = f32(lane%16u)/15.0;
  let left = lane-select(0u,1u,col>0.0);
  let right = lane+select(0u,1u,col<1.0);
  let stretch = max(strain(lane,left,width),strain(lane,right,width));
  let torn = smoothstep(1.8,7.84,stretch);
  let edge = smoothstep(0.0,0.18,min(col,1.0-col));
  let late = smoothstep(0.11,0.22,age);
  let foam = smoothstep(0.0,0.028,age)*(1.0-0.47*late);
  film[3u*i] = f32((lane/16u)%3u)*0.5;
  film[3u*i+1u] = visible*edge*(1.0-torn)*foam;
  film[3u*i+2u] = 10.0+col;
}
`

// Submitted once for all visible impacts. Vertex history stays in a
// permanent slot while vertex outputs are packed in current draw order.
export function breakerKernel(device, storageGeometry, attributes, index, timer, batch) {
  const commands = device.createBuffer({
    size: historySlots * patchStride * 4,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  })
  const history = device.createBuffer({
    size: historySlots * verticesPerPatch * 80,
    usage: GPUBufferUsage.STORAGE,
  })
  const buffers = [
    commands,
    history,
    ...attributes.map((a) => storageGeometry(a)),
    storageGeometry(index, true),
  ]
  const pipeline = device.createComputePipeline({
    label: 'Spilling and opposing sheets FLIP/APIC',
    layout: 'auto',
    compute: { module: device.createShaderModule({ code: breakerShader }) },
  })
  const group = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: buffers.map((buffer, binding) => ({ binding, resource: { buffer } })),
  })
  return {
    update(data, count) {
      device.queue.writeBuffer(commands, 0, data, 0, count * patchStride)
      // A pass boundary makes storage writes visible as vertex and index
      // inputs. The sea batch submits the solve and its draws together.
      const encoder = batch()
      const pass = encoder.beginComputePass({ timestampWrites: timer('seaBreaker') })
      pass.setPipeline(pipeline)
      pass.setBindGroup(0, group)
      pass.dispatchWorkgroups(count)
      pass.end()
    },
    dispose() {
      for (const buffer of buffers) buffer.destroy()
    },
  }
}
