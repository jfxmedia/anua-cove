import { fieldDepthGLSL } from './view-distance.js'
import * as T from 'three'
import { uniform } from './atmosphere.js'
import { radianceGLSL } from './radiance.js'
import { spatialUpscale } from './spatial-upscale.js'

// Meter the complete refracted scene. The 1x1 ping-pong targets keep the
// history on the GPU. Limit the effect of a single hot specular sample.
const meter = `
uniform sampler2D source,previous;
uniform float dt,darkness;
void main(){
 float sum=0., weights=0.;
 for(int j=0;j<12;j++) for(int i=0;i<16;i++){
  vec2 p=(vec2(float(i),float(j))+.5)/vec2(16.,12.);
  vec2 r=p-.5;
  float weight=1.-1.88*dot(r,r);
  vec3 color=readLight(texture2D(source,p).rgb);
  float luma=dot(color,vec3(.2126,.7152,.0722));
  sum+=weight*log2(mix(.012,.0008,darkness)+min(1.68,luma));
  weights+=weight;
 }
 // Leave a daylight path in shade even after the eye has adapted.
 // Preserve the extra range needed for moonlit paths.
 float avg=sum/weights;
 float target=clamp((log2(.213)-avg)*.34,-.31,mix(.69,.87,darkness));
 target+=darkness*(.24+2.19*smoothstep(6.99,9.37,-avg));
 float last=dot(texture2D(previous,vec2(.5)).rg,vec2(5.,5./255.))-1.;
 float value=dt<0.?target:mix(last,target,1.-exp(-dt*(last>target?3.1:mix(1.05,.67,darkness))));
 float e=51.*(value+1.);
 gl_FragColor=vec4(floor(e)/255.,fract(e),0.,1.);
}`

// The scene stores compressed radiance in RGBA8. Extract individual
// highlights before downsampling: bilinear filtering encoded samples first
// would mix a tiny wet glint with dark foliage and suppress its contribution.
// Each output covers the exact area of the source image even at odd sizes.
const extractHalo = `
uniform sampler2D source;
uniform vec2 destination;
varying vec2 coord;
vec3 glint(ivec2 pixel){
 vec3 c=readLight(texelFetch(source,pixel,0).rgb);
 float l=dot(c,vec3(.2126,.7152,.0722));
 return c*(smoothstep(.93,2.8,l)*min(1.,13./max(l,.001)));
}
void main(){
 ivec2 src=textureSize(source,0),dst=ivec2(destination);
 ivec2 cell=clamp(ivec2(coord*destination),ivec2(0),dst-ivec2(1));
 vec3 c=vec3(0.);
 // Most native display extents have exactly 2x2 footprints.
 // This needs four unfiltered texel reads rather than nine bilinear taps.
 if(all(equal(src,2*dst))){
  ivec2 p=2*cell;
  c=.25*(glint(p)+glint(p+ivec2(1,0))+glint(p+ivec2(0,1))+glint(p+ivec2(1,1)));
 }else{
  // Work in integer destination units. The final odd source column
  // or row contributes proportionally instead of duplicating an edge.
  ivec2 lo=cell*src,hi=(cell+ivec2(1))*src;
  ivec2 first=lo/dst,end=(hi+dst-ivec2(1))/dst;
  // Ratio 2: up to 3x3 source texels; compact ratio 3: up to 4x4.
  // Source extents are clamped by the exact last-cell boundary.
  for(int y=first.y;y<end.y;y++){
   float wy=float(min(hi.y,(y+1)*dst.y)-max(lo.y,y*dst.y));
   for(int x=first.x;x<end.x;x++){
    float wx=float(min(hi.x,(x+1)*dst.x)-max(lo.x,x*dst.x));
    c+=wx*wy*glint(ivec2(x,y));
   }
  }
  c/=float(src.x)*float(src.y);
 }
 gl_FragColor=vec4(storeLight(c),1.);
}`

