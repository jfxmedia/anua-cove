import assert from 'node:assert/strict'
import { breakerShader, trianglesPerPatch, verticesPerPatch } from '../gpu/breaker-kernel.js'
import { readComputeRows } from './gpu-profile.mjs'

// Run the production collision solve on two wet banks. Each probe row
// has room for 128 values, including all 120 faces of the two skins.
export async function checkBreakers(page) {
  const code =
    breakerShader +
    `
    @group(0) @binding(5) var<storage,read_write> probe: array<vec4f>;
    @compute @workgroup_size(${verticesPerPatch})
    fn check(@builtin(local_invocation_index) lane: u32, @builtin(workgroup_id) group: vec3u) {
      let row = group.y;
      let index = row*128u+lane;
      var e = Patch(vec4f(0,0,1,sqrt(2.0*.36*.30)+.9*.28),vec4f(1,0,.9,7231),
                    vec4f(0,0,0,.03),vec4f(0,0,0,.05),vec4f(.36,.30,0,.28));
      if(row==4u){e.axis.z=0.0;}
      if(row==5u){e.axis.z=-.9;}
      if(row==9u){
        // Both banks travel landward. The falling front overtakes a slower
        // wet toe on the finest 20 mm grid, in a frame moving at .36 m/s.
        e.origin.z=.5;
        e.origin.w=.56;
        e.clock.w=.36;
        e.flow=vec4f(.62,-.10,0,0);
        var spill=incoming(e,lane);
        let start=spill.p.y;
        var apex=0.;
        for(var j=0;j<10;j++){
          spill=step(spill,f32(j)*dt*e.clock.w,lane,e.origin.z);
          spill=collide(spill,e,f32(j+1)*dt,lane);
          apex=max(apex,spill.p.y);
        }
        probe[index]=vec4f(start,apex,spill.p.x,spill.hit);
        return;
      }
      var q = incoming(e,lane);
      if(row>=6u){
        // A split across the middle must cut both strips on both banks.
        if(row==7u && lane%16u>=8u){ q.p.z+=.12; }
        share(lane,q.p,select(q.p.y,-.03,row==8u));
        for(var f=lane;f<facesPerPatch;f+=vertices){
          let tri=triangle(f,.21/15.0);
          let valid = all(tri<vec3u(vertices)) && all(tri/vec3u(48u)==vec3u(tri.x/48u));
          probe[row*128u+f]=vec4f(select(0.,1.,tri.x!=tri.y),select(0.,1.,valid),0,0);
        }
        return;
      }
      let start=q.v.x;
      var peak=q.p.y;
      var trough=0.0;
      for(var j=0;j<22;j++){
        q=step(q,f32(j)*dt*e.clock.w,lane,1.0);
        if(row==0u){
          var errors = vec2f(0);
          for(var i=lane;i<384u;i+=vertices) {
            if(atomicLoad(&owner[i])!=0u) {
              let d = divergenceAt(i);
              let residual = d+6.0*pressure[i]
                  -pressure[i-1u]-pressure[i+1u]-pressure[i-8u]-pressure[i+8u]
                  -pressure[i-48u]-pressure[i+48u];
              errors += abs(vec2f(d,residual));
            }
          }
          // A rear vertex that never reaches the moving seam cannot
          // turn upward simply because a fixed delay has elapsed.
          q.p.x=select(-.1,.1,lane>=48u);
          q.v.y=0.;
          q=collide(q,e,.14,lane);
          probe[index]=vec4f(errors,q.hit,q.v.y);
          return;
        }
        q=collide(q,e,f32(j+1)*dt,lane);
        peak=max(peak,q.p.y);
        trough=min(trough,q.p.y);
        if(((row==2u || row>=4u) && j==6) || (row==3u && j==13)){
          share(lane,q.p,q.p.y);
          var connected=0.0;
          for(var f=lane;f<facesPerPatch;f+=vertices){
            let face=triangle(f,.21/15.0);
            connected+=select(0.0,1.0,face.x!=face.y);
          }
          probe[index]=vec4f(connected,q.p.y,q.p.x,q.hit);
          return;
        }
      }
      probe[index]=vec4f(start,peak,trough,q.hit);
    }`
  const rows = await readComputeRows(page, code, 10, { entryPoint: 'check', binding: 5, groups: 1 })
  assert(rows.every((row) => row.every(Number.isFinite)))
  const [pressure, flight, skin, draining, still, reversed] = rows
  let before = 0,
    after = 0,
    peak = 0,
    submerged = 0,
    resurfaced = 0,
    connected = 0,
    lifted = 0,
    remaining = 0
  for (let v = 0; v < verticesPerPatch; v++) {
    const i = v * 4
    before += pressure[i]
    after += pressure[i + 1]
    assert.equal(pressure[i + 2], 0)
    assert.equal(pressure[i + 3], 0)
    assert(v < verticesPerPatch / 2 ? flight[i] > 0 : flight[i] < 0)
    peak = Math.max(peak, flight[i + 1])
    if (flight[i + 2] < 0) submerged++
    if (flight[i + 3] === 3) resurfaced++
    connected += skin[i]
    if (skin[i + 1] > 0.025) lifted++
    remaining += draining[i]
  }
  const counts = rows.slice(6, 9).map((row) => {
    let count = 0
    for (let f = 0; f < trianglesPerPatch; f++) {
      assert.equal(row[4 * f + 1], 1)
      count += row[4 * f]
    }
    return count
  })
  const spill = rows[9]
  let drop = 0, crest = 0, overtook = 0
  for (let i = 0; i < verticesPerPatch / 2; i++) {
    const high = i * 4, low = high + 2 * verticesPerPatch
    drop += (spill[high] - spill[low]) / (verticesPerPatch / 2)
    crest = Math.max(crest, spill[high + 1])
    if (spill[high + 3] > 0 && spill[high + 2] > 0.36 * 10 / 90) overtook++
  }
  console.log('WebGPU advancing spill', { drop, crest, overtook })
  assert(drop > 0.005 && crest > 0.01 && crest < 0.05 && overtook > 5)
  const travel = [reversed, still, skin].map((row) => {
    let x = 0
    for (let v = 0; v < verticesPerPatch; v++) if (v % 48 >= 32) x += row[4 * v + 2]
    return x / 32
  })
  console.log('WebGPU opposing sheets', {
    residual: after / before, peak, submerged, resurfaced, connected, lifted, remaining, counts, travel,
  })
  assert(before > 0.01 && after < 0.15 * before)
  assert.deepEqual(counts, [trianglesPerPatch, trianglesPerPatch - 8, 0])
  assert(peak > 0.025 && peak < 0.12)
  assert(lifted > 10 && lifted < 65 && connected > 75)
  assert(remaining > 0 && remaining < connected - 5)
  assert(submerged > 25 && resurfaced > 8)
  assert(travel[0] + 0.01 < travel[1] && travel[1] + 0.01 < travel[2])
}
