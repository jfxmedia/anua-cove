import assert from 'node:assert/strict'
import sharp from 'sharp'
import { beachScanGLSL, plungeSandGLSL, sandMoistureGLSL } from '../src/ground-shader.js'
import { falls, landing, pool } from '../src/jungle-creek.js'
import { poolBedGLSL, poolReceiverGLSL, shoalLensGLSL, solarFluxGLSL } from '../src/caustics.js'
import { rippleLensGLSL } from '../src/caustic-spectrum.js'
import { readProfiles } from './gpu-profile.mjs'

// Test the actual patch placement with a reduced mip of both shipped
// pigments and heights. Repeating either one can expose a grid in motion.
export async function checkBeachOptics(page) {
  await checkSandMoisture(page)
  await checkRippleLens(page)
  for (const size of [128, 64, 16]) await checkMip(page, size)
}

// Cross the edge of a dry solve, then let a sheet drain on the same
// ground. Neither the buried mesh nor interpolation error is a wetting event.
async function checkSandMoisture(page) {
  const [dry, retreat, flood, bed, sorting, fill, rays, floor] = await readProfiles(page, `#version 450
    layout(local_size_x=64) in;
    layout(set=0,binding=0,std430) buffer Profile { vec4 samples[]; };
    ${sandMoistureGLSL}
    ${plungeSandGLSL}
    ${poolBedGLSL}
    ${poolReceiverGLSL}
    void main(){
      int x=int(gl_GlobalInvocationID.x),y=int(gl_GlobalInvocationID.y);
      float a=float(x)/127.;
      float gap=mix(-.12,-.012,a);
      vec2 empty=vec2(0.),left=vec2(.75,.125);
      if(y==0)samples[x]=vec4(sandMoisture(gap,a,empty),sandMoisture(mix(-.016,.003,a),1.,empty));
      if(y==1)samples[128+x]=vec4(sandMoisture(gap,a,left),sandMoisture(-.012,1.,a*left));
      if(y==2)samples[256+x]=vec4(sandMoisture(.02*a,1.,empty),sandMoisture(-.0045,0.,empty));
      vec2 toe=vec2(${landing},${pool.z}.);
      if(y==3)samples[384+x]=vec4(plungeSand(toe,.14*a,1.),plungeSand(toe,1.,a),
        plungeSand(vec2(${falls.x}+a,${falls.z}.),.15,1.),plungeSand(vec2(a,0.),1.,1.));
      if(y==4)samples[512+x]=vec4(coarseFraction(.4*a,.22,0.),coarseFraction(.1,.22-.27*a,0.),
        coarseFraction(.12,.22,-.15),coarseFraction(.12,.22,.15));
      if(y==5){
        vec3 up=vec3(0.,1.,0.),light=vec3(.6,.8,0.);
        float flux=4.*a;
        samples[640+x]=vec4(plungeFill(up,light,flux,1.),plungeFill(-up,light,flux,1.),
                            plungeFill(up,light,flux,0.),plungeFill(up,light,1.,1.));
      }
      if(y==6){
        vec3 up=vec3(0.,1.,0.),toward=poolLightDir(vec3(.6,.8,0.));
        vec3 opposite=poolLightDir(vec3(-.6,.8,0.));
        samples[768+x]=vec4(poolRayOffset(toward,a).x,poolRayOffset(opposite,a).x,
                            poolIncidence(up,toward,.8),poolIncidence(-up,toward,.8));
      }
      if(y==7){
        float moving=.5+.1*sin(6.28*a);
        samples[896+x]=vec4(mix(moving-.8,poolBed((.8+.52)/3.2),poolDatum(toe)),
                            poolDatum(vec2(${falls.x}+a,${falls.z}.)),poolDatum(vec2(7.,17.+a)),
                            poolRayOffset(poolLightDir(vec3(0.,1.,0.)),a).x);
      }
    }`, 8)
  assert(dry.every(v => v === 0))
  for (let i = 0; i < 128; i++) {
    const j = 4 * i
    assert.equal(retreat[j], .75)
    assert.equal(retreat[j + 1], .125)
    assert(Math.abs(retreat[j + 2] - .75 * i / 127) < 1e-6)
    assert(Math.abs(retreat[j + 3] - .125 * i / 127) < 1e-6)
    assert.equal(flood[j], flood[j + 1])
    if (i > 0) assert(flood[j] >= flood[j - 4])
    assert(flood[j + 2] > .89 && Math.abs(flood[j + 3] - .5) < 1e-6)
  }
  assert.equal(flood[0], 0)
  assert.equal(flood[4 * 127], 1)
  // A deeper, faster chute exposes coarser grains. Keep the upstream
  // shelf, dry lip, vertical wall and original beach out of the blend.
  assert.equal(bed[0] + bed[1], 0)
  assert.equal(bed[508] + bed[509], 2)
  // Even the fastest current on the 28 cm shelf leaves mostly sand.
  // Across the grade to 55 cm, gravel dominates even at low flow.
  assert(sorting[508] - sorting[0] > .10 && sorting[508] < .2)
  assert(sorting[509] - sorting[1] > .85 && sorting[1] < .05)
  // Ripple focus can light upward-facing grains. A hidden beam or an
  // overturned stone leaves only the steady part of that sky return.
  assert(fill[0] < fill[3] && fill[508] > fill[3] && fill[508] < 1)
  for (let i = 0; i < 512; i += 4) {
    // Continue a ray past a stone of varying height. Reverse the
    // light and the shift must reverse, while the floor stays fixed.
    const shift = i / 508 * Math.tan(Math.asin(.6 / 1.333))
    assert(Math.abs(rays[i] + shift) < 1e-6 && Math.abs(rays[i + 1] - shift) < 1e-6)
    assert(Math.abs(rays[i + 2] - .8) < 1e-6 && rays[i + 3] === 0)
    assert(Math.abs(floor[i] + .3) < 1e-6)
    assert.equal(floor[i + 1] + floor[i + 2] + floor[i + 3], 0)
    assert.equal(bed[i + 2] + bed[i + 3], 0)
    assert(sorting[i + 2] < sorting[i + 3])
    assert(fill[i] > fill[i + 1] && fill[i + 1] === fill[1])
    assert(Math.abs(fill[i + 2] - fill[i + 3]) < 1e-6)
    if (i) for (const row of [bed, sorting]) {
      assert(row[i] >= row[i - 4] && row[i + 1] >= row[i - 3])
      assert(row[i] - row[i - 4] < .05 && row[i + 1] - row[i - 3] < .05)
    }
  }
}

