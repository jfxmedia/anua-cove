// Object-aware temporal reconstruction. No additional geometry draws,
// no separately materialized motion field, and no readback during play.
import { Matrix4, Vector3, Quaternion, Texture, DepthTexture, UnsignedIntType } from 'three'
import { leafDriftWGSL, foamDriftWGSL } from '../src/surface-motion.js'
import { motionTag, rigidReprojection } from './motion-inputs.js'
import { reconstructionFilterWGSL } from './reconstruction-filter.js'
import { spatialWGSL } from './spatial.js'

// Keep roughly the same subpixel density at each internal resolution.
export function reconstructionPhases(width, output, profile) {
  if (profile === 'classic' || width <= 0) return 8
  return Math.min(32, Math.max(8, Math.round(8 * (output / width) ** 2)))
}
export function reconstructionJitter(frame, phases = 8) {
  function halton(i, b) {
    let v = 0,
      f = 1 / b
    while (i) {
      v += (i % b) * f
      i = Math.floor(i / b)
      f /= b
    }
    return v - 0.5
  }
  const i = (frame % phases) + 1
  return [halton(i, 2), halton(i, 3)]
}
export const historyBytes = (w, h, ow, oh) => 8 * (w * h + ow * oh)

// Stencil-only marker for motion with no usable vector. Its low nibble
// stays zero for spatial inference and depth/class history. Resolved alpha
// uses bit 4 separately to report actual reuse.
const untrackedMotion = 16

const directLaunch = `@compute @workgroup_size(8,8)
fn main(@builtin(global_invocation_id) gid:vec3u) {
  let size=textureDimensions(resolved);
  if(any(gid.xy>=size)){return;}
  let at=vec2i(gid.xy);
  let dim=textureDimensions(source);
  let r=vec2f(dim);
  let edge=vec2i(dim)-1;`

// At most seven input pixels separate the first and last output centres.
// Reserve the second tap and one extra column/row for f32 rounding near a
// whole texel. Keep virtual neighbours at the edges and clamp only the load.
const tileLaunch = `var<workgroup> tileColor:array<vec4f,100>;
var<workgroup> tileCode:array<u32,100>;
var<workgroup> tileZ:array<f32,100>;
@compute @workgroup_size(8,8)
fn main(@builtin(global_invocation_id) gid:vec3u, @builtin(local_invocation_id) lane:vec3u) {
  let size=textureDimensions(resolved);
  let dim=textureDimensions(source);
  let r=vec2f(dim);
  let edge=vec2i(dim)-1;
  let origin=gid.xy-lane.xy;
  let startUV=(vec2f(origin)+.5)/vec2f(size);
  let endUV=(vec2f(min(origin+7u,size-1u))+.5)/vec2f(size);
  let first=vec2i(floor((startUV+f.jitter.xy)*r-.5));
  let last=vec2i(floor((endUV+f.jitter.xy)*r-.5))+1;
  let span=last-first;
  for(var y=i32(lane.y);y<=span.y;y+=8){
    for(var x=i32(lane.x);x<=span.x;x+=8){
      let i=x+10*y;
      let p=clamp(first+vec2i(x,y),vec2i(0),edge);
      let color=textureLoad(source,p,0);
      let code=surface(p,color.a);
      let id=code&15u;
      var z=1.;
      if(id>0u&&id!=4u){z=surfaceZ(p,id);}
      tileColor[i]=color;
      tileCode[i]=code;
      tileZ[i]=z;
    }
  }
  // Lanes outside a partial output group also help load its input footprint.
  workgroupBarrier();
  if(any(gid.xy>=size)){return;}
  let at=vec2i(gid.xy);`

const directTaps = `  let p00=clamp(a,vec2i(0),edge);
  let p10=clamp(a+vec2i(1,0),vec2i(0),edge);
  let p01=clamp(a+vec2i(0,1),vec2i(0),edge);
  let p11=clamp(a+vec2i(1),vec2i(0),edge);
  let c00=textureLoad(source,p00,0);
  let c10=textureLoad(source,p10,0);
  let c01=textureLoad(source,p01,0);
  let c11=textureLoad(source,p11,0);`

const tileTaps = `  let offset=a-first;
  let p00=offset.x+10*offset.y;
  let p10=p00+1;
  let p01=p00+10;
  let p11=p00+11;
  let c00=tileColor[p00];
  let c10=tileColor[p10];
  let c01=tileColor[p01];
  let c11=tileColor[p11];`

