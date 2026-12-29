// Run the actual two GLSL guards through the island compiler. Start with a
// quiet, wet sample, then independently restore each source of surface work.
// This checks material decisions without reading any rendered frames.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { readProfiles } from './gpu-profile.mjs'

export async function checkAdaptiveWater(page) {
  const source = (name) => readFile(new URL('../src/' + name + '.js', import.meta.url), 'utf8')
  const clear = (await source('water')).match(/bool clearColumn=([^;]+);/)[1]
  const stationary = (await source('wavelets')).match(/if\((adaptiveWater && !emit[^{}]+)\)\s*\{/)[1]
  const shader = `#version 450
    layout(local_size_x=64) in;
    layout(set=0,binding=0,std430) buffer Profile { vec4 samples[]; };
    void main(){
      int i=int(gl_GlobalInvocationID.x);
      bool adaptiveWater=i!=1,emit=i==2;
      const float unit=1./320000.;
      float h=i==3?unit:0.,previous=i==4?-unit:0.;
      // Include one diagonal neighbour and the smallest wet/rock change.
      vec2 curvature=vec2(i==5?unit/6.:0.,i==27?-unit/6.:0.);
      float area=i==6?1.:0.;
      bool quiet=${stationary};
      float column=i==7?.129:.13, thickness=i==8?.299:.30, edge=i==9?.279:.28;
      vec2 bankProfile=vec2(i==10?.039:.04,0.);
      float channel=i==11?unit:0.,excitation=i==12?.0011:.001;
      vec2 history=vec2(0.,i==13?unit:0.);
      vec2 localSolved=vec2(i==14?unit:0.,i==15?unit:0.);
      vec2 localRaft=vec2(i==16?unit:0.,i==17?unit:0.);
      float breaking=i==18?unit:0.,collision=i==19?unit:0.;
      float cap=i==20?unit:0.,stirred=i==21?unit:0.,rings=i==22?unit:0.;
      float foldStrength=i==23?unit:0.;
      vec3 scatter=vec3(0.,0.,i==24?.0011:.001);
      vec2 lipPacking=vec2(i==25?unit:0.,i==26?unit:0.);
      bool openWater=${clear};
      samples[i]=vec4(float(quiet),float(openWater),0.,0.);
    }`
  const [row] = await readProfiles(page, shader, 1)
  for (let i = 0; i <= 27; i++) {
    assert.equal(row[4 * i], Number(i === 0 || (i >= 7 && i < 27)), 'wave guard ' + i)
    assert.equal(row[4 * i + 1], Number(i === 0 || (i >= 2 && i <= 6) || i === 27), 'foam guard ' + i)
  }
  console.log('WebGPU passed 28 stationary wave and clear water cases')
}
