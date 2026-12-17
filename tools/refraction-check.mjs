import assert from 'node:assert/strict'
import { readProfiles } from './gpu-profile.mjs'
import { refractionGLSL } from '../src/refraction.js'

// Sweep a foreground edge past a 64 px refraction. A tilted underwater
// plane has a known crossing in reciprocal depth at s = 0.5 / 0.8.
export async function checkRefraction(page) {
  const shader = `#version 450
    layout(local_size_x=64) in;
    layout(set=0,binding=0,std430) buffer Profile { vec4 samples[]; };
    float distanceToEye(vec2 uv){
      float s=(uv.x-.25)*16.;
      float edge=(float(gl_GlobalInvocationID.x)+.5)/64.;
      uint k=gl_GlobalInvocationID.y;
      if(k==1)return 1./(.25+.15*s);
      if(k==2 && s>=edge)return 1.;
      if(k==3 && abs(s-.5)<.04)return 1.;
      return 4.;
    }
    ${refractionGLSL}
    void main(){
      uint i=gl_GlobalInvocationID.x;
      vec2 uv=vec2(.25,.5),offset=vec2(.0625,0.),behind;
      float wet;
      float z=refractionDepth(uv,offset,64.,2.,2.,-.5,.6,vec2(.3,0.),behind,wet);
      float room=(float(i)+.5)/1024.;
      float scale=bendScale(vec2(1.-room,.5),offset,vec2(1024.),.4,1.);
      if(gl_GlobalInvocationID.y==4u){
        vec2 ray=vec2(float(i)/512.,0.),delta=vec2(-.05,0.);
        float camera=travelerBend(ray,delta,vec4(-.04),vec4(.04));
        float hidden=travelerBend(ray,delta,vec4(1.),vec4(-1.));
        samples[512u+i]=vec4(camera,hidden,ray.x+camera*delta.x,ray.x);
        return;
      }
      samples[128*gl_GlobalInvocationID.y+i]=vec4((behind.x-uv.x)*16.,z,wet,64.*scale);
    }`
  const [open, shelf, edge, thin, body] = await readProfiles(page, shader, 5)
  assert.equal(body[0], 0)
  assert.equal(body[127 * 4], 1)
  assert.equal(open[0], 1)
  assert(Math.abs(shelf[0] - 0.625) < 1e-5)
  assert(thin[0] < 0.5 && thin[1] === 4)
  for (let i = 0; i < 128; i++) {
    const [amount, hidden, lookup, start] = body.slice(4 * i, 4 * i + 4)
    assert.equal(hidden, 1)
    if (start <= 0.04) assert.equal(amount, 0)
    else assert(lookup > 0.04)
    if (i) assert(lookup > body[4 * i - 2])
    const [s, depth, wet, shift] = edge.slice(4 * i, 4 * i + 4)
    assert(s >= 0 && s * 64 < i + 0.5 && depth === 4 && wet > 0)
    assert(shift >= 0 && shift <= i / 3 + 0.001)
    if (i) {
      assert(Math.abs(s - edge[4 * i - 4]) < 0.03)
      assert(Math.abs(shift - edge[4 * i - 1]) < 0.34)
    }
  }
  console.log('WebGPU refraction verified across a shelf, moving edge, thin post and viewport border')
}
