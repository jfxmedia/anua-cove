import { streamAirGLSL } from '../src/stream-air.js'
import assert from 'node:assert/strict'
import { streamLensGLSL, riverBedGLSL } from '../src/upper-optics.js'
import { rapidHeaveGLSL, stageDrop, stageSpeed, upperStageGLSL } from '../src/upper-grade.js'
import { mossHabitatGLSL } from '../src/falls-moss.js'
import { smooth } from '../src/coast.js'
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
      // A sloping receiver sampled from each side of a texel edge.
      if(gl_GlobalInvocationID.y==13){
        vec2 d=floor(uv*size-.5)+.5-vec2(72.,64.);
        float z=2.24+dot(d,vec2(.004,.003));
        return z+vec4(.003,.007,.004,0.);
      }
      bool bank=gl_GlobalInvocationID.y==1 && (uv.x>.57 || gl_GlobalInvocationID.x>=64);
      return vec4(2.24,2.24,bank?1.6:2.24,2.24);
    }
    #define textureGather neighbors
    ${upperStageGLSL}
    ${rapidHeaveGLSL}
    ${streamLensGLSL}
    ${riverBedGLSL}
    ${mossHabitatGLSL}
    void main(){
      int x=int(gl_GlobalInvocationID.x), row=int(gl_GlobalInvocationID.y);
      float t=float(x)*.012;
      if(row==12){
        float f=float(x)/127.;
        samples[128*row+x]=vec4(
          riverFroth(0.,1.5,f-.5,.002),
          riverFroth(f,1.5,-.23,.002),
          riverFroth(f,1.5,.14,.002),
          riverFroth(f,1.5,f-.5,.04));
        return;
      }
      if(row==13){
        vec2 hit;
        float travel=.38;
        vec3 start=vec3((float(x)-63.5)*.0008,.016,-2.);
        float confidence=riverHit(start,vec3(.8,0.,-.6),2.,.003,travel,hit);
        samples[128*row+x]=vec4(confidence,travel,start.xy);
        return;
      }
      if(row==10){
        // Sweep the same fractured face from a clear rock window to a
        // dense mat. A jet core or a submerged face stays clear throughout.
        float f=float(x)/127.;
        vec3 p=vec3(.47,.99,-.67);
        samples[128*row+x]=vec4(
          mossCover(p,-.14,0.,.36,-.99,.18,f,.5),
          mossCover(p,-.14,1.,.36,-.99,.18,f,.5),
          mossCover(vec3(.47,-.05,-.67),-.14,0.,.36,.05,.18,f,.5),
          mossCover(p,-.14,0.,.36,-.99,.95,f,.5));
        return;
      }
      if(row==11){
        float wet=float(x)/127.;
        samples[128*row+x]=vec4(mossColor(.6,.75,wet),mossColor(.6,.1,wet).g);
        return;
      }
      if(row==9){
        // One quarter second upstream, then the same parcel at the
        // downstream station. Sweep stage from a dry spell to full flow.
        float f=float(x)/127.;
        float supply=.16+.84*f;
        float drop=upperDrop(2.65-.19*f,supply);
        float ratio=upperSpeed(.09+.32*f,drop,supply);
        samples[128*row+x]=vec4(drop,ratio,rapidHeave(4.25,1.,t),rapidHeave(4.,1.,t+.25));
        return;
      }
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
  const rows = await readProfiles(page, shader, 14)
  const gravel = rows.pop(), foam = rows.pop()
  let crossed = false
  for (let i = 0; i < 128; i++) {
    const [idle, thin, dense, far] = foam.slice(4 * i, 4 * i + 4)
    assert.equal(idle, 0)
    assert(thin <= dense && dense <= 1 && thin >= 0)
    if (i === 40) assert(dense > thin * 3)
    if (i) assert(thin >= foam[4 * i - 3] && dense >= foam[4 * i - 2])
    assert(Math.abs(far - Math.min(1, i * 1.5 / 127) * .86) < 1e-6)
    const [confidence, distance, x, y] = gravel.slice(4 * i, 4 * i + 4)
    const pilotX = 64 * (x + .8 * .38) / 2.228
    const pilotY = 64 * y / 2.228
    const expected = (.24 + .004 * (pilotX - 8) + .003 * pilotY) / .6
    if (pilotX < 8) crossed = true
    if (i === 127) assert(crossed && pilotX > 9)
    assert(confidence > .99 && Math.abs(distance - expected) < .000002)
  }
  const pigment = rows.pop(), habitat = rows.pop()
  let shadeGain = 0
  for (let i = 0; i < habitat.length; i += 4) {
    const [ledge, jet, below, open] = habitat.slice(i, i + 4)
    assert.equal(jet + below, 0)
    assert(ledge >= open && ledge <= 1)
    shadeGain += ledge - open
    const [r, g, b, stem] = pigment.slice(i, i + 4)
    assert(g > r && r > b && b > 0 && g > stem)
    if (i) assert(g < pigment[i - 3])
  }
  assert.equal(habitat[0], 0)
  // The slight overhang still limits the densest patch.
  assert(Math.abs(habitat.at(-4) - smooth(-.68, -.12, -.14)) < 1e-6)
  assert(shadeGain > 0)
  console.log('Waterfall moss shelter, scour and wet leaf contrast passed')
  const stage = rows.pop()
  let amplitude = 0
  for (let i = 0; i < 128; i++) {
    const f = i / 127, supply = .16 + .84 * f
    const drop = stageDrop(2.65 - .19 * f, supply)
    const [fall, speed, up, down] = stage.slice(4 * i, 4 * i + 4)
    assert(Math.abs(fall - drop) < .000001)
    assert(Math.abs(speed - stageSpeed(.09 + .32 * f, drop, supply)) < .000005)
    assert(Math.abs(up - down) < .000002)
    amplitude = Math.max(amplitude, Math.abs(up))
  }
  assert(amplitude > .01)
  const focus = []
  for (const [j, row] of rows.entries()) {
    for (let i = 0; i < row.length; i += 4) {
      const [confidence, path, hit, contrast] = row.slice(i, i + 4)
      assert.equal(confidence, j === 1 || j === 2 ? 0 : 1)
      const expectedPath = j === 1 && i >= 64 * 4 ? .38 : .4
      assert(Math.abs(path - expectedPath) < 1e-5)
      assert(Math.abs(hit - (.5 + .4 * expectedPath / (2 + .6 * expectedPath))) < 1e-5)
      if (j >= 3) assert(contrast === 0)
      else if (!j) focus.push(contrast)
    }
  }
  assert(Math.min(...focus) < -.1 && Math.max(...focus) > .1)
  console.log('Creek stage, crest travel, refraction, occlusion and moving sun caustics passed')
}

