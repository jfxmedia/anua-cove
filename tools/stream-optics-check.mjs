import assert from 'node:assert/strict'
import { streamLensGLSL, riverBedGLSL } from '../src/upper-optics.js'
import { readProfiles } from './gpu-profile.mjs'

// Exercise the same optical functions on known depths. Two exposed
// obstacles sit respectively at the hit and halfway along the sightline.
export async function checkStreamOptics(page) {
  const shader = `#version 450
    layout(local_size_x=64) in;
    layout(set=0,binding=0,std430) buffer Profile { vec4 samples[]; };
    const vec2 size=vec2(128.);
    const mat4 projectionMatrix=mat4(1.,0.,0.,0.,0.,1.,0.,0.,0.,0.,1.,-1.,0.,0.,0.,0.);
    const int depth=0;
    float bedDepth(ivec2 p){
      return gl_GlobalInvocationID.y==2 && p.x<70 ? 1.5 : 2.24;
    }
    float eyeDistance(float d){return d;}
    vec4 neighbors(int tex,vec2 uv,int component){
      return vec4(2.24,2.24,gl_GlobalInvocationID.y==1?1.6:2.24,2.24);
    }
    #define textureGather neighbors
    ${streamLensGLSL}
    ${riverBedGLSL}
    void main(){
      int x=int(gl_GlobalInvocationID.x), row=int(gl_GlobalInvocationID.y);
      float t=float(x)*.012;
      vec2 hit;
      float travel=.38;
      float confidence=riverHit(vec3(0.,0.,-2.),vec3(.8,0.,-.6),2.,.003,travel,hit);
      vec2 slope;
      vec3 curve;
      riverLens(vec2(2.7,3.1),vec2(.1),vec2(-.02),.21,t,.003,.78,slope,curve);
      float contrast=riverFocus(curve,.068,.003);
      float beam=riverBeam(row==3?-.5:.7,row==4?0.:1.,row==5?0.:1.,
        row==6?0.:.2,row==7?-.1:.24,row==8?.8:0.,.003);
      samples[128*row+x]=vec4(confidence,travel,hit.x,contrast*beam);
    }`
  const rows = await readProfiles(page, shader, 9)
  const focus = []
  for (const [j, row] of rows.entries()) {
    for (let i = 0; i < row.length; i += 4) {
      const [confidence, path, hit, contrast] = row.slice(i, i + 4)
      assert.equal(confidence, j === 1 || j === 2 ? 0 : 1)
      assert(Math.abs(path - .4) < 1e-5)
      assert(Math.abs(hit - (.5 + .16 / 2.24)) < 1e-5)
      if (j >= 3) assert(contrast === 0)
      else if (!j) focus.push(contrast)
    }
  }
  assert(Math.min(...focus) < -.1 && Math.max(...focus) > .1)
  console.log('Creek refraction, occlusion and moving sun caustics passed')
}