// Spread the isolated highlights at the next scales without another
// nonlinear threshold. Retain the normalized tent and existing footprint.
const spread = `
uniform sampler2D source;
uniform vec2 pixel;
varying vec2 coord;
vec3 tap(vec2 offset){
 return readLight(texture2D(source,coord+offset*pixel).rgb);
}
void main(){
 vec3 c=tap(vec2(0.))*4.;
 c+=2.*(tap(vec2(1.,0.))+tap(vec2(-1.,0.))+tap(vec2(0.,1.))+tap(vec2(0.,-1.)));
 c+=tap(vec2(1.,1.))+tap(vec2(-1.,-1.))+tap(vec2(-1.,1.))+tap(vec2(1.,-1.));
 gl_FragColor=vec4(storeLight(c*.0625),1.);
}`

// Optional camera reprojection at display resolution. Store logarithmic
// scene distance in alpha. The opaque depth buffer does not track moving
// water or blades, so limit history to matching, locally plausible colors.
export const resolveHistory = fieldDepthGLSL + `
uniform sampler2D source,depth,history;
uniform vec2 texelStep,clip;
uniform mat4 reprojection;
uniform float blend;
varying vec2 coord;
float distanceCode(float d){
 return fieldDepth(clip.x*clip.y/(clip.y+clamp(d,0.,1.)*(clip.x-clip.y)));
}
void main(){
 vec3 c=texture2D(source,coord).rgb;
 float d=texture2D(depth,coord).r;
 float code=distanceCode(d);
 // A first frame, camera cut or long frame has no reusable history.
 // Keep writing the alpha depth code, but skip the five colour reads
 // that could only be multiplied by zero. These targets have one mip.
 gl_FragColor=vec4(c,code);
 if(blend<=0.)return;
 vec4 p=reprojection*vec4(coord*2.-1.,2.*d-1.,1.);
 if(p.w<=0.)return;
 vec3 q=.5+.5*p.xyz/max(p.w,.00001);
 if(any(lessThan(q,vec3(0.)))||any(greaterThan(q,vec3(1.))))return;
 vec4 old=textureLod(history,q.xy,0.);
 float weight=blend;
 weight*=1.-smoothstep(.003,.013,abs(distanceCode(q.z)-old.a));
 weight*=1.-smoothstep(.025,.12,length(c-old.rgb));
 // Disocclusions and mismatched moving water/foliage also reject
 // history. The local colour clamp matters only if it contributes.
 if(weight<=0.)return;
 vec2 dx=vec2(texelStep.x,0.),dy=vec2(0.,texelStep.y);
 vec3 w=textureLod(source,coord-dx,0.).rgb,e=textureLod(source,coord+dx,0.).rgb;
 vec3 n=textureLod(source,coord+dy,0.).rgb,s=textureLod(source,coord-dy,0.).rgb;
 vec3 lo=min(min(w,e),min(n,s)),hi=max(max(w,e),max(n,s));
 vec3 limited=clamp(old.rgb,min(lo,c),max(hi,c));
 gl_FragColor=vec4(mix(c,limited,weight),code);
}`

