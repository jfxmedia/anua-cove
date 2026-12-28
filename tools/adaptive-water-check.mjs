// Run the actual GLSL guards through the island compiler. Start with a
// quiet, wet sample, then independently restore each source of surface work.
// This checks material decisions without reading any rendered frames.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { readProfiles } from './gpu-profile.mjs'

export async function checkAdaptiveWater(page) {
  const source = (name) => readFile(new URL('../src/' + name + '.js', import.meta.url), 'utf8')
  const water = await source('water')
  const clear = water.match(/bool clearColumn=([^;]+);/)[1]
  const swash = water.match(/bool clearSwash=([^;]+);/)[1]
  const stationary = (await source('wavelets')).match(/if\((adaptiveWater && !emit[^)]+)\)/)[1]
  const shader = `#version 450
    layout(local_size_x=64) in;
    layout(set=0,binding=0,std430) buffer Profile { vec4 samples[]; };
    void main(){
      int i=int(gl_GlobalInvocationID.x);
      bool adaptiveWater=i!=1,emit=i==2;
      const float unit=1./320000.;
      float h=i==3?unit:0.,previous=i==4?-unit:0.;
      // Include one diagonal neighbour and the smallest wet/rock change.
      float curvature=i==5?unit/6.:0.,area=i==6?1.:0.;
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
      // Fully solved sand. At the first boundary the last rill fades
      // and the bank is fully wet. A single nonzero air sample matters.
      float beachFlow=i==27?1.-unit:1.,lip=i==28?unit:(i==36?-unit:0.);
      column=i==29?.064-unit:.064;
      float live=i==30||i>=34?1.-unit:1.,lipContact=i==31?1.-unit:1.;
      float waterDepth=i==32?.25+unit:.25,foamAmount=i==33?0.:1.;
      // Outside full takeover, either a fold or a broken sheet needs
      // the old mask. Centre interpolation can extrapolate a negative lip.
      if(i==34)localSolved.y=unit;
      float intact=i==35?0.:1.;
      bool drained=${swash};
      // A pressure pulse without air can still leave a clear window,
      // but only while the moving film replaces all of the older mask.
      intact=0.;
      localSolved.y=.6;
      bool pressure=${swash};
      samples[i]=vec4(float(quiet),float(openWater),float(drained),float(pressure));
    }`
  const [row] = await readProfiles(page, shader, 1)
  for (let i = 0; i <= 26; i++) {
    assert.equal(row[4 * i], Number(i === 0 || i >= 7), 'wave guard ' + i)
    assert.equal(row[4 * i + 1], Number(i === 0 || (i >= 2 && i <= 6)), 'foam guard ' + i)
  }
  for (let i = 0; i <= 36; i++) {
    const blocked = [10, 11, 12, 13, 14, 16, 17, 21, 23, 24, 27, 28, 29].includes(i)
    assert.equal(row[4 * i + 2], Number(!blocked && i < 34), 'drained swash ' + i)
    assert.equal(row[4 * i + 3], Number(!blocked && i < 30), 'pressure without air ' + i)
  }
  console.log('WebGPU passed stationary wave, clear water and drained swash cases')
}
