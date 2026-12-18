import assert from 'node:assert/strict'
import { readProfiles } from './gpu-profile.mjs'
import { refractionGLSL } from '../src/refraction.js'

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
    void main(){
      ivec2 p=ivec2(gl_GlobalInvocationID.xy);
      float z=bedDepth(p);
      samples[p.y*128+p.x]=vec4(bedLight(p,z,vec3(1.)),z);
    }`
  const rows = await readProfiles(page, shader, 10)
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
