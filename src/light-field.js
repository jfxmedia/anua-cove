import { fieldDepthGLSL } from './view-distance.js'
import * as T from 'three'
import { climateGLSL } from './crown-cover.js'
import { brushGLSL } from './brush.js'
import { uniform } from './atmosphere.js'
import { radianceGLSL } from './radiance.js'
import { shaftsGLSL } from './sun-shafts.js'
import { contactGLSL } from './contact-light.js'

// Reconstruct view-space geometry from the actual eye depth. Shade intersections
// below the shadow-map texel size, then integrate sunlight through the canopy
// along the same ray. RG holds occlusion and light, B holds logarithmic depth and A is fog extinction.
const evaluate =
  radianceGLSL +
  brushGLSL +
  climateGLSL +
  fieldDepthGLSL +
  `
uniform sampler2D grit;
uniform float t,humidity;
uniform vec4 forestWeather;
uniform vec2 mistTravel;
uniform bool phoneEffects;
uniform vec4 focus;
uniform vec3 heels[2];
uniform sampler2D depth;
uniform highp sampler2DShadow shadowTex,movingTex;
uniform mat4 lightVP,fixedVP;
uniform vec2 size,clip;
// Inverse projected extents and the current off-axis lens shift.
uniform vec4 tanFov;
uniform vec3 sun;
${shaftsGLSL}
varying vec2 coord;
uniform float depthBelowSurface;
float eyeDepth(vec2 at){
 float raw=texture2D(depth,at).x;
 return clip.x*clip.y/(clip.y+raw*(clip.x-clip.y));
}
vec3 eyePoint(vec2 at){
 return eyeDepth(at)*vec3((2.*at-1.+tanFov.zw)*tanFov.xy,-1.);
}
#ifdef CONTACT
${contactGLSL}
#endif
vec3 nearer(vec3 a,vec3 b){return abs(a.z)<abs(b.z)?a:b;}
void main(){
 vec2 px=1./size;
 vec2 st=(floor(coord*size)+.5)*px;
 vec3 p=eyePoint(st);
 float z=-p.z;
 float dither=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
 float ao=0.;
 #ifdef CONTACT
  localReturn=vec4(.0);
  // The hemisphere trace ends at 26 m; contact rays at 16 m.
  // Do not calculate the four neighboring depths beyond both reaches.
  if(z<26.){
   // Pick short differences on each side of a depth discontinuity.
   vec3 h=nearer(eyePoint(st+vec2(px.x,0.))-p,p-eyePoint(st-vec2(px.x,0.)));
   vec3 v=nearer(eyePoint(st+vec2(0.,px.y))-p,p-eyePoint(st-vec2(0.,px.y)));
   vec3 n=normalize(cross(h,v));
    float raw=traceHemispheres(st,p,n,fract(dither+newAngle));
    // A heel is much thinner than the default 22.5 cm depth slab.
    // Limit excess occlusion near either moving foot before reprojection.
    // World distances keep the footprint stable as the camera zooms.
    if(focus.w>.5 && z<10.){
     vec3 w=cameraPosition+transpose(mat3(viewMatrix))*p;
     vec3 a=w-heels[0],b=w-heels[1];
     float d2=min(dot(a,a),dot(b,b));
     raw*=mix(.39,1.,smoothstep(.008,.061,d2));
    }
    ao=stabilize(raw,st,p);
    float shadow=0.;
    if(z<16. && sun.y>0.){
     shadow=sunContact(p,n,st,fract(dither*7.17))*smoothstep(.0,.115,sun.y);
    }
    localReturn=vec4(shadow,.0,.0,.0);
  }
 #endif
 vec3 viewRay=normalize(transpose(mat3(viewMatrix))*p);
 // The opaque depth can be a reef or sky behind the sea. End the air
 // path at mean sea level even where the sea mesh has yet to be drawn.
 float limit=length(p);
 if(viewRay.y<0.)limit=min(limit,max(0.,cameraPosition.y)/(-viewRay.y));
 float farT=min(23.,limit);
 float lit=0.,fog=0.;
 vec3 from=(lightVP*vec4(cameraPosition,1.)).xyz*.5+.5;
 vec3 ray=mat3(lightVP)*viewRay*.5*farT;
 vec3 stoneOrigin=(fixedVP*vec4(cameraPosition,1.)).xyz*.5+.5;
 vec3 stoneRay=mat3(fixedVP)*viewRay*.5*farT;
 // Integrate the moving vapor along the view ray up to the nearest
 // opaque surface. The shelter of the trees holds more mist at dawn.
 // Integrate the same distance and optical density at every quality.
 // On handhelds keep the full sample budget in dense morning mist.
 int taps=phoneEffects && forestWeather.y<.32?min(20,SUN_TAPS):SUN_TAPS;
 float stepM=farT/float(taps);
 float mu=dot(sun,viewRay);
 float mistLoad=forestWeather.y;
 float dew=forestWeather.x;
 float ventilation=forestWeather.z;
 float rain=rainState.x;
 float suspension=.028+.24*mistLoad+.035*dew;
 // Hygroscopic haze thickens in humid air. Wet ground sustains the
 // low veil while a passing bank breaks up. Match the rain curtain's
 // optical depth per metre so heavy rain shortens the visible path.
 float aerosol=.00032+.00115*humidity+.0014*mistLoad+.00065*rainState.z;
 float rainLoss=rain*(.0035+.006*rain);
 float extinction=aerosol+rainLoss;
 float daylight=smoothstep(.0,.085,solar.y);
 vec2 start=cloudChart(cameraPosition);
 vec2 slope=cloudChart(cameraPosition+viewRay)-start;
 vec3 gaps=vec3(0.);
 if(daylight>0. && depthBelowSurface<0.){
   gaps=vec3(shaftGap(start),shaftGap(start+slope*(.5*farT)),shaftGap(start+slope*farT));
 }
 // Henyey-Greenstein forward scattering, g=.58, with a diffuse floor.
 // A low sun has a longer path through the rain curtain. The effective
 // 45 m wet depth is a local shower approximation, separate from cloud.
 float incident=daylight*exp(-45.*rainLoss/max(.22,sun.y));
 float phase=incident*(.088+.254/pow(max(.15,1.3364-1.16*mu),1.5));
 // Open air varies more slowly than the sheltered eddies. Only consult
 // the caster maps once per group in clearings. Keep the dense march
 // and its full temporal resolution wherever the canopy holds mist.
 int stride=SUN_TAPS==14?2:5;
 float groupM=stepM*float(stride);
 float groupThrough=exp(-groupM*extinction);
 float airGain=.58*phase*(1.-groupThrough);
 float airThrough=1.;
 // Preserve contact shading underwater. Above water use world-space
 // heights so a descending ray can enter the forest partway along its path.
 if(depthBelowSurface<0.)for(int i=0;i<taps;i++){
  float along=(float(i)+dither)/float(taps);
  vec3 sampleP=from+along*ray;
  vec3 w=cameraPosition+along*farT*viewRay;
  if(w.y<0. && viewRay.y<=0.)break;
  vec4 climate=forestClimate(w.xz);
  float garden=climate.a*smoothstep(.03,.68,climate.r);
  if(i%stride==0 && airGain>.00001){
    float u=(float(i)+dither*float(stride))/float(taps);
    vec3 mp=from+u*ray;
    float edge=max(abs(mp.x-.5),abs(mp.y-.5));
    float gap=nearGap(gaps,u);
    if(gap>.0){
     float shadow=1.;
     if(edge<.45)shadow=mix(shaftVisibility(stoneOrigin+u*stoneRay,mp),1.,smoothstep(.35,.45,edge));
     lit+=airGain*airThrough*(1.-fog)*shadow*gap;
    }
    airThrough*=groupThrough;
  }
  if(garden<.002 || w.y>=climate.g)continue;
  float inside=1.-smoothstep(.35,.45,max(abs(sampleP.x-.5),abs(sampleP.y-.5)));
  float bed=climate.b;
  // Retain the quarter-metre cove survey beside the winding creek.
  float local=1.-smoothstep(.86,.99,max(abs(w.x)/48.,abs(w.z-18.)/52.));
  if(local>0.)bed=mix(bed,forestFloor(w.xz),local*(1.-smoothstep(4.,5.,bed)));
  float alt=w.y-bed;
  garden*=smoothstep(0.,2.8,climate.g-w.y)*smoothstep(-.15,.24,alt);
  if(garden<.002)continue;
  float blanket=0.,shaft=1.;
  {
    vec2 offset=w.xz-mix(cameraPosition.xz,focus.xz,focus.w);
    float disturbed=1.-smoothstep(.025,.39,dot(offset,offset));
    vec2 drift=w.xz-mistTravel;
    float curl=textureLod(grit,drift*.066+vec2(.063,.12)*w.y,2.).r;
    vec2 uv=drift*.127+vec2(w.y*.23+curl*.2,alt*.18-.021*t);
    float thread=textureLod(grit,uv,2.).r;
    float density=smoothstep(.355,.689,curl*.58+thread*.42);
    // Cold humid air collects in hollows first and deepens in calm weather.
    // The same patch can lift into the lower branches, then break apart.
    float mixed=ventilation*(1.-.72*climate.r);
    float depthM=.48+1.32*mistLoad*garden+.39*curl;
    float heightFalloff=exp(-max(0.,alt-.25)/depthM)*smoothstep(-.21,.16,alt);
    float low=heightFalloff*(.06+1.62*density*density)*(1.-.82*disturbed);
    // Keep shafts in pockets of suspended moisture, strongest near dawn.
    float veil=(.063+.39*density*density)*(1.-smoothstep(1.55,5.8+4.*mistLoad,alt));
    blanket=garden*(low+veil)*smoothstep(.48,2.4,along*farT)*(1.-.49*mixed);
    shaft=mix(1.,mix(.42,1.28+.64*dew,density),garden)*
      (.17+.12*humidity+.71*mistLoad+.25*rainState.z+.35*rain);
  }
  // Integrate extinction in metres. Only residual humidity remains at noon.
  float thickness=1.-exp(-suspension*blanket*stepM*(.32+.16*humidity));
  float beam=garden*smoothstep(.18,1.5,alt)*(1.-smoothstep(6.,13.,alt));
  // Outside the shared map footprint we know the amount of mist, but
  // have no evidence of a clear path to the sun. Fade direct light out.
  float gap=nearGap(gaps,along);
  if(inside*gap>0. && (beam>0. || thickness>0.)){
   float light=inside*gap*shaftVisibility(stoneOrigin+along*stoneRay,sampleP);
   lit+=light*phase*(beam*shaft*stepM*.011+thickness*(1.95+.23*phase))*(1.-fog)*airThrough;
  }
  fog+=thickness*(1.-fog);
 }
 // Beyond the local shadows only the broader cloud openings remain
 // resolved. Keep the scatter below the cloud base, shorten steep paths
 // as they leave the humid boundary layer, and stop at three optical depths.
 if(limit>23. && phase>0. && depthBelowSurface<0.){
   float reach=min(480./(1.+2.2*max(0.,viewRay.y)),3./extinction);
   float span=min(limit,reach)-23.;
   float tail=coastalShaft(start+23.*slope,slope,span,extinction,dither);
   lit+=.58*phase*airThrough*(1.-fog)*tail;
 }
 gl_FragColor=vec4(ao,sqrt(min(lit,1.)),fieldDepth(z),min(.72,fog));
}`

