// Offline only. Replay the production resolve on a decimated grid. All
// sensor inputs, including depth, classifications and motion, come from
// the same high-resolution draw as the target. The game has no data sink.
import { createHash } from 'node:crypto'
import { reconstructionSource, reconstructionWGSL, reconstructionJitter, reconstructionPhases } from '../gpu/reconstruction.js'

export function sampleGrid(frame, factor, stride = factor * 2) {
  const phases = reconstructionPhases(factor, stride, 'advanced')
  const offset = reconstructionJitter(frame, phases).map(v => Math.floor((.5 - v) * stride))
  return {
    code: offset[0] + stride * offset[1],
    jitter: offset.map(i => .5 - (i + .5) / stride),
  }
}

// The local game trial uses the same bounded correction as the replay.
// Keep Classic and Linear light available as unmodified controls.
export function withNeuralWeight(code, neural) {
  const marker = '// Offline training tap'
  if (code.split(marker).length !== 2 || !neural) throw Error('Missing history tap or neural function')
  return neural + code.replace(marker, `
            if(advanced()&&!linearLight()&&weight>0.){
              let range=hi-lo;
              weight=neuralWeight(weight,change,travel,max(range.r,max(range.g,range.b)),
                                  scale,history.a,tag,c,limited);
            }`)
}

// The training tap and both independent feedback loops must see precisely
// the same camera, input raster, jitter schedule and motion encoding.
export function replayShader(factor, neural = '', stride = factor * 2, spatial = false) {
  if (![[2,4], [4,8], [2,3], [3,4]].some(([f,s]) => f === factor && s === stride))
    throw Error('Unsupported replay grid')
  // Only remap source reads. The replay has its own full output color and
  // half-size metadata history, both in the original resolve coordinates.
  const code = (spatial ? reconstructionSource(false, true) : reconstructionWGSL)
    .replace(/textureLoad\((source|depth|tags|scenery|seaDepth|seaTags),(\w+),0\)/g,
      'textureLoad($1,sensor($2),0)')
    .replace('textureDimensions(source)', 'textureDimensions(source)/' + stride + 'u')
  if (!code.includes('// Offline training tap') ||
      !code.includes('textureDimensions(source)/') ||
      /textureLoad\((source|depth|tags|scenery|seaDepth|seaTags),(?!sensor)/.test(code))
    throw Error('Resolve changed. Check the offline input mapping.')
  return `
fn sensor(p:vec2i)->vec2i {
  let code=i32(f.tracking.w);
  return p*${stride}+vec2i(code%${stride},code/${stride});
}
` + (neural ? withNeuralWeight(code, neural) : code)
}

export function historyShader(factor) {
  if (factor !== 2 && factor !== 4) throw Error('Use 2x2 or 4x4 reference samples')
  return `@group(0) @binding(11) var<storage,read_write> records:array<vec4f>;
` + replayShader(factor).replace('// Offline training tap', `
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

// Learn the spatial filter before the history decisions. Include cuts,
// disocclusions and mixed materials. Only the target sees the full grid.
export function spatialShader(factor, stride) {
  const code = replayShader(factor, '', stride)
  const marker = 'var tag=ids[center];'
  if (code.split(marker).length !== 2) throw Error('Missing spatial training tap')
  return `@group(0) @binding(11) var<storage,read_write> records:array<vec4f>;
` + code.replace(marker, `
  var radiance=vec3f(0.);
  for(var j=0;j<${factor};j++){
    for(var i=0;i<${factor};i++){
      radiance+=light(textureLoad(source,at*${factor}+vec2i(i,j),0).rgb);
    }
  }
  let k=(gid.y*size.x+gid.x)*6u;
  records[k]=vec4f(c00.rgb,f32(ids.x));
  records[k+1u]=vec4f(c10.rgb,f32(ids.y));
  records[k+2u]=vec4f(c01.rgb,f32(ids.z));
  records[k+3u]=vec4f(c11.rgb,f32(ids.w));
  records[k+4u]=vec4f(encode(radiance/${factor * factor}.),frac.x);
  records[k+5u]=vec4f(c,frac.y);
  ${marker}`)
}

// Preserve the normally invisible mixed foam boundaries in the comparison.
// Bit 7 is unused by the resolver. Set it on both histories only in replay.
export function spatialReplay(factor, stride, learned) {
  const code = replayShader(factor, '', stride, learned)
  const marker = 'f32(tag+select(0u,16u,reused)'
  if (!code.includes('(code&79u)!=tag') || code.split(marker).length !== 2)
    throw Error('Recheck spatial diagnostic bit against history decoding')
  return code.replace(marker, marker + '+select(0u,128u,any(ids==vec4u(8u)))')
}

// Score both *stored* RGBA8 histories against the same reference. This
// pass runs after both resolves. Neither network nor baseline sees truth.
export function scoreShader(factor) {
  if (![2, 3, 4].includes(factor)) throw Error('Unsupported reference grid')
  const begin = reconstructionWGSL.indexOf('fn light(')
  const end = reconstructionWGSL.indexOf('fn linearLight(')
  if (begin < 0 || end <= begin) throw Error('Check the reference color encoding')
  return `
@group(0) @binding(0) var source:texture_2d<f32>;
@group(0) @binding(1) var baseline:texture_2d<f32>;
@group(0) @binding(2) var candidate:texture_2d<f32>;
@group(0) @binding(3) var<storage,read_write> records:array<vec4f>;
${reconstructionWGSL.slice(begin, end)}
@compute @workgroup_size(8,8)
fn score(@builtin(global_invocation_id) gid:vec3u){
  let size=textureDimensions(baseline);
  if(any(gid.xy>=size)){return;}
  let at=vec2i(gid.xy);
  var radiance=vec3f(0.);
  for(var j=0;j<${factor};j++){
    for(var i=0;i<${factor};i++){
      radiance+=light(textureLoad(source,at*${factor}+vec2i(i,j),0).rgb);
    }
  }
  let k=(gid.y*size.x+gid.x)*3u;
  records[k]=textureLoad(baseline,at,0);
  records[k+1u]=textureLoad(candidate,at,0);
  records[k+2u]=vec4f(encode(radiance/${factor * factor}.),1.);
}`
}

// Both grids are compatible within a batch. Fingerprint the actual replay
// shaders and jitter schedule together, independent of scenery and paths.
// Bump the row revision for semantic changes outside these shaders.
export function historySignature() {
  const hash = createHash('sha256').update('cove-history-rows-v5')
  for (const factor of [2, 4]) {
    hash.update(historyShader(factor))
    for (let i = 0; i < 32; i++) hash.update(JSON.stringify(sampleGrid(i, factor)))
  }
  return hash.digest('hex')
}
