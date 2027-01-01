// Run the actual two GLSL guards through the island compiler. Start with a
// quiet, wet sample, then independently restore each source of surface work.
// This checks material decisions without reading any rendered frames.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { splashFootprintGLSL, sprayLightGLSL } from '../src/spray-light.js'
import { sheetAirGLSL } from '../src/cascade-froth.js'
import { fallsLightGLSL } from '../src/falls-light.js'
import { readProfiles } from './gpu-profile.mjs'

export async function checkAdaptiveWater(page) {
  await checkWetStone(page)
  const source = (name) => readFile(new URL('../src/' + name + '.js', import.meta.url), 'utf8')
  const water = await source('water')
  const clear = water.match(/bool clearColumn=([^;]+);/)[1]
  const swash = water.match(/bool clearSwash=([^;]+);/)[1]
  const stationary = (await source('wavelets')).match(/if\((adaptiveWater && !emit[^{}]+)\)\s*\{/)[1]
  const shader = `#version 450
    ${splashFootprintGLSL}
    ${sprayLightGLSL}
    ${sheetAirGLSL}
    layout(local_size_x=64) in;
    layout(set=0,binding=0,std430) buffer Profile { vec4 samples[]; };
    void main(){
      int i=int(gl_GlobalInvocationID.x);
      // Sweep through the same range of local froth at a fixed load.
      // Resolve a dome centre, its thicker wall and a disabled foam layer.
      if(i>=32){
        float froth=float(i-32)/95.;
        float air=sheetAir(.8,froth,.5,1.).y;
        vec2 centre=sheetBacking(air,.12,.8);
        float wall=sheetBacking(air,1.,.8).y;
        samples[i]=vec4(centre,wall,sheetAir(.8,froth,1.,0.).y);
        return;
      }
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
  assert.deepEqual(row.slice(128, 132), [0, 0, 0, 0])
  for (let i = 33; i < 128; i++) {
    const [stack, centre, wall, disabled] = row.slice(4 * i, 4 * i + 4)
    assert(centre > 0 && centre < wall && wall <= 1 && disabled === 0)
    assert(centre >= row[4 * i - 3] && wall >= row[4 * i - 2])
    if (i === 38) assert.equal(stack, 0)
    if (i === 80) assert(stack > .65 && centre > .20 && wall > .48)
  }
  console.log('WebGPU passed 96 waterfall bubble and drainage samples')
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

// Sweep away from a strike on the actual wet-rock shader. Check both
// directions of the folded normal crop, including its neutral seam.
async function checkWetStone(page) {
  const [spray, grain, runoff, reflection, foam, banks] = await readProfiles(page, `#version 450
    ${fallsLightGLSL}
    ${sheetAirGLSL}
    layout(local_size_x=64) in;
    layout(set=0,binding=0,std430) buffer Profile { vec4 samples[]; };
    void main(){
      int i=int(gl_GlobalInvocationID.x), row=int(gl_GlobalInvocationID.y);
      vec4 source=vec4(14.4,1.15,22.,.92);
      vec3 p=source.xyz+vec3(.25,0.,float(i)*.01),n=vec3(-1.,0.,0.);
      if(row==3){
        vec4 lower=source-vec4(.65,.65,0.,0.);
        vec3 wall=.5*(source.xyz+lower.xyz)+vec3(0.,0.,.8);
        vec3 ray=normalize(vec3(float(i)*.01,-float(i)*.01,-1.));
        samples[384+i]=vec4(reflectedFall(wall,ray,.04,source,lower),
          reflectedFall(wall,ray,.24,source,lower),reflectedFall(wall,-ray,.04,source,lower),
          reflectedFall(wall,ray,.04,source,vec4(lower.xyz,0.)));
        return;
      }
      if(row==4){
        float f=float(i)/127.,air=sheetAir(.8,f,.5,1.5).y;
        samples[512+i]=vec4(air,impactFoam(air,.8,f,.95).x,impactFoam(air,.8,f,.05).x,
                            impactFoam(0.,.8,f,.95).x);
        return;
      }
      if(row==5){
        vec4 dry=vec4(0.),lower=source-vec4(.65,.65,0.,0.);
        vec3 wall=.5*(source.xyz+lower.xyz)+vec3(0.,0.,.04);
        vec3 ray=normalize(lower.xyz-source.xyz);
        p.z+=.36;
        samples[640+i]=vec4(reflectedFall(wall,ray,.04,source,lower),
          reflectedFall(wall,-ray,.04,source,lower),bankMist(p,n,dry,source,dry),
          bankMist(p,n,dry,dry,dry));
        return;
      }
      if(row==0){
        samples[i]=vec4(wallSpray(p,n,source),wallSpray(p,-n,source),
                        wallSpray(p,n,vec4(source.xyz,0.)),wallSpray(p+vec3(0.,.75,0.),n,source));
        return;
      }
      if(row==2){
        vec3 lip=p-vec3(.70,0.,0.);
        samples[256+i]=vec4(wallRunoff(lip-vec3(0.,.2,0.),source),
          wallRunoff(lip+vec3(0.,.3,0.),source),wallRunoff(lip+vec3(1.,0.,0.),source),
          wallRunoff(lip,vec4(source.xyz,0.)));
        return;
      }
      vec3 flatN=vec3(.5,.5,1.),mapN=vec3(.5+float(i)/640.,.4,1.);
      vec3 a=wallGrain(n,-n,vec3(1.5),1.5,mapN,flatN,flatN);
      vec3 b=wallGrain(n,-n,vec3(.5),1.5,mapN,flatN,flatN);
      vec3 c=wallGrain(n,-n,vec3(1.),1.5,mapN,flatN,flatN);
      samples[128+i]=vec4(a.z,length(a+b),dot(n,a),length(c));
    }`, 6)
  for (let i = 0; i < 128; i++) {
    const [face, lee, dry, above] = spray.slice(4 * i, 4 * i + 4)
    if (i <= 47) assert(face > .8)
    if (i >= 101) assert.equal(face, 0)
    if (i) assert(face <= spray[4 * i - 4])
    assert(lee < .4 * face + .00001 && !dry && !above)
    const [tilt, reversal, normal, seam] = grain.slice(4 * i, 4 * i + 4)
    assert(Math.abs(tilt - (i / 320 + .28 * .2 / 1.5)) < .00001)
    assert(reversal === 0 && normal === 0 && seam === 0)
    const [below, uphill, upstream, drained] = runoff.slice(4 * i, 4 * i + 4)
    if (i <= 50) assert(below > .8)
    if (i >= 95) assert.equal(below, 0)
    assert.equal(uphill + upstream + drained, 0)
    const [polished, rough, back, absent] = reflection.slice(4 * i, 4 * i + 4)
    assert.equal(back + absent, 0)
    if (!i) assert(polished > rough && rough > 0)
    if (i === 32) assert(rough > polished && polished === 0)
    if (i > 90) assert.equal(polished + rough, 0)
    const [air, crest, hollow, off] = foam.slice(4 * i, 4 * i + 4)
    assert(air <= hollow && hollow <= crest && crest <= 1 && off === 0)
    if (i < 10) assert.equal(crest, air)
    if (i === 52) assert(crest > .73 && crest > hollow + .08)
    const [down, up, mist, inactive] = banks.slice(4 * i, 4 * i + 4)
    assert(down > .7 && up > .7 && inactive === 0)
    if (i === 67) assert(mist > .2 && face > 0)
    if (i >= 110) assert.equal(mist, 0)
  }
  console.log('WebGPU passed wet stone, reflection angle and impact foam sweeps')
}