// The eye target is a single nearest-filtered texel. Evaluate its gain and
// night desaturation once per full-screen vertex, not per displayed pixel.
// A flat varying keeps the exact same value throughout each triangle.
const finishVertex = `
uniform sampler2D exposureMap;
varying vec2 coord;
flat varying vec2 adaptation;
void main(){
 coord=uv;
 gl_Position=vec4(position.xy,0.,1.);
 float stops=dot(textureLod(exposureMap,vec2(.5),0.).rg,vec2(5.,5./255.))-1.;
 adaptation=vec2(exp2(stops),.20*smoothstep(.92,3.,stops));
}`
const finish = `
uniform sampler2D source,smallHalo,wideHalo;
uniform vec2 texelStep,displayStep;
uniform float sharpen,sharpness;
uniform vec2 haloGain;
uniform bool temporal;
varying vec2 coord;
flat varying vec2 adaptation;
vec3 srgb(vec3 c){
 return mix(c*12.92,1.055*pow(max(vec3(0.),c),vec3(1./2.4))-.055,step(.0031308,c));
}
// Reconstruct the smaller linear-filtered image in compressed radiance.
// Weight the two axes independently. Avoid halos along high contrast
// leaf edges and cap the correction at the local colour range.
#ifdef SPATIAL_UPSCALE
${spatialUpscale}
#endif
vec3 reconstruct(vec3 c){
 if(sharpen<=0.)return c;
 #ifdef SPATIAL_UPSCALE
  return spatialReconstruct(c);
 #else
 vec2 dx=vec2(texelStep.x,0.),dy=vec2(0.,texelStep.y);
 vec3 w=texture2D(source,coord-dx).rgb,e=texture2D(source,coord+dx).rgb;
 vec3 n=texture2D(source,coord+dy).rgb,s=texture2D(source,coord-dy).rgb;
 vec3 luma=vec3(.2126,.7152,.0722);
 vec2 edge=abs(vec2(dot(e-w,luma),dot(n-s,luma)));
 vec2 gain=sharpen/(1.+edge*4.);
 vec3 lifted=c+gain.x*(c-.5*(e+w))+gain.y*(c-.5*(n+s));
 vec3 lo=min(min(w,e),min(n,s)),hi=max(max(w,e),max(n,s));
 return clamp(lifted,min(lo,c),max(hi,c));
 #endif
}
// User sharpness is separate from the built-in low-resolution lift.
// Work in linear light, one display pixel from the centre, and never
// feed this correction back into the meter, bloom or temporal history.
vec3 displayDetail(vec3 c,float flags){
 if(sharpness<=0.)return c;
 // The temporal image is sampled at display texel centres. Skip four
 // neighbours on silhouettes, spray, rejected foam and partial leaves.
 if(temporal){
   int code=int(flags*255.+.5);
   int surface=code&15;
   if(surface==0||surface==4||(code&64)!=0)return c;
 }
 vec2 dx=vec2(displayStep.x,0.),dy=vec2(0.,displayStep.y);
 vec3 w=readLight(textureLod(source,coord-dx,0.).rgb);
 vec3 e=readLight(textureLod(source,coord+dx,0.).rgb);
 vec3 n=readLight(textureLod(source,coord+dy,0.).rgb);
 vec3 s=readLight(textureLod(source,coord-dy,0.).rgb);
 vec3 lo=min(c,min(min(w,e),min(n,s))),hi=max(c,max(max(w,e),max(n,s)));
 vec3 luma=vec3(.2126,.7152,.0722);
 // Fade out on high contrast silhouettes and glints. Limit the change
 // to 12% of local brightness and keep each channel inside its range.
 float contrast=dot(hi-lo,luma)/max(.01,dot(hi,luma));
 float detail=dot(c-.25*(w+e+n+s),luma)/max(.01,dot(c,luma));
 float gain=sharpness*(1.-smoothstep(.3,.9,contrast));
 return clamp(c*(1.+gain*clamp(detail,-.12,.12)),lo,hi);
}
void main(){
 vec4 tap=texture2D(source,coord);
 vec3 c=displayDetail(readLight(reconstruct(tap.rgb)),tap.a);
 vec3 tight=readLight(texture2D(smallHalo,coord).rgb);
 vec3 wide=readLight(texture2D(wideHalo,coord).rgb);
 // Scatter only the thresholded, bounded scene radiance. Leave source
 // contrast intact; postprocessing never makes wet diffuse material emit.
 c=(c*.985+tight*haloGain.x+wide*haloGain.y)*adaptation.x;
 // Soft toe, steeper middle grey and a long shoulder. The small
 // cross-channel component keeps bright highlights from going neon.
 float l=dot(c,vec3(.2126,.7152,.0722));
 c=mix(c,vec3(l),.14*smoothstep(1.35,5.5,l)+adaptation.y*(1.-smoothstep(.035,.18,l)));
 vec3 film=(c*(1.34*c+.161))/(c*(1.34*c+.622)+.22);
 vec3 encoded=srgb(film);
 float dither=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5;
 gl_FragColor=vec4(encoded+dither/255.,1.);
}`
// Existing climate reservoirs are continuous at rain onset and after a
// shower. Only adjust the scattering of already bright incident light;
// do not use wetness as emission or mistake ambient haze for a light source.
export function bloomGains(rainState, forestWeather, darkness, out = new T.Vector2()) {
  const unit = x => Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : 0
  const rain = unit(rainState?.x), leaf = unit(rainState?.y), ground = unit(rainState?.z)
  const cloud = unit(forestWeather?.w)
  const fog = unit(forestWeather?.y), dew = unit(forestWeather?.x)
  const day = 1 - unit(darkness) * .65
  const wet = Math.max(leaf, dew * .45)
  // A dry clear day favours a restrained tight lens halo. Rain scatters
  // more widely; wet foliage remains glossy briefly after rain, and fog
  // can linger over a wet floor. Dense cloud reduces direct highlights
  // in the scene already: keep the gain change small and continuous.
  const tight = .054 + .009 * wet * day
  const wide = .010 + (.011 * fog + .006 * rain + .003 * ground) * day * (1 - .25 * cloud)
  return out.set(tight, wide)
}

