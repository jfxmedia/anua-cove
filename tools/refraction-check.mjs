import assert from 'node:assert/strict'
import { readProfiles } from './gpu-profile.mjs'
import { poolVisibilityGLSL, refractionGLSL } from '../src/refraction.js'

// Give each scene texel a unique colour. The sloping bed, cut bank, post
// and moving silhouette must all preserve that ID and its lighting ray.
export async function checkRefraction(page) {
  const shader = `#version 450
    layout(local_size_x=64) in;
    layout(set=0,binding=0,std430) buffer Profile { vec4 samples[]; };
    const vec2 size=vec2(128.,10.),clip=vec2(1.,101.);
    const int depth=0,under=1;
    vec4 probe(int source,ivec2 p,int level){
      if(source==under)return vec4(float(p.y*128+p.x));
      bool nearEdge=(p.y==1 && p.x<64) || (p.y==2 && p.x==64)
        || (p.y>=3 && abs(p.x-20*(p.y-3))<9);
      return vec4(nearEdge ? 0. : .5+float(p.x)/512.);
    }
    #define texelFetch probe
    vec3 localLight(vec4 surface,vec2 uv,float z,vec3 sunlight){
      return vec3(surface.x,uv*size);
    }
    ${refractionGLSL}
    ${poolVisibilityGLSL}
    void main(){
      ivec2 p=ivec2(gl_GlobalInvocationID.xy);
      if(p.y==12){
        vec3 eye=normalize(vec3(0.,1.,.8));
        vec3 n=normalize(vec3(0.,1.,float(p.x)/127.-.5));
        vec3 ray=refract(-eye,n,1./1.333);
        vec3 calm=refract(-eye,vec3(0.,1.,0.),1./1.333);
        samples[1536+p.x]=vec4(poolShift(eye,ray,calm,.47),poolShift(eye,ray,calm,0.));
        return;
      }
      if(p.y==11){
        // Clear bed, foreground at the midpoint, one foreground texel,
        // and a near-contact where even a small step is unsafe.
        float travel=float(p.x)*.24/127.;
        samples[1408+p.x]=vec4(poolVisibility(.4,2.,travel,1.99,2.01,2.),
          poolVisibility(.4,2.,travel,1.99,2.01,1.5),
          poolVisibility(.4,2.,travel,1.55,2.01,2.),
          poolVisibility(.04,2.,travel,1.98,1.99,2.));
        return;
      }
      if(p.y==10){
        float d=float(p.x-16)*.005;
        samples[1280+p.x]=vec4(coastalBedConfidence(d,.16,.06,.85),
          coastalBedConfidence(d,.16,.3,.85),coastalBedConfidence(d,.16,.06,2.8),
          coastalBedConfidence(d,.16,.06,1.9));
        return;
      }
      float z=bedDepth(p);
      samples[p.y*128+p.x]=vec4(bedLight(p,z,vec3(1.)),z);
    }`
  const rows = await readProfiles(page, shader, 13)
  // Independent angle-space Snell reference. Across the same 47 cm
  // column, the bend must be monotone and disappear at dry contact.
  const travel = rows.pop()
  const eye = Math.atan(.8)
  const through = angle => Math.asin(Math.sin(angle) / 1.333)
  const along = Math.tan(through(eye))
  const calm = .47 * (.8 - along)
  for (let i = 0; i < 128; i++) {
    const tilt = Math.atan(i / 127 - .5)
    const bend = .47 * (along - Math.tan(tilt + through(eye - tilt)))
    const expected = .07 * calm / Math.hypot(.07, calm) + .17 * bend / Math.hypot(.17, bend)
    const [x, z, dryX, dryZ] = travel.slice(4 * i, 4 * i + 4)
    assert(x === 0 && dryX === 0 && dryZ === 0)
    assert(Math.abs(z - expected) < .00001)
    if (i) assert(z < travel[4 * i - 3])
  }
  assert(travel[1] - travel[509] > .16)
  const lens = rows.pop()
  for (let x = 0; x < 128; x++)
    assert.deepEqual([...lens.slice(4 * x, 4 * x + 4)], [1, 0, 0, 0])
  const wet = rows.pop()
  for (let x = 0; x < 128; x++) {
    const [near, otherLevel, distant, fade] = wet.slice(4 * x, 4 * x + 4)
    assert.equal(otherLevel, 0)
    assert.equal(distant, 0)
    if (x <= 16 || x >= 105) assert.equal(near, 0)
    if (x >= 27 && x <= 58) assert.equal(near, 1)
    assert(fade >= 0 && fade <= near && near <= 1)
    if (near > 0) assert(fade < near)
  }
  for (const [y, row] of rows.entries()) {
    for (let x = 0; x < 128; x++) {
      const [id, u, v, z] = row.slice(4 * x, 4 * x + 4)
      const foreground = (y === 1 && x < 64) || (y === 2 && x === 64) || (y >= 3 && Math.abs(x - 20 * (y - 3)) < 9)
      const expected = foreground ? 1 : 101 / (101 - 100 * (0.5 + x / 512))
      assert.equal(id, 128 * y + x)
      assert.equal(u, x + 0.5)
      assert.equal(v, y + 0.5)
      assert(Math.abs(z - expected) < 1e-5)
    }
  }
  console.log('WebGPU water preserved scene pixels across the slope, bank, post and silhouette')
}
