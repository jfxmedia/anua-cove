import assert from 'node:assert/strict'
import sharp from 'sharp'
import { beachScanGLSL } from '../src/ground-shader.js'
import { shoalLensGLSL, solarFluxGLSL } from '../src/caustics.js'
import { readProfiles } from './gpu-profile.mjs'

// Test the actual patch placement with a reduced mip of both shipped
// pigments and heights. Repeating either one can expose a grid in motion.
export async function checkBeachOptics(page) {
  for (const size of [128, 64, 16]) await checkMip(page, size)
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