export function exposure(compact, darkness = uniform(0), projection = null, spatial = false, climate = null) {
  const make = (filter = T.LinearFilter) =>
    new T.WebGLRenderTarget(1, 1, { depthBuffer: false, minFilter: filter, magFilter: filter })
  const camera = new T.Camera(),
    quad = new T.PlaneGeometry(2, 2)
  const materials = [],
    targets = []
  function pass(shader, uniforms, defines = {}, vertexShader = 'varying vec2 coord; void main(){coord=uv; gl_Position=vec4(position.xy,0.,1.);}') {
    const mat = new T.ShaderMaterial({
      defines,
      uniforms,
      depthTest: false,
      depthWrite: false,
      vertexShader,
      fragmentShader: radianceGLSL + shader,
    })
    materials.push(mat)
    const scene = new T.Scene(),
      mesh = new T.Mesh(quad, mat)
    mesh.frustumCulled = false
    scene.add(mesh)
    return (renderer, output) => {
      renderer.setRenderTarget(output)
      renderer.render(scene, camera)
    }
  }
  const composite = make()
  // Keep only the nearest water face when looking across a steep roller.
  composite.depthBuffer = true
  const source = uniform(composite.texture)
  let old = make(T.NearestFilter),
    next = make(T.NearestFilter),
    last = -1
  const eye = { source, darkness, previous: uniform(old.texture), dt: uniform(-1) }
  const measure = pass(meter, eye)
  let input = composite
  for (let i = 0; i < 4; i++) {
    const out = make()
    const pixel = uniform(new T.Vector2())
    const run = i === 0
      ? pass(extractHalo, { source: uniform(input.texture), destination: pixel })
      : pass(spread, { source: uniform(input.texture), pixel })
    targets.push({ out, pixel, run })
    input = out
  }
  const screen = {
    texelStep: uniform(new T.Vector2()),
    displayStep: uniform(new T.Vector2()),
    sharpen: uniform(0),
    sharpness: uniform(0),
    haloGain: uniform(new T.Vector2(.054,.010)),
    temporal: uniform(false),
    source: uniform(composite.texture),
    exposureMap: uniform(old.texture),
    smallHalo: uniform(targets[1].out.texture),
    wideHalo: uniform(targets[3].out.texture),
  }
  const develop = pass(finish, screen, spatial ? { SPATIAL_UPSCALE: 1 } : {}, finishVertex)
  const history = projection && {
    source,
    depth: projection.depth,
    clip: projection.clip,
    texelStep: screen.texelStep,
    history: uniform(composite.texture),
    reprojection: uniform(new T.Matrix4()),
    blend: uniform(0),
  }
  const resolve = history && pass(resolveHistory, history)
  const previousVP = history && new T.Matrix4()
  const position = history && new T.Vector3()
  const rotation = history && new T.Quaternion()
  let back,
    front,
    valid = false
  function releaseHistory() {
    back?.dispose()
    front?.dispose()
    back = front = null
    valid = false
    screen.source.value = composite.texture
    if (history) history.history.value = composite.texture
  }
  return {
    composite,
    get spatial() { return spatial },
    get spatialActive() { return spatial && screen.sharpen.value > 0 },
    get temporal() {
      return !!back
    },
    setSharpness(fraction) {
      screen.sharpness.value = Number.isFinite(fraction) ? Math.max(0, Math.min(1, fraction)) : 0
    },
    resize(width, height, outputWidth = width, outputHeight = height) {
      composite.setSize(width, height)
      screen.texelStep.value.set(1 / width, 1 / height)
      screen.displayStep.value.set(1 / outputWidth, 1 / outputHeight)
      const ratio = Math.min(width / outputWidth, height / outputHeight)
      releaseHistory()
      if (history && ratio < 1) {
        back = make()
        front = make()
        back.setSize(outputWidth, outputHeight)
        front.setSize(outputWidth, outputHeight)
      }
      screen.sharpen.value = Math.min(0.42, (1 - ratio) * 1.6)
      let w = width,
        h = height
      for (const [i, { out, pixel }] of targets.entries()) {
        const downsample = i === 0 ? (compact ? 3 : 2) : 2
        // Keep target costs proportional to the internal render size.
        // The first filter covers the source pixels; later offsets follow
        // the display scale instead of doubling in screen space at 50%.
        const step = 1.31 * Math.max(.5, Math.min(1, ratio))
        if (i !== 0) pixel.value.set(step / w, step / h)
        w = Math.ceil(w / downsample)
        h = Math.ceil(h / downsample)
        if (i === 0) pixel.value.set(w, h)
        out.setSize(w, h)
      }
    },
    render(renderer, t, view, reconstructed = null) {
      bloomGains(climate?.rainState.value, climate?.forestWeather.value, darkness.value, screen.haloGain.value)
      eye.dt.value = last < 0 || t < last ? -1 : Math.min(1, t - last)
      last = t
      eye.previous.value = old.texture
      measure(renderer, next)
      screen.exposureMap.value = next.texture
      const swap = old
      old = next
      next = swap
      for (const { out, run } of targets) run(renderer, out)
      if (back) {
        const reuse =
          valid &&
          eye.dt.value > 0 &&
          eye.dt.value <= 0.1 &&
          position.distanceToSquared(view.position) < 1 &&
          Math.abs(rotation.dot(view.quaternion)) > 0.98
        history.blend.value = reuse ? 0.55 : 0
        if (reuse) history.reprojection.value.multiplyMatrices(previousVP, projection.eyeToWorld.value)
        else history.reprojection.value.identity()
        history.history.value = reuse ? back.texture : composite.texture
        resolve(renderer, front)
        screen.source.value = front.texture
        previousVP.multiplyMatrices(view.projectionMatrix, view.matrixWorldInverse)
        position.copy(view.position)
        rotation.copy(view.quaternion)
        valid = true
        const swap = back
        back = front
        front = swap
      }
      if (!reconstructed) return develop(renderer, null)
      // Meter and spread still read the scene. The reconstruction is at
      // display resolution and already filtered, so skip the low-res lift.
      const sharpen = screen.sharpen.value
      screen.temporal.value = true
      screen.source.value = reconstructed
      screen.sharpen.value = 0
      try {
        develop(renderer, null)
      } finally {
        screen.temporal.value = false
        screen.source.value = composite.texture
        screen.sharpen.value = sharpen
      }
    },
    reset() {
      valid = false
      last = -1
    },
    dispose() {
      releaseHistory()
      quad.dispose()
      for (const m of materials) m.dispose()
      for (const item of targets) item.out.dispose()
      composite.dispose()
      old.dispose()
      next.dispose()
    },
  }
}