// Independent reference for the added band. Refract through the actual
// eye slopes at four neighbours and measure the area they cover on a
// flat bed 12 cm below. Hold the much longer waves and the wake fixed.
async function checkRippleLens(page) {
  const rows = await readProfiles(page, `#version 450
    layout(local_size_x=64) in;
    layout(set=0,binding=0,std430) buffer Profile { vec4 samples[]; };
    ${rippleLensGLSL}
    vec2 hit(vec2 p,float t,vec3 sun){
      vec2 s=rippleSlope(p,t,rippleA);
      vec3 r=refract(-sun,normalize(vec3(-s.x,1.,-s.y)),1./1.333);
      return .12*r.xz/(-r.y);
    }
    void main(){
      int x=int(gl_GlobalInvocationID.x),y=int(gl_GlobalInvocationID.y),at=128*y+x;
      if(y==96){
        float a=float(x)/127.;
        samples[at]=vec4(rippleStrength(.12,a,1.,0.),rippleStrength(a,0.,1.,0.),
                         rippleStrength(.12,0.,0.,0.),rippleStrength(.12,0.,1.,1.));
        return;
      }
      float t=float(y%48)*.119;
      vec2 p=vec2(x-64,y%48)*vec2(.059,.121);
      vec3 up=vec3(0.,1.,0.),sun=y<48?up:vec3(sin(.96),cos(.96),0.);
      vec2 h=vec2(.0005,0.);
      vec2 u=vec2(1.,0.)+(hit(p+h,t,sun)-hit(p-h,t,sun))/.001;
      vec2 v=vec2(0.,1.)+(hit(p+h.yx,t,sun)-hit(p-h.yx,t,sun))/.001;
      vec3 ray=refract(-sun,up,1./1.333);
      vec3 travel=rippleTravel(up,sun,ray,.12/(-ray.y),rippleStrength(.12,0.,1.,0.));
      vec2 px=vec2(.025,0.);
      samples[at]=vec4(1./(u.x*v.y-u.y*v.x),
        rippleFocus(p,t,rippleWeights(px,px.yx),travel),
        rippleFocus(p,t,rippleWeights(2.*px,2.*px.yx),travel),
        rippleFocus(p,t,rippleWeights(6.*px,6.*px.yx),travel));
    }`, 97)
  let error = 0, mean = 0, count = 0
  for (const row of rows.slice(0, 96)) {
    for (let i = 0; i < row.length; i += 4) {
      const [reference, full, portable, distant] = row.slice(i, i + 4)
      assert.equal(distant, 1)
      assert(full > .4 && full < 1.95 && Math.abs(full - portable) < .035)
      error += (full - reference) ** 2
      mean += full
      count++
    }
  }
  const rmse = Math.sqrt(error / count)
  assert(rmse < .032 && Math.abs(mean / count - 1) < .005)
  const gates = rows[96]
  assert.equal(gates[0], 1)
  assert.equal(gates[1], 0)
  assert.equal(gates[4 * 16 + 1], 1)
  for (let i = 0; i < 128; i++) {
    const [air, depth, still, creek] = gates.slice(4 * i, 4 * i + 4)
    if (i > 0) assert(air <= gates[4 * (i - 1)])
    if (i > 60) assert.equal(air, 0)
    if (i > 92) assert.equal(depth, 0)
    assert.equal(still + creek, 0)
  }
  console.log('WebGPU shallow lenses, mean gain', (mean / count).toFixed(4), 'ray RMSE', rmse.toFixed(4))
}