// The lower channel gets air from the spring solver and wake. Sweep
// the two independent sources separately from slope and film variation.
export async function checkStreamAir(page) {
  const [sources, motion] = await readProfiles(page, `#version 450
    layout(local_size_x=64) in;
    layout(set=0,binding=0,std430) buffer Profile { vec4 samples[]; };
    ${streamAirGLSL}
    void main(){
      uint i=gl_GlobalInvocationID.x;
      float f=float(i)/127.;
      if(gl_GlobalInvocationID.y==0)
        samples[i]=vec4(streamAir(0.,1.,0.,.12,f,1.,1.),
                        streamAir(1.,1.,1.,.001,f,1.,1.),
                        streamAir(f,.6,0.,.12,.68,.56,.22),
                        streamAir(0.,0.,f,.12,.68,.56,.22));
      else
        samples[128+i]=vec4(streamAir(.52,f,0.,.12,.59,.5,0.),
                            streamAir(.52,.7,0.,.12,f,.5,.2),
                            streamAir(.52,.7,0.,.12,.5,f,.2),
                            streamAir(f,f,f,.12,1.,1.,1.));
    }`, 2)
  for (let i = 0; i < sources.length; i += 4) {
    assert.equal(sources[i], 0)
    assert.equal(sources[i + 1], 0)
    for (const lane of [2, 3, 4, 5, 6, 7]) {
      const row = lane < 4 ? sources : motion
      const j = i + lane % 4
      assert(row[j] >= 0 && row[j] <= .900001)
      if (i) assert(row[j] >= row[j - 4] - 1e-6)
      if (!i) assert(row[j + 508] - row[j] > .12)
    }
  }
  console.log('Freshwater air: no dry or unforced film; wake, rollers, churn and drifting clumps passed')
}