// Neural spatial has a dedicated pipeline and always uses Advanced
// history in encoded color. Let shader compilers discard the unused
// profile paths there. The shared pipeline still switches at runtime.
export function reconstructionSource(tiled = false, spatial = false) {
  return `
struct Frame {
  oldVP: mat4x4f, oldHull: mat4x4f, oldStone: mat4x4f,
  policy: vec4f,
  jitter: vec4f,
  tracking: vec4f,
}
@group(0) @binding(0) var<uniform> f: Frame;
@group(0) @binding(1) var depth: texture_depth_2d;
@group(0) @binding(2) var tags: texture_2d<u32>;
@group(0) @binding(3) var source: texture_2d<f32>;
@group(0) @binding(4) var pastColor: texture_2d<f32>;
@group(0) @binding(5) var pastMeta: texture_2d<u32>;
@group(0) @binding(6) var resolved: texture_storage_2d<rgba8unorm,write>;
@group(0) @binding(7) var metadata: texture_storage_2d<r32uint,write>;
@group(0) @binding(8) var scenery: texture_2d<f32>;
@group(0) @binding(9) var seaDepth: texture_depth_2d;
@group(0) @binding(10) var seaTags: texture_2d<u32>;

${spatial ? spatialWGSL : reconstructionFilterWGSL}
${leafDriftWGSL}
${foamDriftWGSL}
// Keep temporal variance and rejection tests in the bounded encoding.
// Only the optional light integration path unpacks scene radiance.
fn light(c:vec3f)->vec3f {
  let u=c*c;
  return u/max(vec3f(.015625),1.-u);
}
fn encode(c:vec3f)->vec3f {
  let l=clamp(c,vec3f(0.),vec3f(64.));
  return sqrt(l/(1.+l));
}
fn linearLight()->bool {return ${spatial ? 'false' : 'f.tracking.z>0.'};}
fn seaOwns(probe:vec2i)->bool {
  return textureLoad(seaTags,probe,0).x==6u;
}
// A single sun point is valid. Only integrate a repeating two-texel
// pattern in BOTH axes. The normal path reuses the existing four taps;
// the confirmation reads are behind the isolated-highlight test.
// The footprint follows the jitter, not a fixed even/odd screen phase.
fn sunPoint(alpha:f32)->bool {
  return abs(alpha-254./255.) < .5/255.;
}
fn filterSunGrid(c:vec3f, a:vec2i, edge:vec2i, scale:f32,
                 c00:vec4f,c10:vec4f,c01:vec4f,c11:vec4f)->vec3f {
  let g=vec4f(c00.g,c10.g,c01.g,c11.g);
  let alpha=vec4f(c00.a,c10.a,c01.a,c11.a);
  let columns=max(g.xy,g.zw);
  let peak=max(columns.x,columns.y);
  let other=max(min(columns.x,columns.y),max(min(g.x,g.z),min(g.y,g.w)));
  if(peak<.5 || peak-other<=.045 || any(a<vec2i(0)) || any(a>=edge)){return c;}
  let corner=vec2i(select(0,1,columns.y>columns.x),select(0,1,max(g.z,g.w)==peak));
  if(!sunPoint(alpha[u32(corner.x+2*corner.y)])){return c;}
  let p=a+corner;
  // A real lattice can have gaps. Count phase-aligned support around
  // the peak, not just in one chosen quadrant. Stop as soon as three
  // additional bright samples span two directions. A line or an L of
  // only three glints cannot qualify. Never blend the support samples.
  if(any(p<vec2i(4))||any(p>edge-4)){return c;}
  var votes=0u;
  var axes=0u;
  for(var i=0u;i<12u;i++){
    let offset=array<vec2i,12>(
      vec2i(2,0),vec2i(0,2),vec2i(2,2),vec2i(-2,0),
      vec2i(0,-2),vec2i(-2,-2),vec2i(2,-2),vec2i(-2,2),
      vec2i(4,0),vec2i(0,4),vec2i(-4,0),vec2i(0,-4))[i];
    let samplePoint=p+offset;
    let hit=textureLoad(source,samplePoint,0);
    if(sunPoint(hit.a) && hit.g>other+.045 && seaOwns(samplePoint)){
      votes++;
      let direction=select(select(4u,8u,offset.x==offset.y),select(1u,2u,offset.x==0),offset.x*offset.y==0);
      axes|=direction;
      if(votes>=3u && countOneBits(axes)>1u){break;}
    }
  }
  if(votes<3u || countOneBits(axes)<2u || !seaOwns(a) ||
     !seaOwns(a+vec2i(1,0)) || !seaOwns(a+vec2i(0,1)) ||
     !seaOwns(a+vec2i(1))){return c;}
  let strength=smoothstep(.045,.16,peak-other);
  // Distribute energy, don't just dim the peak. Use only current water
  // colors. Do not alter the motion class, previous depth or history.
  let mean=encode(.25*(light(c00.rgb)+light(c10.rgb)+light(c01.rgb)+light(c11.rgb)));
  return mix(c,mean,.95*strength*(1.-smoothstep(.52,.65,scale)));
}
fn advanced()->bool {return ${spatial ? 'true' : 'f.tracking.y>0.'};}
fn viewDepth(d:f32)->f32 {
  return f.policy.x*f.policy.y/(f.policy.y+d*(f.policy.x-f.policy.y));
}
fn packDepth(z:f32,tag:u32)->u32 {
  return (bitcast<u32>(z)&0xfffffff0u)|tag;
}
fn decodedZ(m:u32)->f32 {return bitcast<f32>(m&0xfffffff0u);}
fn inside(uv:vec2f)->bool {
  return all(uv>=vec2f(0.))&&all(uv<vec2f(1.));
}
// 1..3 are rigid, 4 is reactive, 5 is a wind-animated leaf and 6 is
// moving water. 7 follows a visible static bed through shallow water.
// 8 is slowly drifting surface foam. Keep the motion code in the high
// bits in registers, so the chosen tap needs no second material lookup.
// Only the actual sea surface can supply a code, never a spray overlay.
fn surface(p:vec2i, a:f32)->u32 {
  if(a>0.) {
    if(f.tracking.x>0. && a<251.5/255. && textureLoad(seaTags,p,0).x==6u){
      let code=u32(round(a*255.));
      if(code<226u){return 6u|(code<<8u);}
      if(advanced()){
        if(code>226u){return 8u|(code<<8u);}
        if(textureLoad(tags,p,0).x==1u){return 7u;}
      }
    }
    return 4u;
  }
  let id=textureLoad(tags,p,0).x;
  if(id==5u) {
    let v=u32(round(textureLoad(scenery,p,0).a*255.));
    if(v<216u||v>254u){return ${untrackedMotion}u;}
    return 5u|(v<<8u);
  }
  return id;
}
fn surfaceZ(p:vec2i,id:u32)->f32 {
  if(id==6u||id==8u){return textureLoad(seaDepth,p,0);}
  return textureLoad(depth,p,0);
}
fn drift(code:u32,id:u32)->vec2f {
  if(id==8u){return foamDrift(code);}
  if(id==6u) {
    let k=code-1u;
    let q=vec2f(f32(k%15u),f32(k/15u))-7.;
    return q*abs(q)*.1;
  }
  if(id==5u){return leafDrift(code);}
  return vec2f(0.);
}
// Interpolate in display space without letting a previously visible frond,
// crest or silhouette leak into the background. The alpha channel holds the
// surface class, so hardware filtering here would blend invalid neighbors.
fn previousTap(p:vec2i, tag:u32)->vec4f {
  let t=textureLoad(pastColor,p,0);
  let code=u32(round(t.a*255.));
  // Never smear partially covered leaves into a solid surface or vice versa.
  if((code&79u)!=tag){return vec4f(0.);}
  if(linearLight()){return vec4f(light(t.rgb),1.);}
  return vec4f(t.rgb,1.);
}
fn previousColor(uv:vec2f, size:vec2u, tag:u32)->vec4f {
  let pos=uv*vec2f(size)-.5;
  let a=vec2i(floor(pos));
  let t=fract(pos);
  let edge=vec2i(size)-1;
  let lo=max(a,vec2i(0));
  let hi=min(a+1,edge);
  return mix(mix(previousTap(lo,tag),previousTap(vec2i(hi.x,lo.y),tag),t.x),
             mix(previousTap(vec2i(lo.x,hi.y),tag),previousTap(hi,tag),t.x),t.y);
}
${tiled ? tileLaunch : directLaunch}
  let uv=(vec2f(at)+.5)/vec2f(size);
  let px=(uv+f.jitter.xy)*r-.5;
  let a=vec2i(floor(px));
  let frac=fract(px);
${tiled ? tileTaps : directTaps}
  let scale=r.x/f32(size.x);
${spatial ? '' : `  var c:vec3f;
  if(linearLight()){
    c=encode(reconstructionFilter(light(c00.rgb),light(c10.rgb),light(c01.rgb),light(c11.rgb),frac,scale));
  }else{
    c=reconstructionFilter(c00.rgb,c10.rgb,c01.rgb,c11.rgb,frac,scale);
  }
`}  let codes=vec4u(${tiled ? 'tileCode[p00],tileCode[p10],tileCode[p01],tileCode[p11]'
    : 'surface(p00,c00.a),surface(p10,c10.a),surface(p01,c01.a),surface(p11,c11.a)'});
  let ids=codes&vec4u(15u);${spatial ? `
  var c=neuralSpatial(c00.rgb,c10.rgb,c01.rgb,c11.rgb,frac,scale,ids);` : ''}
  // Assign each input texel to the first display pixel that lands on it
  // before jitter. The step never exceeds 1, and subpixel jitter keeps
  // this owner inside the four taps, including the clamped image edges.
  let cell=floor(uv*r);
  let prior=floor((vec2f(at)-.5)/vec2f(size)*r);
  let owns=all(prior<cell);
  let tap=u32(cell.x>f32(a.x))+2u*u32(cell.y>f32(a.y));
  let p=clamp(vec2i(floor(px+.5)),vec2i(0),edge);
  let center=u32(frac.x>=.5)+2u*u32(frac.y>=.5);
  var tag=ids[center];
  var reused=false;
  var moved=false;
  // Keep edges of thin fronds only where the current pixel is predominantly
  // leaf. Only allow stationary background (codes 0 and 1) beside leaves.
  // Test full codes: moving silhouettes and invalid leaf drift also have id 0.
  let matchLeaf=ids==vec4u(5u);
  let solid=all(ids==vec4u(tag));
  var coverage=0.;
  if(advanced()&&tag==5u&&!solid&&all(matchLeaf|(codes<=vec4u(1u)))){
    let taps=vec4f(1.-frac.x,frac.x,1.-frac.x,frac.x)*vec4f(1.-frac.y,1.-frac.y,frac.y,frac.y);
    coverage=dot(select(vec4f(0.),taps,matchLeaf),vec4f(1.));
  }
  let partial=coverage>.54;
  let eligible=tag>0u&&tag!=4u&&(solid||partial);
${tiled ? `  // Solid footprints share one depth class. Mixed leaves use opaque
  // depth and replace the other taps only after writing the owner's depth.
  var depths=vec4f(tileZ[p00],tileZ[p10],tileZ[p01],tileZ[p11]);` : `  var depths=vec4f(1.);
  if(eligible){
    depths=vec4f(surfaceZ(p00,tag),surfaceZ(p10,tag),surfaceZ(p01,tag),surfaceZ(p11,tag));
  }`}
  if(owns){
    let id=ids[tap];
    var packed=0u;
    if(id>0u&&id!=4u){
      var z=depths[tap];
      if(!eligible){z=surfaceZ(vec2i(cell),id);}
      if(z<1.){packed=packDepth(viewDepth(z),id);}
    }
    textureStore(metadata,vec2i(cell),vec4u(packed,0,0,0));
  }
  if(eligible){
    if(partial){depths=select(vec4f(depths[center]),depths,matchLeaf);}
    let z0=viewDepth(min(min(depths.x,depths.y),min(depths.z,depths.w)));
    let z1=viewDepth(max(max(depths.x,depths.y),max(depths.z,depths.w)));
    // Same coarse class can still hide a different foreground.
    if(z1>=f.policy.y*.999||z1-z0>max(.025,.035*z0)){tag=0u;}
    else if(f.policy.z>0.&&(tag!=3u||f.policy.w>0.)) {
      let s=(vec2f(p)+.5)/r;
      let d=depths[center];
      // Clip-to-clip keeps island-sized world coordinates out of f32.
      // The input has w=1, so restore metres only for the depth test.
      // Smooth optical zoom changes the scale of the subpixel offset.
      // Project the output ray at the selected depth rather than adding
      // an unscaled offset in the old eye. Ordinary frames keep their
      // original arithmetic and surface velocity remains in old pixels.
      let zooming=f.policy.z<1.;
      let clip=vec4f(select(s,uv+f.jitter.xy,zooming)*2.-1.,d*2.-1.,1.);
      var old=f.oldVP*clip;
      if(tag==2u){old=f.oldHull*clip;}else if(tag==3u){old=f.oldStone*clip;}
      let previousDepth=old.w*viewDepth(d);
      let deltaPx=drift(codes[center]>>8u,tag);
      moved=any(abs(deltaPx)>vec2f(.001));
      // A fast partial leaf has no history contribution. Linear light still
      // needs the compatibility test to select the same radiance round trip.
      var leafTrust=1.;
      if(partial){
        let confidence=smoothstep(.54,.84,coverage);
        leafTrust=mix(.08,.72,confidence)*(1.-smoothstep(.5,2.,length(deltaPx)));
      }
      var prevUV=.5+.5*old.xy/max(old.w,1e-8)+uv-(s-f.jitter.xy)+deltaPx/r;
      if(zooming){prevUV=.5+.5*old.xy/max(old.w,1e-8)+deltaPx/r;}
      // Color history is in unjittered output coordinates. Depth history is
      // in the previous jittered input raster. Test depth before reading color.
      let prevMetaUV=prevUV+f.jitter.zw;
      if((leafTrust>0.||linearLight())&&old.w>0.&&abs(old.z)<=old.w&&inside(prevUV)&&inside(prevMetaUV)) {
        let m=textureLoad(pastMeta,vec2i(prevMetaUV*r),0).x;
        let tolerance=select(max(.018,.006*previousDepth),max(.026,.012*previousDepth),tag>=5u);
        if((m&15u)==tag&&abs(decodedZ(m)-previousDepth)<=tolerance) {
          let history=previousColor(prevUV,size,tag+select(0u,64u,partial));
          // Require a majority of compatible history. Reduce trust near
          // disocclusions, during quick turns and on moving shadow edges.
          if(history.a>.5) {
            var past=history.rgb/history.a;
            if(linearLight()){past=encode(past);}
            let delta=abs(c-past);
            let change=max(max(delta.r,delta.g),delta.b);
            let travel=length((prevUV-uv)*r);
            let stable=(1.-smoothstep(.018,.105,change))*(1.-.55*smoothstep(1.,14.,travel));
            // A wave's reflection need not travel with the surface. Reject
            // changes of lighting more aggressively than on rigid geometry.
            var weight=mix(.78,.56,scale*2.-1.)*stable*history.a;
            if(tag>=5u){
              weight*=select(.78,.55,tag>=6u)*(1.-smoothstep(.012,.065,change));
            }
            let hi=max(max(c00.rgb,c10.rgb),max(c01.rgb,c11.rgb));
            if(advanced()&&weight>0.){
              // Disocclusions often span just one display pixel. Fade near
              // the depth limit and reject footprints straddling old edges.
              weight*=1.-smoothstep(.35,1.,abs(decodedZ(m)-previousDepth)/tolerance);
              let metaPos=prevMetaUV*r-.5;
              let boundary=abs(fract(metaPos)-.5);
              let extent=max(boundary.x,boundary.y);
              // Beyond the fade the opposite tap would multiply by one.
              if(extent<.42&&weight>0.){
                let loc=vec2i(floor(metaPos));
                let opposite=clamp(loc+vec2i(1)-vec2i(fract(metaPos)>=vec2f(.5)),vec2i(0),edge);
                let other=textureLoad(pastMeta,opposite,0).x;
                if((other&15u)!=tag||abs(decodedZ(other)-previousDepth)>tolerance){
                  weight*=smoothstep(.04,.42,extent);
                }
              }
              if(partial){weight*=leafTrust;}
              if(tag==8u){
                // Foam can stretch or break even while the water under it
                // moves smoothly. Reject brightening, fast drift and turns.
                weight*=.62*(1.-smoothstep(.008,.038,change))*
                         (1.-smoothstep(.4,1.5,length(deltaPx)));
              }
              if(tag>=6u){
                // Sun glints and reflections can move across the flow.
                let peak=max(hi.r,max(hi.g,hi.b));
                weight*=1.-smoothstep(.83,.975,peak)*smoothstep(.004,.03,change);
              }
            }
            if(weight>0.){
              // Limit accepted history to the local range and variance.
              let lo=min(min(c00.rgb,c10.rgb),min(c01.rgb,c11.rgb));
              let mean=.25*(c00.rgb+c10.rgb+c01.rgb+c11.rgb);
              let square=.25*(c00.rgb*c00.rgb+c10.rgb*c10.rgb+c01.rgb*c01.rgb+c11.rgb*c11.rgb);
              let radius=1.35*sqrt(max(vec3f(0.),square-mean*mean))+.002;
              var limited=clamp(past,max(lo,mean-radius),min(hi,mean+radius));
              if(partial){
                // Never borrow a bright sky or dark background across a frond.
                let limit=mix(.009,.038,coverage);
                limited=clamp(limited,c-limit,c+limit);
              }
              // Offline training tap
              if(linearLight()){c=encode(mix(light(c),light(limited),weight));}
              else {c=mix(c,limited,weight);}
              reused=weight>0.;
            }else if(linearLight()){
              c=encode(light(c));
            }
          }
        }
      }
    }
  } else if(tag!=4u) {tag=0u;}
  if(scale<.65 && f.tracking.x>0. && any(ids==vec4u(4u)) &&
     all((ids==vec4u(4u))|(ids==vec4u(6u))|(ids==vec4u(7u))) &&
     any(abs(vec4f(c00.a,c10.a,c01.a,c11.a)-254./255.)<vec4f(.5/255.))){
    c=filterSunGrid(c,a,edge,scale,c00,c10,c01,c11);
  }
  // Alpha packs the surface class, reuse, motion and partial coverage.
  // Presentation can skip sharpening at reactive edges using this byte.
  textureStore(resolved,at,vec4f(c,f32(tag+select(0u,16u,reused)+select(0u,32u,moved)+select(0u,64u,partial&&tag==5u))/255.));
}`
}