// The same response is used for the opaque view and the refracted sea floor.
const fieldFilter = fieldDepthGLSL + `
uniform sampler2D extraLight;
uniform sampler2D lightField;
uniform vec2 lightPixel;
uniform bool phoneEffects;

// Resolve the four enclosing texels on phones. Use one contact gather
// at their shared corner. Match each depth before interpolation, including
// at clamped borders. A foreground silhouette may borrow mist density,
// but must never inherit a sunbeam from a longer ray behind it.
vec3 gatherPhone(vec2 grid,float logDepth,bool contact,out float detail){
 vec2 cell=floor(grid-.5),f=grid-.5-cell;
 vec2 corner=(cell+1.)*lightPixel;
 vec2 h=.5*lightPixel;
 vec4 a=textureLod(lightField,corner-h,0.);
 vec4 b=textureLod(lightField,corner+vec2(h.x,-h.y),0.);
 vec4 c=textureLod(lightField,corner+vec2(-h.x,h.y),0.);
 vec4 d=textureLod(lightField,corner+h,0.);
 vec4 spatial=vec4(1.-f.x,f.x,1.-f.x,f.x)*vec4(1.-f.y,1.-f.y,f.y,f.y);
 vec4 dz=logDepth-vec4(a.b,b.b,c.b,d.b);
 vec4 w=spatial*(1.-smoothstep(.0022,.013,abs(dz)));
 float total=dot(w,vec4(1.));
 vec4 weights=w/(total+.0001);
 vec4 light=vec4(a.g,b.g,c.g,d.g),fog=vec4(a.a,b.a,c.a,d.a);
 vec2 air=vec2(dot(weights,light),dot(weights,fog));
 if(total<.09){
   vec4 range=max(vec4(.025),1.-3.2*abs(dz));
   vec4 veil=spatial*range*range;
   vec4 paths=veil*clamp(1.+5.2*dz,.025,1.)/dot(veil,vec4(1.));
   air=mix(vec2(0.,dot(paths,fog)),air,smoothstep(0.,.09,total));
 }
 detail=0.;
 if(contact)detail=dot(weights,textureGather(extraLight,corner,0).wzxy);
 return vec3(dot(weights,vec4(a.r,b.r,c.r,d.r)),air);
}

// Match depths before interpolation. Avoid sampling across the silhouette
// of a palm or the traveler even when the second layer is just behind it.
vec3 gatherLocal(vec2 uv,float logDepth,out float detail){
 vec2 grid=uv/lightPixel;
 vec2 origin=floor(grid)+.5;
 vec3 sum=vec3(0.);
 vec2 veil=vec2(0.);
 detail=0.;
 // sunContact reaches 16 m. Beyond that encoded depth, allow half
 // an RGBA8 step and the full depth filter before skipping all nine
 // contact reads. The atmospheric terms still need every field tap.
 bool contact=logDepth<log2(17.)*.11+.5/255.+.013;
 if(phoneEffects)return gatherPhone(grid,logDepth,contact,detail);
 // The spatial Gaussian separates exactly. Share the three weights
 // on each axis across all nine taps, keeping the per-tap depth test.
 vec3 dx=(origin.x-grid.x)+vec3(-1.,0.,1.);
 vec3 dy=(origin.y-grid.y)+vec3(-1.,0.,1.);
 vec3 wx=exp2(-.91*dx*dx),wy=exp2(-.91*dy*dy);
 // Four gathers cover the same 3x3 contact field, including clamped
 // borders. At a texel boundary WGSL returns the lower row in xy
 // and the upper row in wz. Store rows as columns for GLSL indexing.
 mat3 contacts=mat3(0.);
 if(contact){
   vec2 corner=(origin-.5)*lightPixel;
   vec4 a=textureGather(extraLight,corner,0);
   vec4 b=textureGather(extraLight,corner+vec2(lightPixel.x,0.),0);
   vec4 c=textureGather(extraLight,corner+vec2(0.,lightPixel.y),0);
   vec4 d=textureGather(extraLight,corner+lightPixel,0);
   contacts=mat3(vec3(a.wz,b.z),vec3(a.xy,b.y),vec3(c.xy,d.y));
 }
 float total=.0001;
 for(int i=0;i<9;i++){
  vec2 off=origin+vec2(i%3-1,i/3-1);
  vec2 tap=off*lightPixel;
  vec4 q=textureLod(lightField,tap,0.);
  float spatial=wx[i%3]*wy[i/3];
  float dz=logDepth-q.b;
  float w=spatial*(1.-smoothstep(.0022,.013,abs(dz)));
  // Subpixel leaflets can miss all nine depth matches. The *air*
  // along adjacent rays still overlaps. Accumulate a broader estimate
  // from those same taps, attenuating paths cut short by a near leaf.
  float sharedPath=clamp(1.+5.2*dz,.025,1.);
  float range=max(.025,1.-3.2*abs(dz));
  veil+=vec2(q.a*sharedPath,1.)*(spatial*range*range);
  sum+=w*q.rga;
  detail+=w*contacts[i/3][i%3];
  total+=w;
 }
 detail/=total;
 vec3 resolved=sum/total;
 // Only diffuse mist can cross a depth discontinuity, as on phones.
 resolved.yz=mix(vec2(0.,veil.x/max(veil.y,.00001)),resolved.yz,smoothstep(.0001,.09,total));
 return resolved;
}
`
export const resolveLight =
  fieldFilter +
  `
vec3 localLight(vec4 surface,vec2 uv,float z,vec3 sunlight){
 float logDepth=fieldDepth(z);
 vec3 r;
 vec3 color=readLight(surface.rgb);
  float shadow;
  r=gatherLocal(uv,logDepth,shadow);
  float lum=dot(color,vec3(.2126,.7152,.0722));
  // MSAA foliage keeps the coverage channel. Estimate the indirect share
  // from the brightness of its thin, transmitting tissue.
  float share=surface.a>.84?mix(.84,.19,smoothstep(.014,.19,lum)):min(1.,surface.a*1.25);
  // Layered leaves trap more diffuse light at contact. Preserve the
  // directional sunflecks and keep the depth-aware silhouette filter.
  float ao=r.x;
  if(surface.a>.84)ao+=.29*ao*(1.-ao)*share;
  vec3 albedo=clamp(color*(.59+2.66*share),vec3(0.),vec3(.88));
  // A pale surface returns more of the blocked diffuse energy than dark
  // humus. Do not multiply direct sun or its sharp reflections by AO.
  vec3 loss=vec3(ao)*(1.-albedo*.46)*share;
  color*=max(vec3(.065),1.-loss-(1.-share)*shadow*.86);
 // The green channel already includes cloud and caster transmission.
 vec3 diffuse=mix(vec3(.074,.107,.132),vec3(.109,.086,.066),clamp((sunlight.r-sunlight.b)*.89-.26,.0,1.));
 vec3 scatter=diffuse*(1.-.938*darkness)*r.z+sunlight*r.y*r.y*.218;
 return color*(1.-r.z)+scatter;
}
`
export function lightField(u, projection, compact) {
  const scene = new T.Scene()
  const makeField = () => {
    const target = new T.WebGLRenderTarget(1, 1, {
      count: 2,
      depthBuffer: false,
      minFilter: T.NearestFilter,
      magFilter: T.NearestFilter,
    })
    // Only the contact shadow uses the second attachment. Match the
    // original alpha precision while reading one byte per tap.
    target.textures[1].format = T.RedFormat
    return target
  }
  let field = makeField(),
    previous = makeField()
  const lastVP = new T.Matrix4()
  const lastSun = new T.Vector3()
  const toHistory = uniform(new T.Matrix4()),
    newAngle = uniform(0),
    retention = uniform(0)
  const lastField = uniform(null)
  let then = -Infinity
  function reset() {
    then = -Infinity
    newAngle.value = retention.value = 0
  }
  const { depth, clip, size } = projection
  const tanFov = uniform(new T.Vector4())
  projection.lightField = uniform(field.texture)
  projection.extraLight = uniform(null)
  projection.lightPixel = uniform(new T.Vector2())
  const common = {
    depth,
    clip,
    size,
    tanFov,
    phoneEffects: projection.phoneEffects,
    under: projection.under,
    shadowTex: u.shadowTex,
    movingTex: u.movingTex,
    lightVP: u.lightVP,
    fixedVP: u.fixedVP,
    sun: u.sun,
    solar: u.solar,
    cloudShade: u.cloudShade,
    rainState: u.rainState,
    t: u.t,
    humidity: u.humidity,
    forestWeather: u.forestWeather,
    mistTravel: u.mistTravel,
    brushMap: u.brushMap,
    ridgeCover: u.ridgeCover,
    depthBelowSurface: u.eyeDepth,
    focus: u.focus,
    heels: u.heels,
    grit: u.grit,
  }
  const material = (fragmentShader, uniforms, defines = {}) =>
    new T.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      defines,
      uniforms,
      vertexShader: 'varying vec2 coord;void main(){coord=uv;gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader,
    })
  const advanced = material(
    evaluate,
    { ...common, toHistory, newAngle, retention, lastField },
    {
      CONTACT: 1,
      SUN_TAPS: compact ? 14 : 30,
      SLICES: compact ? 2 : 3,
      RINGS: compact ? 3 : 5,
      CONTACT_STEPS: compact ? 5 : 8,
    },
  )
  const mesh = new T.Mesh(new T.PlaneGeometry(2, 2), advanced)
  mesh.frustumCulled = false
  scene.add(mesh)
  function resize(width, height, factor = compact ? 0.5 : 0.69) {
    const w = Math.ceil(width * factor),
      h = Math.ceil(height * factor)
    field.setSize(w, h)
    previous.setSize(w, h)
    reset()
    projection.lightPixel.value.set(1 / w, 1 / h)
  }
  return {
    reset,
    get mode() {
      return 'advanced'
    },
    get target() {
      return field
    },
    get historyWeight() {
      return retention.value
    },
    resize,
    render(renderer, camera, sampleTime = u.t.value) {
      // The lens can change without a resize. Reconstruct positions with
      // the same projection as the depth buffer and the water pass.
      const lens = camera.projectionMatrix.elements
      tanFov.value.set(1 / lens[0], 1 / lens[5], lens[8], lens[9])
      const dt = sampleTime - then
      const reuse = dt > 0 && dt < 0.13 && lastSun.dot(u.sun.value) > 0.99998
      newAngle.value = reuse ? (newAngle.value + 0.618033989) % 1 : 0
      retention.value = reuse ? Math.min(0.84, Math.exp(-dt * 10.5)) : 0
      toHistory.value.multiplyMatrices(lastVP, camera.matrixWorld)
      lastVP.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
      lastSun.copy(u.sun.value)
      then = sampleTime
      const swap = previous
      previous = field
      field = swap
      lastField.value = reuse ? previous.texture : null
      projection.lightField.value = field.texture
      projection.extraLight.value = field.textures[1]
      renderer.setRenderTarget(field)
      renderer.render(scene, camera)
    },
    dispose() {
      for (const resource of [advanced, mesh.geometry, field, previous]) resource.dispose()
    },
  }
}
