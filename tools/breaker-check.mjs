import assert from 'node:assert/strict'
import { breakerShader } from '../gpu/breaker-kernel.js'
import { readComputeRows } from './gpu-profile.mjs'

// Exercise the shipped transfer and pressure solve on small and tall lips.
// Read back only in this offline check. Each lane covers three cells.
export async function checkBreakers(page) {
  const code =
    breakerShader +
    `
    @group(0) @binding(6) var<storage,read_write> probe: array<vec4f>;
    @compute @workgroup_size(128)
    fn check(@builtin(local_invocation_index) lane: u32, @builtin(workgroup_id) group: vec3u) {
      let h = select(0.071,0.2,group.y==1u);
      let scale = spread(h);
      let e = Patch(vec4f(0,0,0,h),vec4f(1,0,0.9,7231),vec4f(0),vec4f(0));
      var q = step(seed(e,lane),0.0,lane,scale);
      var errors = vec2f(0);
      for(var i=lane;i<384u;i+=128u) {
        if(atomicLoad(&wet[i])!=0u) {
          let residual = divergence[i]+6.0*pressure[i]
              -pressure[i-1u]-pressure[i+1u]-pressure[i-8u]-pressure[i+8u]
              -pressure[i-48u]-pressure[i+48u];
          errors += abs(vec2f(divergence[i],residual));
        }
      }
      workgroupBarrier();
      var peak = q.p.y;
      for(var j=1;j<i32(ceil(21.0*scale));j++){
        q = step(q,0.61*sqrt(19.62*h)*dt*f32(j),lane,scale);
        peak = max(peak,q.p.y);
      }
      probe[group.y*128u+lane] = vec4f(errors,peak,q.p.y);
    }`
  const rows = await readComputeRows(page, code, 2, { entryPoint: 'check', binding: 6, groups: 1 })
  const small = checkPatch(rows[0])
  const large = checkPatch(rows[1])
  assert(small > 0.05 && small < 0.14 && large > 1.8 * small && large < 0.38)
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
