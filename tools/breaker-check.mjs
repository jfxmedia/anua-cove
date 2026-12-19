import assert from 'node:assert/strict'
import { breakerShader, trianglesPerPatch } from '../gpu/breaker-kernel.js'
import { readComputeRows } from './gpu-profile.mjs'

// Exercise the shipped transfer and pressure solve on small and tall lips.
// Read back only in this offline check. Each lane covers three cells.
export async function checkBreakers(page) {
  const code =
    breakerShader +
    `
    @group(0) @binding(7) var<storage,read_write> probe: array<vec4f>;
    @compute @workgroup_size(128)
    fn check(@builtin(local_invocation_index) lane: u32, @builtin(workgroup_id) group: vec3u) {
      let h = select(0.071,0.2,group.y==1u);
      let scale = spread(h);
      let carry = select(0.54,1.32,group.y==1u);
      let e = Patch(vec4f(0,0,0,h),vec4f(1,0,0.9,7231),vec4f(0,0,0,carry),vec4f(0),vec4f(0));
      if(group.y>=5u){
        // A shallow collision, first in flight and then after the fold.
        var meet=e;
        meet.flow=vec4f(.36,.30,0,.28);
        // Rerun the same collision with a stationary or reversed roller.
        if(group.y==8u){meet.axis.z=0.0;}
        if(group.y==9u){meet.axis.z=-0.9;}
        meet.clock.w=.03;
        meet.origin.w=.03;
        meet.surface.w=.05;
        var part=seed(meet,lane);
        let start=part.v.x;
        var top=part.p.y;
        var trough=0.0;
        for(var j=0;j<22;j++){
          part=step(part,f32(j)*dt*meet.clock.w,lane,1.0);
          part=tumble(part,meet,f32(j+1)*dt,lane);
          top=max(top,part.p.y);
          trough=min(trough,part.p.y);
          if(((group.y==6u || group.y>=8u) && j==6) || (group.y==7u && j==13)){
            share(lane,part.p,part.p.y);
            var connected=0.0;
            if(lane<${trianglesPerPatch}u){
              let face=triangle(lane,meet.origin.w,0.21/15.0,true);
              connected=select(0.0,1.0,face.x!=face.y && all(face<vec3u(112u)) &&
                all(face/vec3u(64u)==vec3u(face.x/64u)));
            }
            probe[group.y*128u+lane]=vec4f(connected,part.p.y,part.p.x,part.hit);
            return;
          }
        }
        probe[group.y*128u+lane]=vec4f(start,top,trough,part.hit);
        return;
      }
      if(group.y>=2u){
        // A falling tip, the same tip torn in half, and a submerged one.
        var lip=e;
        lip.origin.y=0.045;
        var p=seed(lip,lane);
        let gap=clearance(p.p,lip,0.0);
        if(group.y==3u && lane%16u>=8u){ p.p.z+=0.12; }
        share(lane,p.p,select(gap,-0.03,group.y==4u));
        var connected=0.0;
        if(lane<${trianglesPerPatch}u){
          let face=triangle(lane,h,0.196/15.0*scale,false);
          connected=select(0.0,1.0,face.x!=face.y && all(face<vec3u(128u)));
        }
        p.p.y=-lip.origin.y-0.002;
        p.v=vec3f(carry,-1.0,0.0);
        let splash=land(p,lip,0.0,lane);
        let again=land(splash,lip,dt,lane);
        probe[group.y*128u+lane]=vec4f(connected,splash.v.y,splash.hit,length(again.v-splash.v));
        return;
      }
      var q = step(seed(e,lane),0.0,lane,scale);
      var errors = vec2f(0);
      for(var i=lane;i<384u;i+=128u) {
        if(atomicLoad(&owner[i])!=0u) {
          let divergence = divergenceAt(i);
          let residual = divergence+6.0*pressure[i]
              -pressure[i-1u]-pressure[i+1u]-pressure[i-8u]-pressure[i+8u]
              -pressure[i-48u]-pressure[i+48u];
          errors += abs(vec2f(divergence,residual));
        }
      }
      workgroupBarrier();
      var peak = q.p.y;
      for(var j=1;j<i32(ceil(21.0*scale));j++){
        q = step(q,carry*dt*f32(j),lane,scale);
        peak = max(peak,q.p.y);
      }
      probe[group.y*128u+lane] = vec4f(errors,peak,q.p.y);
    }`
  const rows = await readComputeRows(page, code, 10, { entryPoint: 'check', binding: 7, groups: 1 })
  const small = checkPatch(rows[0])
  const large = checkPatch(rows[1])
  assert(small > 0.05 && small < 0.14 && large > 1.8 * small && large < 0.38)
  const faces = rows.slice(2, 5).map((row) => {
    let count = 0
    for (let i = 0; i < row.length; i += 4) {
      count += row[i]
      assert(row[i + 1] > 0 && row[i + 1] < 1 && row[i + 2] === 1 && row[i + 3] === 0)
    }
    return count
  })
  assert.deepEqual(faces, [trianglesPerPatch, trianglesPerPatch - 8, 0])
  checkCollision(rows[5], rows[6], rows[7])
  // Same seed, seam speed and water depth. Only the curling rows should
  // travel substantially farther in the direction of the rising face.
  const meanTip = (row) => {
    let x = 0
    for (let i = 0; i < 128; i++) if (i % 64 >= 32) x += row[4 * i + 2]
    return x / 64
  }
  const tips = [rows[9], rows[8], rows[6]].map(meanTip)
  console.log('WebGPU collision tip positions in metres', tips)
  assert(tips[0] + 0.01 < tips[1] && tips[1] + 0.01 < tips[2])
  console.log('WebGPU connected, split and submerged lip triangles', faces)
}

function checkPatch(row) {
  assert(row.every(Number.isFinite))
  let before = 0,
    after = 0,
    peak = 0,
    landed = 0
  for (let i = 0; i < row.length; i += 4) {
    before += row[i]
    after += row[i + 1]
    peak = Math.max(peak, row[i + 2])
    if (row[i + 3] < 0) landed++
  }
  assert(before > 0.01 && after < 0.15 * before)
  assert(landed > 110)
  console.log('WebGPU breaker, residual fraction and peak metres', after / before, peak)
  return peak
}

function checkCollision(flight, skin, draining) {
  assert([flight, skin, draining].every((row) => row.every(Number.isFinite)))
  let peak = 0,
    submerged = 0,
    resurfaced = 0,
    connected = 0,
    lifted = 0
  for (let i = 0; i < flight.length; i += 4) {
    assert(i < 256 ? flight[i] > 0 : flight[i] < 0)
    peak = Math.max(peak, flight[i + 1])
    if (flight[i + 2] < 0) submerged++
    if (flight[i + 3] === 3) resurfaced++
    connected += skin[i]
    if (skin[i + 1] > 0.025) lifted++
  }
  const remaining = draining.reduce((sum, x, i) => (i % 4 === 0 ? sum + x : sum), 0)
  console.log('WebGPU opposing sheets', { peak, submerged, resurfaced, connected, lifted, remaining })
  assert(peak > 0.04 && peak < 0.12)
  assert(lifted > 32 && lifted < 100 && connected > 90)
  assert(remaining > 0 && remaining < connected - 10)
  assert(submerged > 80 && resurfaced > 20)
}
