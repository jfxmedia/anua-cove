// Offline only. Replay the production resolve on a decimated grid. All
// sensor inputs, including depth, classifications and motion, come from
// the same high-resolution draw as the target. The game has no data sink.
import { createHash } from 'node:crypto'
import { reconstructionWGSL, reconstructionJitter } from '../gpu/reconstruction.js'

export function sampleGrid(frame, factor) {
  const stride = factor * 2
  const offset = reconstructionJitter(frame, 32).map(v => Math.floor((.5 - v) * stride))
  return {
    code: offset[0] + stride * offset[1],
    jitter: offset.map(i => .5 - (i + .5) / stride),
  }
}

export function historyShader(factor) {
  if (factor !== 2 && factor !== 4) throw Error('Use 2x2 or 4x4 reference samples')
  const stride = 2 * factor
  // Only remap source reads. The replay has its own full output color and
  // half-size metadata history, both in the original resolve coordinates.
  const code = reconstructionWGSL
    .replace(/textureLoad\((source|depth|tags|scenery|seaDepth|seaTags),(\w+),0\)/g,
      'textureLoad($1,sensor($2),0)')
    .replace('textureDimensions(source)', 'textureDimensions(source)/' + stride + 'u')
  if (!code.includes('// Offline training tap') ||
      !code.includes('textureDimensions(source)/') ||
      /textureLoad\((source|depth|tags|scenery|seaDepth|seaTags),(?!sensor)/.test(code))
    throw Error('Resolve changed. Check the offline input mapping.')
  return `
@group(0) @binding(11) var<storage,read_write> records:array<vec4f>;
fn sensor(p:vec2i)->vec2i {
  let code=i32(f.tracking.w);
  return p*${stride}+vec2i(code%${stride},code/${stride});
}
` + code.replace('// Offline training tap', `
            if(weight>0.){
              var radiance=vec3f(0.);
              for(var j=0;j<${factor};j++){
                for(var i=0;i<${factor};i++){
                  radiance+=light(textureLoad(source,at*${factor}+vec2i(i,j),0).rgb);
                }
              }
              let truth=encode(radiance/${factor * factor}.);
              let range=hi-lo;
              let k=(gid.y*size.x+gid.x)*4u;
              records[k]=vec4f(c,limited.r);
              records[k+1u]=vec4f(limited.gb,truth.rg);
              records[k+2u]=vec4f(truth.b,weight,change,travel);
              records[k+3u]=vec4f(max(range.r,max(range.g,range.b)),scale,f32(tag),history.a);
            }`)
}

// Both grids are compatible within a batch. Fingerprint the actual replay
// shaders and jitter schedule together, independent of scenery and paths.
// Bump the row revision for semantic changes outside these shaders.
export function historySignature() {
  const hash = createHash('sha256').update('cove-history-rows-v2')
  for (const factor of [2, 4]) {
    hash.update(historyShader(factor))
    for (let i = 0; i < 32; i++) hash.update(JSON.stringify(sampleGrid(i, factor)))
  }
  return hash.digest('hex')
}