export const reconstructionWGSL = reconstructionSource()

const mat = () => new Matrix4()
export function reconstruction(device, images, pending, base, composite, hull, stone, timestampWrites) {
  // An opt-in device trial. Keep ordinary play and saved presets unchanged.
  const tiled = new URLSearchParams(globalThis.location?.search).get('resolveTiles') === '1'
  let surfaceMaterial = null
  const classify = (mesh) => {
    const m = mesh.material
    if (surfaceMaterial) {
      // Blended scenery (dew, submerged air and creek flecks) also
      // replaces stencil on a surviving fragment, even without a depth
      // write. It is not the stationary background behind a leaf.
      if (mesh !== hull && mesh !== stone &&
          (m.transparent || mesh.isSkinnedMesh || mesh.userData.moving || mesh.userData.movingBranch)) return untrackedMotion
      if (m.defines?.FOLIAGE && m.depthTest && m.depthWrite && m.colorWrite && !m.transparent) return 5
    }
    return motionTag(mesh, hull, stone)
  }
  const classifySea = (mesh) => mesh.material === surfaceMaterial || mesh.userData.flowSurface ? 6 : 0
  let pipeline, uniform
  const pipelines = []
  const U = GPUTextureUsage,
    B = GPUBufferUsage
  const data = new Float32Array(60)
  const projection = mat(),
    invProjection = mat(),
    previousVP = mat(),
    prev = mat(),
    hullModel = mat(),
    stoneModel = mat()
  const position = new Vector3(),
    rotation = new Quaternion()
  const jitter = [0, 0],
    previousJitter = [0, 0],
    sequence = Array.from({ length: 32 }, (_, i) => reconstructionJitter(i, 32))
  let color = [],
    meta = [],
    aliases = [],
    bindings = [],
    groups = [],
    oldDepth = null
  let width = 0,
    height = 0,
    ow = 0,
    oh = 0,
    index = 0,
    phase = 0,
    count = 0,
    previousTime = NaN,
    previousHour = NaN,
    oldStone = null
  let jittered = false, profile = 'classic'
  const phases = () => reconstructionPhases(width, ow, profile)
  const previousProjection = mat()
  let previousZoom = NaN, previousFov = NaN
  // 0: cut, 1: ordinary continuation, .5: smooth optical zoom. Zoom
  // changes must be small, symmetric focal scales only. A projection
  // change due to aspect, near/far, FOV or lens shift still starts cold.
  const viewContinuity = (camera) => {
    if (!(position.distanceToSquared(camera.position) < 1 &&
          Math.abs(rotation.dot(camera.quaternion)) > 0.98)) return 0
    if (projection.equals(previousProjection)) return 1
    const ratio = camera.zoom / previousZoom
    if (camera.fov !== previousFov || !(ratio > 0) || ratio === 1 ||
        Math.max(ratio, 1 / ratio) > 1.08) return 0
    const a = projection.elements, b = previousProjection.elements
    if (!(Math.abs(a[0] / b[0] - ratio) <= 1e-12 &&
          Math.abs(a[5] / b[5] - ratio) <= 1e-12)) return 0
    for (let i = 0; i < 16; i++) if (i !== 0 && i !== 5 && a[i] !== b[i]) return 0
    return .5
  }
  const reset = () => {
    previousTime = NaN
    oldStone = null
    phase = 0
  }
  function release(keepOutput = false) {
    // Auto may change only the input resolution. Keep the display pair
    // and its aliases, but never sample color against a new depth grid.
    if (!keepOutput) {
      for (const t of color) t.destroy()
      color = []
      aliases = []
    }
    for (const t of meta) t.destroy()
    meta = []
    bindings = []
    groups = []
    oldDepth = null
    index = 0
    reset()
  }
  let enabled = false, nativeAA = false
  const active = () =>
    enabled && width > 0 && height > 0 && width <= ow && height <= oh && (nativeAA || width < ow || height < oh)
  function setup() {
    const rt = images.target(base)
    // Compile the learned kernel only when requested for upscaling. The
    // default resolver and Native AA keep the original program and cost.
    const spatial = profile === 'neural' && !nativeAA
    const key = Number(spatial)
    if (oldDepth === rt.stencil && groups.length && pipeline === pipelines[key]) return
    if (groups.length) release(true)
    if (!pipelines[key]) {
      const code = tiled ? reconstructionSource(true) : reconstructionWGSL
      pipelines[key] = device.createComputePipeline({
        label: spatial ? 'Cove neural spatial reconstruction' :
          tiled ? 'Cove tiled temporal reconstruction' : 'Cove conservative temporal reconstruction',
        layout: 'auto',
        compute: { module: device.createShaderModule({ code: spatial ? reconstructionSource(tiled, true) : code }) },
      })
    }
    pipeline = pipelines[key]
    uniform ??= device.createBuffer({ size: data.byteLength, usage: B.UNIFORM | B.COPY_DST })
    const sea = images.target(composite)
    oldDepth = rt.stencil
    if (!color.length) color = [0, 1].map((i) =>
      device.createTexture({
        label: 'Cove color history ' + i,
        size: [ow, oh],
        format: 'rgba8unorm',
        usage: U.STORAGE_BINDING | U.TEXTURE_BINDING | U.COPY_SRC,
      }),
    )
    meta = [0, 1].map((i) =>
      device.createTexture({
        label: 'Cove depth/class history ' + i,
        size: [width, height],
        format: 'r32uint',
        usage: U.STORAGE_BINDING | U.TEXTURE_BINDING,
      }),
    )
    if (!aliases.length) aliases = color.map((image) => {
      const t = new Texture()
      images.register(t, image)
      return t
    })
    bindings = color.map((image, i) => [
      { binding: 0, resource: { buffer: uniform } },
      { binding: 1, resource: images.texture(base.depthTexture).view },
      { binding: 2, resource: rt.stencil },
      { binding: 3, resource: images.texture(composite.texture).view },
      { binding: 4, resource: color[1 - i].createView() },
      { binding: 5, resource: meta[1 - i].createView() },
      { binding: 6, resource: image.createView() },
      { binding: 7, resource: meta[i].createView() },
      { binding: 8, resource: images.texture(base.texture).view },
      { binding: 9, resource: images.texture(composite.depthTexture ?? base.depthTexture).view },
      { binding: 10, resource: sea.stencil ?? rt.stencil },
    ])
    groups = bindings.map(entries =>
      device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries }),
    )
  }
  return {
    get active() {
      return active()
    },
    get nominalProjection() {
      return jittered ? projection : null
    },
    get bytes() {
      return active() ? historyBytes(width, height, ow, oh) : 0
    },
    get phases() { return phases() },
    get profile() { return profile },
    get tiled() { return tiled },
    setProfile(value) {
      const next = ['linear', 'advanced', 'neural'].includes(value) ? value : 'classic'
      if (next === profile) return
      profile = next
      reset()
    },
    get tracking() { return !!surfaceMaterial },
    resize(w, h, outW, outH, backgroundCopy, useHistory = true, aa = false, material = null, effectsOnly = false) {
      if (enabled === useHistory && nativeAA === aa && surfaceMaterial === material && width === w && height === h && ow === outW && oh === outH) {
        // Only secondary targets changed. Surface and depth tests still
        // apply, and the next frame must pass the normal camera-cut gates.
        if (!effectsOnly) reset()
        return
      }
      const wasActive = active()
      const sameOutput = ow === outW && oh === outH
      enabled = useHistory
      nativeAA = aa
      width = w
      height = h
      ow = outW
      oh = outH
      release(sameOutput && active())
      const tracked = active() ? material : null
      if (wasActive !== active() || surfaceMaterial !== tracked) {
        // Output-only resizes can change eligibility without reallocating
        // the input targets. Drop the old depth and write-mask descriptors.
        base.dispose()
        composite.dispose()
        surfaceMaterial = tracked
        base.motionTags = active() ? classify : null
        composite.depthTexture = tracked ? new DepthTexture(w, h, UnsignedIntType) : null
        composite.motionTags = tracked ? classifySea : null
        composite.alphaSkip = active() ? backgroundCopy : null
      }
    },
    begin(camera, time, u, sample) {
      if (!active()) return
      setup()
      projection.copy(camera.projectionMatrix)
      if (surfaceMaterial) {
        const dt = time - previousTime
        const advance = dt > 0 && dt <= 0.1 && viewContinuity(camera) ? dt : 0
        u.trackFrame.value.set(width, height, time - advance, advance)
        // A cut must seed the new view. Points behind the old eye would
        // otherwise be marked invalid for another frame even at zero drift.
        if (advance) u.trackVP.value.copy(previousVP)
        else u.trackVP.value.multiplyMatrices(projection, camera.matrixWorldInverse)
      }
      invProjection.copy(camera.projectionMatrixInverse)
      const pair = sample ?? sequence[phase++ % phases()]
      jitter[0] = pair[0] / width
      jitter[1] = pair[1] / height
      camera.projectionMatrix.elements[8] -= 2 * jitter[0]
      camera.projectionMatrix.elements[9] -= 2 * jitter[1]
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
      jittered = true
    },
    finish(camera) {
      if (!jittered) return
      camera.projectionMatrix.copy(projection)
      camera.projectionMatrixInverse.copy(invProjection)
      jittered = false
    },
    draw(time, hour, camera, inverseVP, eyeDepth, inspectInputs) {
      if (!jittered) return null
      // Underwater the background itself is optically altered. Reject
      // all history there and on the first frame back above the surface.
      const clearLens = eyeDepth < -camera.near
      const continuous =
        clearLens &&
        Number.isFinite(previousTime) &&
        time > previousTime &&
        time - previousTime <= 0.1 &&
        Math.abs(hour - previousHour) < 0.02 ? viewContinuity(camera) : 0
      // Current jittered clip → previous nominal clip. Compose in JS double
      // precision once, before rounding the relative transforms for WebGPU.
      prev.multiplyMatrices(previousVP, inverseVP).toArray(data, 0)
      rigidReprojection(prev, previousVP, hullModel, hull.matrixWorld).multiply(inverseVP).toArray(data, 16)
      rigidReprojection(prev, previousVP, stoneModel, stone.matrixWorld).multiply(inverseVP).toArray(data, 32)
      data.set([camera.near, camera.far, Number(continuous), Number(stone.visible && oldStone === stone.userData.throwSeed)], 48)
      data.set(jitter, 52)
      data.set(previousJitter, 54)
      data[56] = Number(!!surfaceMaterial)
      data[57] = Number(profile !== 'classic')
      data[58] = Number(profile === 'linear')
      device.queue.writeBuffer(uniform, 0, data)
      const pass = pending().beginComputePass({
        label: 'Cove temporal reconstruction (opt in)',
        timestampWrites: timestampWrites('reconstruction'),
      })
      pass.setPipeline(pipeline)
      pass.setBindGroup(0, groups[index])
      pass.dispatchWorkgroups(Math.ceil(ow / 8), Math.ceil(oh / 8))
      pass.end()
      // The offline verifier can replay the exact same GPU inputs at a
      // second resolution. Normal play never allocates a training buffer.
      if (inspectInputs) inspectInputs(device, pending(), data, bindings[index])
      const output = aliases[index]
      index = 1 - index
      count++
      previousTime = clearLens ? time : NaN
      previousHour = hour
      previousVP.multiplyMatrices(projection, camera.matrixWorldInverse)
      hullModel.copy(hull.matrixWorld)
      stoneModel.copy(stone.matrixWorld)
      oldStone = stone.visible ? stone.userData.throwSeed : null
      position.copy(camera.position)
      rotation.copy(camera.quaternion)
      previousProjection.copy(projection)
      previousZoom = camera.zoom
      previousFov = camera.fov
      previousJitter[0] = jitter[0]
      previousJitter[1] = jitter[1]
      return output
    },
    reset,
    dispose() {
      release()
      uniform?.destroy()
    },
    async inspect() {
      if (!groups.length) return null
      const row = Math.ceil((ow * 4) / 256) * 256
      const buffer = device.createBuffer({ size: row * oh, usage: B.MAP_READ | B.COPY_DST })
      try {
        const cmd = device.createCommandEncoder()
        cmd.copyTextureToBuffer({ texture: color[1 - index] }, { buffer, bytesPerRow: row }, [ow, oh])
        device.queue.submit([cmd.finish()])
        await buffer.mapAsync(GPUMapMode.READ)
        const a = new Uint8Array(buffer.getMappedRange()),
          tags = Array(9).fill(0),
          reuse = Array(9).fill(0),
          moved = Array(9).fill(0)
        let leafEdges = 0, edgeReuse = 0
        for (let y = 0; y < oh; y++)
          for (let x = 0; x < ow; x++) {
            const n = a[y * row + x * 4 + 3],
              tag = n & 15
            tags[tag]++
            if (n & 16) reuse[tag]++
            if (n & 32) moved[tag]++
            if (n & 64) {
              leafEdges++
              if (n & 16) edgeReuse++
            }
          }
        return {
          width: ow,
          height: oh,
          input: [width, height],
          tags,
          reuse,
          moved,
          leafEdges, edgeReuse,
          count,
          bytes: historyBytes(width, height, ow, oh),
          profile, tiled, phases: phases(), jitter: [...jitter],
        }
      } finally {
        buffer.destroy()
      }
    },
  }
}