async function checkMip(page, size) {
  const offset = size * size / 128
  const input = []
  for (const id of ['sand', 'dune']) {
    for (const suffix of ['', '-n']) {
      const channel = await sharp('public/assets/' + id + suffix + '.webp')
        .resize(size).extractChannel(suffix ? 3 : 1).raw().toBuffer()
      input.push(channel)
    }
  }
  const initial = Array.from({ length: 4 * size * size }, (_, i) => input[i % 4][i >> 2] / 255)
  const shader = `#version 450
    layout(local_size_x=64) in;
    layout(set=0,binding=0,std430) buffer Profile { vec4 samples[]; };
    const float SAND_COLOR=0.,DUNE_COLOR=2.;
    struct TerrainSample { vec4 surface; vec4 relief; };
    struct BiomeTap { vec2 uv; vec2 dx; vec2 dy; };
    vec4 groundMap(float layer,BiomeTap tap){
      ivec2 q=ivec2(${size}.*fract(tap.uv));
      return vec4(samples[q.y*${size}+q.x][int(layer)]);
    }
    vec4 groundColor(float layer,BiomeTap tap){return groundMap(layer,tap);}
    ${beachScanGLSL}
    ${shoalLensGLSL}
    ${solarFluxGLSL}
    vec2 bed(vec2 p){
      float pixel=1./(.59*${size}.);
      float fade=1.-smoothstep(.0016,.0256,pixel*pixel);
      TerrainSample a=beachScan(p,vec2(pixel,0.),vec2(0.,pixel),vec2(0.),fade);
      return vec2(a.surface.g,a.relief.a);
    }
    void main(){
      int x=int(gl_GlobalInvocationID.x), y=int(gl_GlobalInvocationID.y);
      if(y<${offset})return; // Read-only scan data
      int at=128*y+x;
      if(y==${offset}){
        vec2 v=vec2(.64,0.),g=vec2(-.18,0.);
        float d=float(x)*.005;
        samples[at]=vec4(surgeFace(v,g,d,1.),surgeFace(v,-g,d,1.),
                         surgeFace(v,g.yx,d,1.),shoalLens(.5*g,g,d,1.).x);
        return;
      }
      if(y==${offset + 1}){
        vec3 up=vec3(0.,1.,0.),low=vec3(.8,.6,0.);
        float air=float(x)/127.;
        samples[at]=vec4(solarFlux(up,up,air,0.,0.),solarFlux(low,up,air,0.,0.),
                         solarFlux(low,low,air,0.,0.),solarFlux(low*vec3(-1.,1.,1.),low,air,0.,0.));
        return;
      }
      int band=(y-${offset + 2})/32;
      vec2 p=vec2(x-64,(y-${offset + 2})%32-16)*vec2(.183,.371);
      float pitch=band<2?1./.47:1./(.47*.87);
      vec2 shift=band%2==0?vec2(pitch,0.):vec2(0.,pitch);
      // Also check the two basis vectors of the new triangular grid.
      if(band==4)shift=vec2(1.,0.)/1.23;
      if(band==5)shift=vec2(.5,.8660254)/1.23;
      samples[at]=vec4(bed(p),bed(p+shift));
    }`
  const rows = await readProfiles(page, shader, offset + 2 + 6 * 32, initial)
  assert.equal(rows[offset][0], 0)
  assert.equal(rows[offset][4 * 32], 1)
  assert(rows[offset][4 * 32 + 3] < -.15)
  for (let i = 0; i < 128; i++) {
    assert.equal(rows[offset][4 * i + 1], 0)
    assert.equal(rows[offset][4 * i + 2], 0)
    const [flat, tilted, toward, away] = rows[offset + 1].slice(4 * i, 4 * i + 4)
    assert(Math.abs(flat - (1 - .76 * i / 127)) < .00001)
    assert(Math.abs(tilted / flat - (1 - .4 ** 5)) < .00001)
    assert(toward > flat && toward <= 1.651)
    assert.equal(away, 0)
  }
  let worst = 0
  for (let start = offset + 2; start < rows.length; start += 32) {
    const data = rows.slice(start, start + 32).flat()
    for (const channel of [0, 1]) {
      let x = 0, y = 0, xx = 0, yy = 0, xy = 0
      for (let i = channel; i < data.length; i += 4) {
        const a = data[i], b = data[i + 2]
        x += a
        y += b
        xx += a * a
        yy += b * b
        xy += a * b
      }
      const n = data.length / 4
      const r = (n * xy - x * y) / Math.sqrt((n * xx - x * x) * (n * yy - y * y))
      assert(Math.abs(r) < .15, 'Sand repeated or lost contrast at ' + size + ' texels, r=' + r)
      worst = Math.max(worst, Math.abs(r))
    }
  }
  console.log('WebGPU surge response and sand offsets at', size, 'texels, peak |r|', worst.toFixed(3))
}
