// A workgroup follows one short section of falling water. All 128
// particles share an 8 x 6 x 8 staggered grid. The 384 nodes use
// 13,824 bytes of shared storage, within WebGPU's 16 KiB baseline.
// Trilinear APIC transfer follows Jiang et al. (2015), section 5.
// https://www.cs.ucr.edu/~craigs/papers/2015-apic/paper.pdf
// Keep off-camera births alive without increasing the compute dispatch.
export const patchLimit = 16
export const historySlots = 24
export const particlesPerPatch = 128
export const trianglesPerPatch = 4 * 15 * 2
export const patchRate = 90
export const patchStride = 20
export const baseLip = 0.072

export const breakerShader = `
struct Patch {
  origin: vec4f,     // world xyz and lip height
  axis: vec4f,       // normal xz, fold or relative roller speed on collision, seed
  clock: vec4f,      // particle slot, old tick (-1 on birth), new tick, carry speed
  surface: vec4f,    // level at moving centre, slopes along and across, water depth
  flow: vec4f,      // inward speeds, tangent speed, rise (zero for a falling tip)
}
struct Particle {
  p: vec3f, hit: f32, v: vec3f,
  cx: vec3f, cy: vec3f, cz: vec3f, // affine velocity rows per grid cell
}
@group(0) @binding(0) var<uniform> events: array<Patch,${patchLimit}>;
@group(0) @binding(1) var<storage,read_write> state: array<Particle>;
// Match the tightly packed Three.js point and sheet buffers.
@group(0) @binding(2) var<storage,read_write> xyz: array<f32>;
@group(0) @binding(3) var<storage,read_write> film: array<f32>;
@group(0) @binding(4) var<storage,read_write> flight: array<vec4f>;
@group(0) @binding(5) var<storage,read_write> radius: array<f32>;
@group(0) @binding(6) var<storage,read_write> skin: array<u32>;

const dt = 1.0 / ${patchRate}.0;
const dx = 0.04;
// Flight time and transverse spread grow with the drop speed sqrt(2gh).
fn spread(h: f32) -> f32 { return sqrt(max(1.0,h/${baseLip})); }
const stride = vec3u(1,8,48);
const basis = mat3x3f(vec3f(1,0,0),vec3f(0,1,0),vec3f(0,0,1));
struct Face { momentum: atomic<i32>, mass: atomic<i32> }
var<workgroup> faces: array<array<Face,384>,3>;
var<workgroup> owner: array<atomic<u32>,384>;
var<workgroup> pressure: array<f32,384>;
var<workgroup> scratch: array<f32,384>;

fn node(p: vec3u) -> u32 { return p.x + 8u*p.y + 48u*p.z; }
fn corner(k: u32) -> vec3u { return (vec3u(k) >> vec3u(0,1,2)) & vec3u(1); }
fn random(key: u32) -> f32 {
  var x = key*747796405u+2891336453u;
  x = ((x >> ((x >> 28u)+4u)) ^ x)*277803737u;
  return f32(x ^ (x >> 22u)) * (1.0/4294967296.0);
}

// Two approaching sheets, each with three connected rows and a fringe
// of loose beads. Work in a vertical frame following the local waterline.
// Both sides share the same MAC grid so pressure crosses their meeting.
fn incoming(e: Patch, lane: u32) -> Particle {
  let bank = lane/64u;
  let signX = select(1.0,-1.0,bank==1u);
  let row = f32((lane/16u)%4u);
  let col = f32(lane%16u)/15.0-0.5;
  let key = u32(e.axis.w)+lane;
  let noise = vec3f(random(key),random(key+171u),random(key+29u))-0.5;
  let lobe = sin(17.0*col+e.axis.w*0.002+row*0.6);
  let speed = select(e.flow.x,-e.flow.y,bank==1u);
  let reach = min(0.074,0.028+0.087*abs(speed-e.clock.w));
  let lead = min(1.0,row*0.5);
  let push = sqrt(19.62*e.origin.w);
  var q: Particle;
  q.p = vec3f(-signX*(0.006+reach*(1.0-lead)),0.001+lead*(0.006+0.003*lobe),
              col*0.21*spread(e.origin.w))+noise*0.006;
  q.v = vec3f(speed, min(0.5,e.flow.w)*(0.34+0.54*lead),
              push*(0.26*col+0.1*noise.z));
  return q;
}

// Turn inward momentum up at the stagnation line. Pressure projects the
// deflected flow on subsequent ticks. Air entrained on re-entry plunges a
// few millimetres, rises under buoyancy, then rides the expanding film.
fn tumble(input: Particle, e: Patch, age: f32, lane: u32) -> Particle {
  var q = input;
  let speed = sqrt(19.62*e.origin.w);
  let key = u32(e.axis.w)+lane;
  let spray = random(key+211u);
  let side = select(1.0,-1.0,lane>=64u);
  let x = q.p.x-e.clock.w*age;
  if(q.hit==0.0){
    let separation = -side*x;
    // The rim turns first. Water behind it feeds the foot of the jump.
    let row = (lane/16u)%4u;
    let tip = min(1.0,0.5*f32(row));
    if(separation < 0.021 || age >= 0.082-0.046*tip){
      let fold = 0.5+0.5*sin(q.p.z*93.0+0.002*e.axis.w);
      let inward = max(0.0,side*(q.v.x-e.clock.w));
      // Concentrate the jet in narrow tongues. The two leading rows
      // cross, turn over the slower water and pinch off at their tips.
      let jet = speed*(0.54+0.68*fold+0.28*spray+select(0.0,0.46*spray*spray,row==3u));
      q.v.y = max(q.v.y,(0.17+0.83*tip)*jet+0.35*inward);
      // The bottom rows pinch at the moving seam. Only after turning
      // upward can the aerated lip overtake it and spill over the return.
      let carry = e.axis.z*tip*(0.38+0.24*fold);
      q.v.x = e.clock.w + carry + side*(0.34*inward+jet*(0.36*tip-0.43*spray*spray));
      q.v.z += speed*(0.38*(spray-0.5)+1.9*q.p.z);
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
    q.p.y = 0.001+0.003*spray;
    q.v.y = 0.0;
  }
  return q;
}

// Two adjacent layers. The curling top row overtakes the lower water.
// A few narrow tongues take more of the upward impulse than their neighbours.
fn seed(e: Patch, lane: u32) -> Particle {
  if(e.flow.x>0.0){return incoming(e,lane);}
  let col = f32(lane % 16u)/15.0 - 0.5;
  let row = f32((lane/16u)%4u)/3.0;
  let lower = f32(lane/64u);
  let key = u32(e.axis.w)+lane;
  let noise = vec3f(random(key),random(key+137u),random(key+263u))-0.5;
  let tongue = sin(15.0*col+e.axis.w*0.001)*0.5+0.5;
  let h = e.origin.w;
  let fall = sqrt(19.62*h);
  let crest = 1.0-abs(2.0*col);
  let spout = smoothstep(0.21,0.5,noise.y)*tongue;
  let rebound = smoothstep(${baseLip},0.2,h)*(0.18*tongue+0.21*spout);
  var q: Particle;
  q.p = vec3f((row-0.77)*h, h*(0.44-0.3*row-0.21*lower+0.13*tongue), col*0.196*spread(h))
      + noise*0.005;
  // Centre the shear across both layers on the measured forward flow.
  q.v = fall*vec3f(0.45*(row-0.5)+0.19*noise.x-0.18*(lower-0.5),
      (0.24+0.46*tongue+0.2*crest+0.54*noise.y)*(0.7+0.3*e.axis.z)
         + 0.12*lower-0.22*row+0.19*spout+rebound,
      0.49*col+0.4*noise.z);
  q.v.x += e.clock.w;
  // A lip that has already met the face starts in the splash. Otherwise
  // the leading row tips down first and the sheet falls under gravity.
  let gap = max(0.0,e.origin.y-e.surface.x);
  q.hit = select(0.0,1.0,gap<=0.12*h);
  if(q.hit==0.0){
    q.v.y = fall*(0.09*tongue-0.34*row-0.19*lower-0.21*e.axis.z);
  }
  return q;
}

fn clearance(p: vec3f, e: Patch, age: f32) -> f32 {
  let offset = vec2f(p.x-e.clock.w*age,p.z);
  return e.origin.y+p.y-e.surface.x-dot(e.surface.yz,offset);
}
// Allow one splash at the moving surface. Redirect a fraction of the
// incoming normal velocity into spray, dissipating energy at contact.
fn land(q: Particle, e: Patch, age: f32, lane: u32) -> Particle {
  if(q.hit>0.0){return q;}
  let gap = clearance(q.p,e,age);
  if(gap>0.0){return q;}
  var out = q;
  out.hit = 1.0;
  let n = normalize(vec3f(-e.surface.y,1.0,-e.surface.z));
  let speed = -dot(q.v,n);
  if(speed>0.0 && gap > -0.055*spread(e.origin.w)){
    let spray = random(u32(e.axis.w)+lane+311u);
    out.p.y -= gap;
    out.v = 0.72*(q.v+n*speed)+n*speed*(0.15+0.52*spray*spray);
  }
  return out;
}

// Trilinear MAC splat. WGSL has integer atomics, so accumulate Q16
// mass and momentum. At most 128 bounded velocities reach any one face.
fn scatter(a: u32, p: vec3f, v: f32, c: vec3f) {
  let cell = p - 0.5 + 0.5*basis[a];
  let base = vec3u(cell);
  let f = fract(cell);
  for(var k=0u;k<8u;k++){
    let b = corner(k);
    let r = vec3f(b)-f;
    let w = 1.0-abs(r);
    let mass = i32(round(65536.0*w.x*w.y*w.z));
    let i = node(base+b);
    atomicAdd(&faces[a][i].mass,mass);
    atomicAdd(&faces[a][i].momentum,i32(round(f32(mass)*(v+dot(c,r)))));
  }
}
fn speed(a: u32, i: u32) -> f32 {
  return f32(atomicLoad(&faces[a][i].momentum))/f32(max(1,atomicLoad(&faces[a][i].mass)));
}
fn divergenceAt(i: u32) -> f32 {
  return speed(0u,i+1u)-speed(0u,i)
       + speed(1u,i+8u)-speed(1u,i)
       + speed(2u,i+48u)-speed(2u,i);
}
fn project(i: u32, lane: u32) {
  // The last particle to mark a cell solves it. Every contender reads
  // the same accumulated grid, so the choice of lane cannot affect pressure.
  // All lanes must reach each barrier, including beads outside the grid.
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
fn step(q: Particle, centre: f32, lane: u32, scale: f32) -> Particle {
  var out = q;
  let p = (q.p-vec3f(centre,0,0))/(dx*scale) + vec3f(4,2,4);
  let inside = all(p>=vec3f(1)) && all(p<vec3f(7,5,7));
  for(var i=lane;i<384u;i+=128u){
    atomicStore(&owner[i],0u);
    pressure[i]=0.0;
    scratch[i]=0.0;
    for(var a=0u;a<3u;a++){
      atomicStore(&faces[a][i].mass,0);
      atomicStore(&faces[a][i].momentum,0);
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
    out.v=clamp(vec3f(x.w,y.w,z.w),vec3f(-2.0*scale),vec3f(2.0*scale));
  }
  // Gravity is uniform. Detached beads outside the grid continue in flight.
  out.p += dt*out.v - vec3f(0,4.905*dt*dt,0);
  out.v.y -= 9.81*dt;
  workgroupBarrier();
  return out;
}

// Reuse the pressure solver's scratch space after the last substep.
// Store all 128 positions before any lane reads a neighbouring particle.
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
// Three strips cover the upper sheet. The fourth turns down at the
// leading edge. Sever stretched triangles instead of drawing long spikes.
fn triangle(lane: u32, h: f32, width: f32, meeting: bool) -> vec3u {
  let row = lane/30u;
  // At a meeting, mesh the banks separately. Leave every fourth row
  // free to spray. No stretched bridge across separating currents.
  let start = select(row,row+2u*(row/2u),meeting);
  let a = 16u*start+(lane/2u)%15u;
  let b = a+select(16u,64u,!meeting && row==3u);
  let second = (lane&1u)!=0u;
  let across = select(a,b,second);
  let shift = lane&1u;
  let span = select(max(0.012,h*select(0.35,0.21,row==3u)),0.033,meeting);
  let tear = max(strain(across,across+1u,width),strain(a+shift,b+shift,span));
  let tri = select(vec3u(a,b,a+1u),vec3u(a+1u,b,b+1u),second);
  let top = max(pressure[tri.x],max(pressure[tri.y],pressure[tri.z]));
  // Aerated swash has less cohesion than a solid falling lip. Sever a
  // face when either material direction stretches past its limit.
  let limit = select(7.84,2.56,meeting);
  return select(tri,vec3u(a),tear>limit || top < -0.008);
}

@compute @workgroup_size(${particlesPerPatch})
fn main(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) lane: u32) {
  let e = events[group.x];
  let meeting = e.flow.x>0.0;
  let scale = spread(e.origin.w);
  let id = u32(e.clock.x)*128u+lane;
  var q: Particle;
  if(e.clock.y<0.0){ q=seed(e,lane); }else{ q=state[id]; }
  for(var j=max(0,i32(e.clock.y));j<i32(e.clock.z);j++){
    q=step(q,f32(j)*dt*e.clock.w,lane,scale);
    if(meeting){q=tumble(q,e,f32(j+1)*dt,lane);}
    else{q=land(q,e,f32(j+1)*dt,lane);}
  }
  if(e.clock.y<0.0 || i32(e.clock.y)<i32(e.clock.z)){ state[id]=q; }
  // Render the fraction between solver ticks without feeding it back
  // into the next transfer. Both 30 and 60 Hz views use the same state.
  let remainder = fract(e.clock.z)*dt;
  q.p += q.v*remainder - vec3f(0,4.905*remainder*remainder,0);
  q.v.y -= 9.81*remainder;
  let age = dt*e.clock.z;
  let dir = e.axis.xy;
  let side = vec2f(-dir.y,dir.x);
  // Keep the small mesh attached to the moving, tilted face. Both the
  // point and the film use this location and the same signed clearance.
  if(meeting){
    q.p.y += e.surface.x-e.origin.y+dot(e.surface.yz,vec2f(q.p.x-e.clock.w*age,q.p.z));
    q.v.z += e.flow.z;
  }
  let horiz = dir*q.p.x+side*(q.p.z+e.flow.z*age);
  let vel = dir*q.v.x+side*q.v.z;
  let point = e.origin.xyz+vec3f(horiz.x,q.p.y,horiz.y);
  let gap = clearance(q.p,e,age);
  share(lane,q.p,gap);
  let width = (select(0.196,0.21,meeting)/15.0)*scale;
  if(lane<${trianglesPerPatch}u){
    let tri = triangle(lane,e.origin.w,width,meeting)+vec3u(group.x*128u);
    let k = (group.x*${trianglesPerPatch}u+lane)*3u;
    skin[k]=tri.x;
    skin[k+1u]=tri.y;
    skin[k+2u]=tri.z;
  }
  let wet = smoothstep(0.003,0.026,e.surface.w);
  let visible = wet*smoothstep(-0.008,select(0.012,0.005,meeting),gap)*(1.0-smoothstep(0.16,0.26,age/scale));
  let i = group.x*128u+lane;
  xyz[3u*i]=point.x;
  xyz[3u*i+1u]=point.y;
  xyz[3u*i+2u]=point.z;
  flight[i]=vec4f(vel.x,q.v.y,vel.y,0.0);
  let r = random(u32(e.axis.w)+lane+691u);
  let col = f32(lane%16u)/15.0;
  let left = lane-select(0u,1u,col>0.0);
  let right = lane+select(0u,1u,col<1.0);
  let stretch = max(strain(lane,left,width),strain(lane,right,width));
  let torn = smoothstep(1.8,7.84,stretch);
  let edge = smoothstep(0.0,0.18,min(col,1.0-col));
  if(meeting){
    let returning = q.hit>=2.0;
    let late = smoothstep(0.11,0.22,age);
    let rim = f32((lane/16u)%4u)*0.5;
    let foam = smoothstep(0.0,0.028,age)*(1.0-0.47*late);
    radius[i] = visible*scale*(0.0023+0.0067*r*r)*foam*(0.7+0.45*torn+select(0.0,0.3,returning));
    film[3u*i] = rim;
    film[3u*i+1u] = visible*edge*(1.0-torn)*foam;
    film[3u*i+2u] = 10.0+col;
    return;
  }
  radius[i]=visible*scale*(0.0018+0.0054*r*r)*smoothstep(0.0,0.046,age+0.014)*(0.64+0.48*torn+0.22*q.hit);
  film[3u*i] = select(0.22+0.22*f32((lane/16u)%4u),1.0,lane>=64u);
  // Hand off from the attached lip over several solver steps. A fresh
  // patch starts underneath the same foam instead of flashing on at once.
  let handoff = smoothstep(0.0,0.04,age/scale)*(1.0-smoothstep(0.083,0.18,age/scale));
  film[3u*i+1u] = edge*visible*(1.0-torn)*handoff;
  film[3u*i+2u] = 0.22+0.46*q.hit+0.32*torn;
}
`

// Submitted once for all visible impacts. Particle history stays in a
// permanent slot while vertex outputs are packed in current draw order.
export function breakerKernel(device, storageGeometry, attributes, index, timer, batch) {
  const commands = device.createBuffer({
    size: patchLimit * patchStride * 4,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  })
  const history = device.createBuffer({
    size: historySlots * particlesPerPatch * 80,
    usage: GPUBufferUsage.STORAGE,
  })
  const buffers = [
    commands,
    history,
    ...attributes.map((a) => storageGeometry(a)),
    storageGeometry(index, true),
  ]
  const pipeline = device.createComputePipeline({
    label: 'Breaking lip FLIP/APIC',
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
      const pass = encoder.beginComputePass({ timestampWrites: timer() })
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
