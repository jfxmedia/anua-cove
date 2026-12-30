// Run the actual two GLSL guards through the island compiler. Start with a
// quiet, wet sample, then independently restore each source of surface work.
// This checks material decisions without reading any rendered frames.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { splashFootprintGLSL, sprayLightGLSL } from '../src/spray-light.js'
import { readProfiles } from './gpu-profile.mjs'

export async function checkAdaptiveWater(page) {
  const source = (name) => readFile(new URL('../src/' + name + '.js', import.meta.url), 'utf8')
  const water = await source('water')
  const clear = water.match(/bool clearColumn=([^;]+);/)[1]
  const swash = water.match(/bool clearSwash=([^;]+);/)[1]
  const stationary = (await source('wavelets')).match(/if\((adaptiveWater && !emit[^{}]+)\)\s*\{/)[1]
  const shader = `#version 450
    ${splashFootprintGLSL}
    ${sprayLightGLSL}
    layout(local_size_x=64) in;
    layout(set=0,binding=0,std430) buffer Profile { vec4 samples[]; };
    void main(){
      int i=int(gl_GlobalInvocationID.x);
      // Exercise the real droplet filter on a 75% portrait render
      // at the opposite bank and the same launch just above the pool.
      if(i>=28){
        float r=i==28?.0016:.0058;
        float range=i==30?.8:7.5;
        vec3 footprint=splashFootprint(r,360.*r*1.25/range,.5,range);
        vec3 cover=i==31?vec3(0.):vec3(.81,.0,.0);
        samples[i]=vec4(footprint,sprayFill(cover,vec3(0.,1.,0.)).g);
        return;
      }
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
  const [small, large, close, open] = [28, 29, 30, 31].map(i => row.slice(i * 4, i * 4 + 4))
  assert(small[0] > 1.8 && small[2] > .15 && small[2] < large[2])
  assert(large[0] < 3.5 && large[2] < .8 && close[0] > large[0] && close[2] === 1)
  assert(large[3] > .2 && large[3] < .48 && open[3] === 1)
  console.log('WebGPU passed spray coverage and canopy light checks')
  console.log('WebGPU passed 28 stationary wave and clear water cases')

  // Two ways to drain the older mask: an intact sheet, or a fully
  // replacing film with no air. Disturb each input by one small amount.
  // The swash predicate is independent of the adaptive-water setting.
  const [drain] = await readProfiles(page, `#version 450
    layout(local_size_x=64) in;
    layout(set=0,binding=0,std430) buffer Profile { vec4 samples[]; };
    void main(){
      int i=int(gl_GlobalInvocationID.x);
      const float e=1./320000.;
      float beachFlow=i==1?1.-e:1.,channel=i==2?e:0.;
      float column=i==3?.064-e:.064;
      vec2 bankProfile=vec2(i==4?.04-e:.04,0.);
      vec2 history=vec2(0.,i==5?e:0.);
      vec2 localSolved=vec2(i==6?e:0.,0.);
      vec2 localRaft=vec2(i==7?e:0.,i==8?e:0.);
      float stirred=i==9?e:0.,foldStrength=i==10?e:0.;
      float lip=i==11?e:(i==12?-e:0.);
      vec3 scatter=vec3(0.,0.,i==13?.001+e:.001);
      float excitation=i==14?.001+e:.001;
      float intact=i==15?1.-e:1.,live=0.,lipContact=0.,waterDepth=.3,foamAmount=0.;
      localSolved.y=i==16?e:0.;
      bool sheet=${swash};
      intact=0.;localSolved.y=.6;
      live=i==17?1.-e:1.;lipContact=i==18?1.-e:1.;
      waterDepth=i==19?.25+e:.25;foamAmount=i==20?0.:1.;
      bool film=${swash};
      samples[i]=vec4(float(sheet),float(film),0.,0.);
    }`, 1)
  for (let i = 0; i <= 20; i++) {
    assert.equal(drain[4*i], Number(i === 0 || i >= 17), 'intact clear swash ' + i)
    assert.equal(drain[4*i+1], Number(i === 0 || i === 15 || i === 16), 'replacing clear film ' + i)
  }
  console.log('WebGPU passed 42 drained-swash branch checks')
}
