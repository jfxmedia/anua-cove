import { upperStageGLSL } from './upper-grade.js'
import { rainFieldGLSL } from './shower-field.js'
import { cloudReceiver, cloudVertex } from './cloud-shadow.js'
import { crownBlend, midstoryEnd } from './distant-forest.js'
import { flashFieldGLSL } from './bioluminescence.js'
import { wetAssets } from './wet-assets.js'
import { saturationGLSL } from './rock-contact.js'
import { waveletGLSL } from './wavelets.js'
import { shoreLightGLSL } from './shore-light.js'
import { poolBedGLSL, poolReceiverGLSL, receiveGLSL } from './caustics.js'
import { falls } from './jungle-creek.js'
import { fallsLightGLSL } from './falls-light.js'
import { fallsMossGLSL } from './falls-moss.js'
import * as T from 'three'
import { first, uniform } from './atmosphere.js'
import { rainBedVertex } from './rain-bed.js'
import { groundHelpers, groundShader, plungeReceiver } from './ground-shader.js'
import { wavesGLSL } from './surf.js'
import { leafWeather, leafWeatherGLSL, leafFacesGLSL, leafWaterGLSL } from './leaf-weather.js'
import { windGLSL } from './leaf-wind.js'
import { leafRainGLSL } from './leaf-rain.js'
import { surfaceMotionGLSL, leafMotionGLSL } from './surface-motion.js'
import { hingeGLSL } from './brush.js'
import { materialLightGLSL } from './contact-light.js'
import { reflectionGLSL } from './reflection.js'
import { probeVertex } from './irradiance.js'

// Correct half the mip distance to the display footprint. A full correction
// can alias where history is rejected. Cap the shift at half a mip even if
// automatic resolution falls below half scale.
export function materialFootprint(width, height, outputWidth, outputHeight, temporal) {
  if (!temporal || width <= 0 || height <= 0 || width >= outputWidth || height >= outputHeight) return 1
  return Math.sqrt(Math.max(.5, width / outputWidth, height / outputHeight))
}

const fallsFilm = '(defined(TUFA) && !defined(CLIFF)) || (defined(STONE) && defined(RUNOFF))'
const poolReceiver = `(${plungeReceiver}) || (defined(TUFA) && !defined(CLIFF))`
const rangeFade = 'defined(RANGE_FADE) && (!defined(SUN_PASS) || defined(FOLIAGE))'
// A moving shadow camera snaps by whole texels. Pin the dither to
// resting geometry so the same leaf keeps its pattern during a run.
const fadeGLSL = `
#if defined(FLOOR_PATCH) || (defined(SUN_PASS) && defined(RANGE_FADE) && defined(FOLIAGE))
float restNoise(vec3 p){
 vec3 cell=fract(floor(p*64.)*vec3(.1031,.1030,.0973));
 cell+=dot(cell,cell.yzx+33.33);
 return fract((cell.x+cell.y)*cell.z);
}
#endif
#ifdef FLOOR_PATCH
varying vec4 floorMask;
void cutFloorPatch(){
 if(floorMask.w>0. && restNoise(floorMask.xyz)<floorMask.w)discard;
}
#endif

#if ${rangeFade}
varying float coverage;
#if defined(SUN_PASS) && defined(FOLIAGE)
varying vec3 fadeRest;
float threshold(){return restNoise(fadeRest);}
#else
float threshold(){
 return fract(52.982*fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715))));
}
#endif
#endif
`
// The WebGPU catalogue assigns streams and uniform slots before driver
// optimization. Keep only position, motion and coverage inputs for depth.
const cutout =
  '(defined(FOLIAGE) && !defined(GRASS) && !defined(STALK)) || defined(SWARD) || defined(PART_HAIR) || defined(PART_BROWS)'
const needsUV = `!defined(SUN_PASS) || ${cutout} || defined(MUSA)`
const weatherSurface = 'defined(GROUND) || defined(LIMESTONE) || defined(RUNOFF)'
const vert =
  `#if !defined(FOLIAGE) && !defined(SUN_PASS)
${cloudVertex}
#endif
#if defined(FOLIAGE) || (!defined(SUN_PASS) && (${weatherSurface}))
${rainFieldGLSL}
#endif
#if !defined(SUN_PASS) && (${weatherSurface})
varying vec3 siteRain;
#endif
` +
  probeVertex +
  rainBedVertex +
  '\n#if !defined(SUN_PASS) && !defined(FOLIAGE)\n' +
  wavesGLSL +
  waveletGLSL +
  '\n#endif\n' +
  hingeGLSL +
  windGLSL +
  leafRainGLSL +
  `
#if defined(FOLIAGE) && !defined(SUN_PASS)
${surfaceMotionGLSL}
varying vec3 leafDrift;
#ifdef COAST_PALM
 varying float palmSilver;
#endif
#ifndef STALK
 varying vec2 dropOffset;
#endif
#endif
#if defined(FOLIAGE) && defined(FROND)
vec3 frondBend(vec3 root,float bend,float clock){
 float gust=.48+.26*sin(.57*clock-.21*root.z)+.18*sin(.93*clock+.37*root.x);
 float wave=sin(root.x*.63+root.z*.39-clock*1.52)+.47*sin(clock*2.49+root.z*.95+root.y);
 return bend*gust*(vec3(.138,.18,.082)*wave+vec3(.0,.056,.009)*sin(clock*4.6+root.x*3.8+root.y));
}
#endif
#ifdef COAST_PALM
attribute vec2 palmFlex;
vec3 coastalPalmWind(vec3 pivot,vec3 tip,float flexibility,float shelter,float storm,float clock){
 vec2 heading=vec2(.43,.90);
 if(storm>.001)heading=normalize(mix(heading,normalize(rainTrack.xy),.77*storm));
 float carrier=clock-dot(pivot.xz,heading)*.25;
 float gust=smoothstep(-.40,.78,.60*sin(.55*carrier)+.40*sin(1.11*carrier+.31*pivot.x));
 float load=(1.-.77*shelter)*(.025+.072*gust+storm*(.070+.131*gust));
 float wave=sin(2.1*carrier+.43*pivot.z);
 float twist=(.009+.019*storm)*sin(4.7*carrier+dot(tip-pivot,vec3(2.1,3.1,-2.4)));
 return flexibility*vec3(heading.x*(load+.026*wave)+heading.y*twist,
  -.28*load+.029*wave+twist,heading.y*(load+.026*wave)-heading.x*twist);
}
#elif defined(FLEX) || defined(FROND) || defined(COMPOUND)
attribute float breeze;
#endif
${upperStageGLSL}
#include <skinning_pars_vertex>
#ifdef FLOOR_PATCH
uniform vec3 floorEye;
varying vec4 floorMask;
vec4 floorVertex(mat4 placement, vec3 vertex, vec3 eye){
 float reach=distance(eye,placement[3].xyz);
 #ifdef BRAKE
  float fade=smoothstep(21.,27.9,reach);
 #elif defined(FOLIAGE)
  float fade=smoothstep(8.,11.92,reach);
 #else
  float fade=smoothstep(4.8,7.8,reach);
 #endif
 return vec4((placement*vec4(vertex,1.)).xyz,fade);
}
#endif
#if !defined(SUN_PASS) || defined(FOLIAGE)
uniform float t;
#endif
#ifndef SUN_PASS
#ifndef FOLIAGE
varying float seaLine;
#ifdef RIVER_WOOD
attribute vec3 woodWater;
#endif
#if defined(TUFA) && !defined(CLIFF)
varying float creekColumn;
#endif
#endif
uniform bool reflected;
#endif
#if ${rangeFade}
uniform vec4 fadeSphere;
varying float coverage;
#ifdef SUN_PASS
varying vec3 fadeRest;
#endif
#endif
#ifndef SUN_PASS
varying vec3 pos,norm,tint;
#endif
#if ${needsUV}
varying vec2 coord;
#endif
void main(){
 vec3 p=position;
 #ifdef SUN_PASS
  vec3 pos;
 #else
  vec3 n=normal;
 #endif
 #ifdef USE_SKINNING
  #include <skinbase_vertex>
  mat4 skin=bindMatrixInverse*(boneMatX*skinWeight.x+boneMatY*skinWeight.y+boneMatZ*skinWeight.z+boneMatW*skinWeight.w)*bindMatrix;
  p=(skin*vec4(p,1.)).xyz;
  #ifndef SUN_PASS
   n=mat3(skin)*n;
  #endif
 #endif
 #ifndef SUN_PASS
  tint=vec3(1.);
 #endif
 #ifdef USE_INSTANCING
  #ifdef FLOOR_PATCH
   floorMask=floorVertex(instanceMatrix,p,floorEye);
   if(floorMask.w>=1.){
    gl_Position=vec4(2.,2.,2.,1.);
    return;
   }
   p=floorMask.xyz;
  #else
   p=(instanceMatrix*vec4(p,1.)).xyz;
  #endif
  #ifndef SUN_PASS
   mat3 m=mat3(instanceMatrix);
   n=m*(n/vec3(dot(m[0],m[0]),dot(m[1],m[1]),dot(m[2],m[2])));
  #endif
 #endif
 #ifndef SUN_PASS
  #ifdef USE_INSTANCING_COLOR
   tint=instanceColor;
  #endif
  #ifdef LOCAL_COLOR
   tint*=shade;
  #endif
 #endif
 pos=(modelMatrix*vec4(p,1.)).xyz;
 #ifndef SUN_PASS
  norm=normalize(mat3(modelMatrix)*n);
 #endif
 #if !defined(SUN_PASS) && (${weatherSurface})
  siteRain=siteWeather(pos.xz).xyz;
 #endif
 #if defined(GROUND) && !defined(SUN_PASS)
  coord=rainWater(uv,siteRain.z);
 #elif ${needsUV}
  coord=uv;
 #endif
 #if defined(SWARD) && defined(USE_INSTANCING) && !defined(FOLIAGE)
  // Each pile gets a stable permutation of the first sixteen drawings.
  // Both the view and shadow pass use the resting position.
  vec2 tile=uv*vec2(8.,3.);
  float index=floor(tile.x)+8.*floor(tile.y);
  float shift=floor(16.*fract(dot(instanceMatrix[3].xz,vec2(.713,.319))));
  float plate=mod(index+shift,16.);
  coord=(fract(tile)+vec2(mod(plate,8.),floor(plate/8.)))/vec2(8.,3.);
 #endif
 #if ${rangeFade}
  #if defined(SUN_PASS) && defined(FOLIAGE)
   fadeRest=pos;
  #endif
  float end2=fadeSphere.w*fadeSphere.w;
  #if defined(TREE_ORIGIN) || defined(DISTANT)
   // Both representations use the same planted origin and the same
   // near fraction. The proxy discards the other side of the threshold.
   vec3 delta=instanceMatrix[3].xyz-fadeSphere.xyz;
   float d2=dot(delta,delta);
   coverage=end2>0.?1.-smoothstep(${crownBlend ** 2}*end2,end2,d2):0.;
   #ifdef MIDSTORY
    coverage=max(coverage,smoothstep(${(midstoryEnd * .75) ** 2}.,${midstoryEnd ** 2}.,d2));
   #endif
  #else
   vec3 delta=pos-fadeSphere.xyz;
   coverage=1.-smoothstep(.56*end2,end2,dot(delta,delta));
  #endif
 #endif
 #ifdef FOLIAGE
  vec3 restPoint=pos;
  #ifndef SUN_PASS
   // Bind each patch of dew to the resting leaf, before contact or wind.
   #ifndef STALK
    #ifdef USE_INSTANCING
     dropOffset=fract(instanceMatrix[3].xz*vec2(.713,.397));
    #else
     dropOffset=.32*pos.xz+vec2(.24,-.18)*pos.y;
    #endif
   #endif
   bool trackLeaf=trackFrame.x>0.;
   vec3 offset=vec3(0.);
  #endif
  #ifdef COAST_PALM
   vec4 palmWeather=siteWeather(hinge.xz);
   vec2 canopy=forestClimate(hinge.xz).rg;
   float shelter=canopy.x*smoothstep(.25,2.1,canopy.y-hinge.y);
  #endif
  #ifdef FROND
   // Exposed crowns catch passing gusts. Keep the base tied to the trunk.
   vec3 bend=frondBend(pos,breeze,t);
   #ifndef SUN_PASS
    if(trackLeaf)offset=frondBend(pos,breeze,trackFrame.z)-bend;
   #endif
   pos+=bend;
  #elif defined(FLEX) || defined(SOFT)
   vec2 rest=pos.xz;
   #ifdef SUN_PASS
    // flexPlant rotates the position and normal independently.
    vec3 norm=vec3(0.);
   #endif
   float slot=flexPlant(pos,norm);
   #ifdef COAST_PALM
    float wind=palmFlex.x;
   #elif defined(FLEX)
    float wind=breeze;
   #else
    float wind=smoothstep(0.,.62,length(instanceMatrix[1].xyz)*position.y);
    #ifdef BLOOM
     wind*=.43;
    #endif
   #endif
   #ifndef SUN_PASS
    // A bent contact hinge lacks a reliable previous rotation.
    trackLeaf=trackLeaf && !(slot>=activeHinges.x && slot<=activeHinges.y);
   #endif
   #ifdef COAST_PALM
    vec3 gust=coastalPalmWind(hinge.xyz,restPoint,wind,shelter,palmWeather.w,t);
    pos+=gust;
    #ifndef SUN_PASS
     palmSilver=palmFlex.y;
     norm=normalize(norm+vec3(gust.x,.3*gust.y,gust.z)*.78);
     // As the front enters or leaves, the previous storm load is unknown.
     trackLeaf=trackLeaf && palmWeather.w<.015;
     if(trackLeaf)offset+=coastalPalmWind(hinge.xyz,restPoint,wind,shelter,palmWeather.w,trackFrame.z)-gust;
    #endif
   #else
   float pulse=wind*flutter(slot,rest,t);
   #ifdef MUSA
    // The petiole stays fixed. Gusts travel down the rib to the torn edges.
    pulse*=1.8+.65*sin(6.*coord.y-4.2*t+slot);
   #endif
   #ifndef SUN_PASS
    if(trackLeaf){
     float oldPulse=wind*flutter(slot,rest,trackFrame.z);
     #ifdef MUSA
      oldPulse*=1.8+.65*sin(6.*coord.y-4.2*trackFrame.z+slot);
     #endif
     offset=vec3(.76,.63,.27)*(oldPulse-pulse);
    }
   #endif
   pos+=vec3(.76,.63,.27)*pulse;
   #ifndef SUN_PASS
    norm=normalize(norm+vec3(.6,1.6,.4)*pulse);
   #endif
   #endif
  #else
   // Each broadleaf crown has its own lulls. The scanned wood stays still.
   vec2 root=instanceMatrix[3].xz;
   float seed=1.+floor(4095.*fract(dot(root,vec2(.271,.614))));
   #ifdef COMPOUND
    float amount=breeze;
    root+=.44*(pos.xz-root);
   #else
    float amount=smoothstep(.24,.92,position.y);
   #endif
   float flutterNow=flutter(seed,root,t);
   #ifndef SUN_PASS
    if(trackLeaf)offset=vec3(.71,.52,.28)*(flutter(seed,root,trackFrame.z)-flutterNow)*amount;
   #endif
   pos+=vec3(.71,.52,.28)*flutterNow*amount;
  #endif
  #ifndef SUN_PASS
   caughtRain=vec2(0.);
  #endif
  #ifdef COAST_PALM
   vec2 wet=palmWeather.xy;
  #else
   vec2 wet=siteWeather(restPoint.xz).xy;
  #endif
  bool ambientRain=wet.x+wet.y>0.;
  #if defined(FLEX) && (defined(BLADE) || defined(STALK) || defined(MUSA))
   // Only a resolved contact supersedes the ambient impact. Keep the
   // light background film continuous as a falling bead arrives or leaves.
   if(rainSlots.w>0.){
    vec4 response=bladeWater(slot);
    float load=mod(response.w,4096.)/4095.;
    bool live=response.x!=0. || response.y!=0. || load>0.;
    #ifndef SUN_PASS
     float priorTwist=floor(response.w/4096.)*.00001;
     // Reject history at the switch between procedural and actual impacts.
     if(rainSlots.w>1. && trackFrame.z<t && live!=(response.z!=0. || priorTwist!=0.))
      trackLeaf=false;
    #endif
    if(live){
     ambientRain=false;
     float film=interceptedRain(restPoint,wet).y;
     float arm=0.;
     #if defined(BLADE) || defined(MUSA)
      #ifdef MUSA
       float across=(fract(4.*uv.x)-.016)/.968;
       float along=(uv.y-.008)/.984;
      #else
       float across=(fract(2.*uv.x)-.019)/.962;
       float along=(2.*uv.y-.019)/.962;
      #endif
      arm=(2.*across-1.)*(4.*along*(1.-along));
     #endif
     float shift=wind*clamp(.017*film+response.x+arm*response.y,-.043,.043);
     pos.y-=shift;
     #ifndef SUN_PASS
      caughtRain=vec2(max(film,load),shift);
      if(trackLeaf && rainSlots.w>1. && trackFrame.z<t)
       offset.y+=shift-wind*clamp(.017*film+response.z+arm*priorTwist,-.043,.043);
     #endif
    }
   }
  #endif
  if(ambientRain){
   vec2 hit=interceptedRain(restPoint,wet);
   // Unhinged leaves and shared clusters use a spatial phase along the
   // blade. A numbered hinge instead moves as one, even after compaction.
   float key=0.,phase=0.;
   vec2 compliance=vec2(.017,.026);
   #if !defined(FROND) && (defined(FLEX) || defined(SOFT))
    key=mod(slot,4096.);
    float lever=wind;
    #ifdef COAST_PALM
     // A loaded rachis sags together. Drop impacts run at slightly
     // different phases on free segments beyond the stiffer petiole.
     phase=.17*dot(restPoint-hinge.xyz,vec3(1.6,2.2,-1.4));
     compliance=vec2(.033,.034);
     // Match both sides of the attachment before adding tip travel.
     lever*=uv.x<.875?mix(.34,1.,smoothstep(.012,.72,uv.y)):.34;
    #endif
    #ifdef BLADE
     // A strike to one side twists the lamina. Keep the centre line
     // locked to the tip and stalk used by the falling beads.
     float side=2.*fract(uv.x*2.)-1.;
     if(uv.y<.5)lever*=1.-.23*max(0.,side*(2.*fract(key*.375)-1.));
    #endif
    #if defined(SWARD) || defined(GRASS) || defined(EPIPHYTE)
     phase=dot(restPoint,vec3(1.32,1.77,-1.11));
    #else
     if(slot==0.)phase=dot(restPoint,vec3(.73,1.21,-.89));
    #endif
   #elif defined(FROND)
    // Leave the perched bird's central rib, stalk and fruit on the gust
    // path. Give separate palm pinnae a free outer tip.
    float edge=uv.x<.75?smoothstep(.01,.5,abs(fract(uv.x*(8./3.))-.5)):
                         (uv.x<.875?smoothstep(.006,.994,uv.y):0.);
    float lever=breeze*edge;
    compliance=vec2(.043,.024);
    phase=dot(restPoint,vec3(.47,.61,-.35));
   #else
    key=seed;
    #ifdef COMPOUND
     float lever=min(1.,amount);
    #else
     // Newly unfolded blades below the wind threshold can still flick.
     float lever=max(amount,.42*smoothstep(.01,.26,position.y));
    #endif
    phase=dot(restPoint,vec3(.75,.51,-.83));
   #endif
   float impact=rainImpulse(key,phase,t,hit.x);
   float sag=lever*dot(compliance,vec2(hit.y,impact));
   pos.y-=sag;
   #ifndef SUN_PASS
    caughtRain=vec2(max(.65*hit.x,hit.y),sag);
    if(trackLeaf){
     float lastImpact=rainImpulse(key,phase,trackFrame.z,hit.x);
     offset.y+=lever*compliance.y*(impact-lastImpact);
    }
   #endif
  }
  #if defined(SOFT) || defined(EPIPHYTE)
   // A spray impulse bends the free end, including on the shadow pass.
   // Use the same wet cuticle, dew beads and sky reflection as rainfall.
   vec4 spray=sprayBend(slot);
   if(spray.z>0. || spray.x!=0. || spray.y!=0.){
    #ifdef SOFT
     vec3 pivot=(instanceMatrix*vec4(hinge.xyz,1.)).xyz;
    #else
     vec3 pivot=hinge.xyz;
    #endif
    float reach=min(1.,length(restPoint-pivot)*spray.w);
    float shift=reach*reach*spray.x;
    pos.y-=shift;
    #ifndef SUN_PASS
     caughtRain+=vec2((1.-caughtRain.x)*spray.z*reach,shift);
     if(trackLeaf && floor(60.*trackFrame.z)<floor(60.*t))
      offset.y+=shift-reach*reach*spray.y;
    #endif
   }
  #endif
  #ifndef SUN_PASS
   leafDrift=vec3(0.);
   if(trackLeaf)leafDrift=vec3(driftPixels(pos,offset),1.);
  #endif
 #endif
 #ifndef SUN_PASS
  // Even a faded vertex contributes light to the visible part of its triangle.
  incidentLight(pos,norm);
  #ifndef FOLIAGE
   cloudBeam=cloudLight(pos);
  #endif
  #if defined(GROUND)||defined(TRAVELER)||defined(RUNOFF)||defined(STRANDED)||defined(WOOD)||defined(MARISOL)||defined(TUFA)
   seaLine=0.;
   #ifdef RIVER_WOOD
    // The wood crosses several sections. Follow pressure and the same
    // shallow-water attenuation of ripples as the moving creek below.
    float drop=upperDrop(woodWater.x,creekScale);
    seaLine=woodWater.x-drop+woodWater.y*creekScale+
            rippleAt(pos.xz).z*smoothstep(.004,.067,woodWater.z-drop);
   #elif defined(TUFA) && !defined(CLIFF)
    // The Spring boulders lie wholly inside the populated upper chart.
    // Even at the toe, no ocean wave or coastal-window lookup is needed.
    vec4 chart=creekCell(pos.xz);
    seaLine=creekHeight(chart,pos.xz);
    creekColumn=chart.b;
    // Continue the wet stone under the rolling nose of the free sheet.
    if(pos.y>2.1 && pos.x<${falls.x} && abs(pos.z-${falls.z}.)<.65)
      seaLine=mix(seaLine,brinkLevel(pos.x,true),smoothstep(-.16,-.03,pos.x-${falls.x}));
   #else
    #if defined(TUFA) && defined(CLIFF) && defined(USE_INSTANCING_COLOR)
     // Inland limestone shares this instanced material. Its waterline
     // tilts along the stream, including on opposite faces of one stone.
     if(instanceColor.r<0.){
      vec2 centre=instanceMatrix[3].xz;
      seaLine=dot(pos.xz-centre,instanceColor.gb)-instanceColor.r;
      seaLine-=upperDrop(seaLine,creekScale);
      tint=vec3(-1.,shade.g,fract(dot(centre,vec2(.731,1.341))));
     }else
    #endif
    #if defined(GROUND) && defined(LOCAL_COLOR) && !defined(CLIFF)
     if(shade.b>=2.){
      float height=floor(.5*shade.b);
      seaLine=height/512.;
      seaLine-=upperDrop(seaLine,creekScale);
      // Negative blue distinguishes a creek deposit from coastal shell.
      // Leave room for a fine bar (zero aggregate) before interpolation.
      tint.b=2.*height-shade.b-.35;
     }else
    #endif
    if(pos.y<.68)seaLine=seaHeight(pos.xz,t);
    else if(pos.y<6.6 && inCreekChart(pos.xz))seaLine=creekHeight(creekCell(pos.xz),pos.xz);
   #endif
   #if defined(STONE)||defined(STRANDED)||defined(TRAVELER)||defined(GROUND)||defined(MARISOL)||defined(TUFA)
    if(pos.y<seaLine+.39 && pos.y>seaLine-.42)seaLine+=rippleAt(pos.xz).z;
   #endif
  #endif
 #endif
 gl_Position=projectionMatrix*viewMatrix*vec4(pos,1.);
}`
const shadow =
  fadeGLSL +
  `
#if ${cutout}
varying vec2 coord;
uniform sampler2D albedo;
#endif
void main(){
 #ifdef FLOOR_PATCH
  cutFloorPatch();
 #endif
 #if defined(RANGE_FADE) && defined(FOLIAGE)
 if(coverage<1. && coverage<=threshold())discard;
 #endif
 #if ${cutout}
 if(texture2D(albedo,coord).a<.39)discard;
 #endif
 gl_FragColor=vec4(1.);
}`
const frag =
  first +
  fadeGLSL +
  '\n#ifndef FOLIAGE\n' +
  reflectionGLSL +
  materialLightGLSL +
  receiveGLSL +
  '\n#endif\n' +
  saturationGLSL +
  '\n#if defined(RUNOFF) || defined(GROUND)\n' +
  wavesGLSL +
  '\n#endif\n#ifdef GROUND\n' +
  shoreLightGLSL +
  '\n#endif\n#ifdef RUNOFF\n' +
  waveletGLSL +
  flashFieldGLSL +
  '\n#endif\n' +
  `
#ifdef FOLIAGE
${cloudReceiver}
#else
uniform vec3 clearSun;
varying float cloudBeam;
varying float seaLine;
#if defined(TUFA) && !defined(CLIFF)
varying float creekColumn;
${fallsMossGLSL}
#endif
#if ${poolReceiver}
${poolBedGLSL}
${poolReceiverGLSL}
#endif
#endif
#if ${weatherSurface}
varying vec3 siteRain;
#endif
#if defined(FOLIAGE) || defined(WOOD) || defined(BARK) || defined(MOSS) || defined(ROOTS) || defined(GROUND)
varying float leafMoisture;
#endif
#ifdef FOLIAGE
${leafMotionGLSL}
#ifdef COAST_PALM
 varying float palmSilver;
#endif
${leafWeatherGLSL}
#if defined(FLEX) && (defined(BLADE) || defined(STALK) || defined(MUSA))
uniform vec4 rainSlots;
#endif
#endif
varying vec3 pos,norm,tint;
varying vec2 coord;
varying vec4 roomLight;
varying vec3 bounceEnergy,bounceAxis;
uniform float bounceKey;
#ifndef FOLIAGE
uniform sampler2D sandReflection;
uniform int mirrorDetail;
uniform float legLine;
uniform mat4 mirrorVP;
#endif
uniform bool multisample;
uniform vec4 focus;
#ifndef FOLIAGE
uniform vec4 soles;
#endif
uniform sampler2D albedo,normalTex,armTex,earth,earthN,strata,strataN;
#if ${fallsFilm} || defined(SOFT) || defined(EPIPHYTE)
uniform vec4 fallSpray[3];
uniform float foamAmount;
uniform bool showSurface;
${fallsLightGLSL}
#endif
#if defined(STONE) || defined(PEBBLE) || defined(LIMESTONE)
uniform sampler2D intertidal;
#endif
#ifdef SCAN_BARK
uniform sampler2D barkDetail;
#endif
#if defined(GROUND) || defined(STONE) || defined(PEBBLE) || defined(TUFA) || defined(TILED_BARK) || defined(SCAN_BARK) || (defined(LEAF_MASK) && !defined(BLADE))
uniform float detailFootprint;
float pigmentWidth(){return reflected?1.:detailFootprint;}
#endif
#if defined(STONE) || defined(PEBBLE) || defined(TUFA) || defined(SCAN_BARK)
vec4 finePigment(vec2 uv){
 float width=pigmentWidth();
 return textureGrad(albedo,uv,dFdx(uv)*width,dFdy(uv)*width);
}
#endif
${groundHelpers}
vec3 perturbGrad(vec3 n,vec2 tx,vec2 ty,vec3 dx,vec3 dy,vec3 map){
 vec3 a=cross(dy,n),b=cross(n,dx);
 vec3 T=a*tx.x+b*ty.x,B=a*tx.y+b*ty.y;
 // The chart gradients of a close-up stone or a large bark atlas
 // can be tiny at high DPI. Preserve the scanned grain.
 #if defined(RUNOFF) || defined(SCAN_BARK) || defined(TILED_BARK)
  const float floorLength=1.e-15;
 #else
  const float floorLength=1.e-10;
 #endif
 return normalize(n*map.z+(T*map.x+B*map.y)*inversesqrt(max(floorLength,max(dot(T,T),dot(B,B)))));
}
vec3 perturb(vec3 n,vec2 uv,vec3 map){
 return perturbGrad(n,dFdx(uv),dFdy(uv),dFdx(pos),dFdy(pos),map);
}
void main(){
 #ifdef FLOOR_PATCH
  cutFloorPatch();
 #endif
 #if defined(GROUND)||defined(TRAVELER)||defined(RUNOFF)||defined(STRANDED)||defined(WOOD)||defined(MARISOL)||defined(TUFA)
  if(reflected && pos.y<seaLine-.018)discard;
 #else
  if(reflected && pos.y<-.045)discard;
 #endif
 vec3 n=normalize(norm);
 vec3 geometric=n;
 vec3 v=normalize(cameraPosition-pos);
 vec3 base;
 float film=0.,subsurface=0.,glaze=0.;
 #if ${fallsFilm}
  float mistCoat=0.;
 #endif
 float alpha=1.,rough=.74,ao=1.,wet=0.,occ=1.,spec=.036;
 // Leaves have no coastal film. Keep the shore and sky textures out
 // of their bind groups, including for the mirrored scenery pass.
 #ifndef FOLIAGE
  vec4 coast=beach(pos.xz);
  #ifdef GROUND
   // Bend the broad colour fields too, before individual grains mip away.
   vec2 driftUV=pos.xz+.48*(1.-smoothstep(.8,1.5,pos.y))*sin(mat2(.29,.17,-.21,.37)*pos.xz);
   float detail=texture2D(grit,driftUV*.157).r;
  #else
   float detail=texture2D(grit,pos.xz*.157).r;
  #endif
 #endif
 #ifdef GROUND
${groundShader}
 #elif defined(LIMESTONE)
  #ifdef RANGE_FADE
   if(coverage<1. && coverage<=threshold())discard;
  #endif
  if(!gl_FrontFacing)n=-n;
  geometric=n;
  // Weathering wraps over the lip of each tread and down its riser.
  // Only R contains stone relief. G and B carry coastal shell colonies.
  vec3 weight=n*n;
  weight*=weight;
  weight/=dot(weight,vec3(1.));
  vec3 site=pos*1.56+vec3(.17,-.09,.11)*(detail-.5);
  float grain=dot(weight,vec3(texture2D(intertidal,site.zy).r,
                              texture2D(intertidal,site.xz).r,
                              texture2D(intertidal,site.xy).r));
  // Bedding cuts obliquely across the limestone. Iron stains collect
  // below the worn top and water darkens the recessed grain.
  float bed=texture2D(grit,vec2(.14*pos.x-.21*pos.z,
         .57*pos.y+.067*pos.z+.04*pos.x)+.093*detail).r;
  float pit=1.-smoothstep(.16,.44,grain);
  float crown=smoothstep(.34,.94,n.y);
  vec3 rain=stoneRain(roomLight.r,geometric.y,siteRain);
  float oxide=smoothstep(.50,.72,bed+.24*(detail-.5))*(1.-.83*crown);
  #ifdef TUFA
   // LOCAL_COLOR carries surveyed runoff, recess depth and a stable block seed.
   // The same face stays weathered when the water moves away from it.
   float path=tint.r,cleft=tint.g,block=tint.b;
   vec3 local=pos-vec3(14.,.5,22.);
   // The calibrated swatches are inside two separate UV islands of the
   // reef scan. Project about 60 cm of stone across each crop and warp
   // the folds with the mineral patches to break up mirrored features.
   vec2 wall=vec2(.62*local.x+.86*local.z,.92*local.y-.25*local.x+.16*local.z);
   vec2 field=texture2D(grit,.29*wall+block).ra-.5;
   vec3 axis=local*(1.44+.46*block)+vec3(2.1,3.8,1.7)*block;
   axis+=vec3(.32*local.y,.28*local.z-.24*local.x,-.26*local.y)+.19*field.xyx;
   vec3 tile=abs(fract(.5*axis)-.5)*2.;
   vec2 origin=mix(vec2(.372,.156),vec2(.362,.653),step(.71,block));
   vec2 faceUV=origin+tile.zy*.222;
   vec2 topUV=origin+tile.xz*.222;
   vec2 sideUV=origin+tile.xy*.222;
   vec3 scan=weight.x*finePigment(faceUV).rgb+weight.y*finePigment(topUV).rgb+
             weight.z*finePigment(sideUV).rgb;
   vec4 faceRock=texture2D(normalTex,faceUV),topRock=texture2D(normalTex,topUV),
        sideRock=texture2D(normalTex,sideUV);
   float relief=dot(weight,vec3(faceRock.a,topRock.a,sideRock.a));
   float fissure=sat(.82*cleft+.42*pit+.49*smoothstep(.44,.71,1.-relief));
   // Gravity streaks break up the edge of each surveyed rivulet. Pores
   // and sheltered cracks stay damp beyond the continuous reflecting film.
   float rivulet=texture2D(grit,vec2(wall.x*1.09+.089*field.y,local.y*.18)).r-.5;
   float depth=seaLine-pos.y;
   float fleck=field.x+.34*field.y+.35*(grain-.46)+.24*(relief-.55);
   #ifdef CLIFF
    float root=smoothstep(-.03,.23,fleck+.15*cleft+.13*crown-.044*oxide);
    bool forestRock=path<0.;
    path=max(path,0.);
    float wash=max(smoothstep(.13,.86,path+.36*rivulet+.16*field.x),
                   smoothstep(-.125,.012,depth+.043*rivulet+.034*fissure));
    float coat=smoothstep(.25,1.,wash+.14*pit+.31*rivulet);
    wet=sat(.09+.14*humidity+.28*fissure+.26*path+.69*wash);
    float moss=root*(1.-smoothstep(.13,.76,wash))*smoothstep(-.84,-.22,n.y);
    float algae=smoothstep(.02,.32,fleck+.36*wet)*wash*(1.-.82*coat);
   #else
    // Pores retain moisture after a wave retreats. A shiny film needs
    // actual nearby water or a runoff track (wet-rock optics: Lekner &
    // Dorf, Applied Optics 27(7), 1988). Its moving edge breaks on
    // the scanned fractures without a bright horizontal trim or decal.
    // Blend the persistent moisture near the source fissure only; the
    // actual two free-water levels in seaLine remain distinct.
    float upper=smoothstep(${falls.x - .14},${falls.x + .14},pos.x);
    float restDepth=${falls.y}+upper*(${falls.drop}+.058*max(0.,pos.x-${falls.x}))-pos.y;
    float retained=smoothstep(-.29,-.036,restDepth+.094*rivulet+.085*fissure);
    float track=smoothstep(.13,.86,path+.36*rivulet+.16*field.x);
    float wash=max(track,smoothstep(-.072,.012,depth+.029*rivulet+.017*fissure));
    float coat=smoothstep(.25,1.,wash+.11*pit+.20*rivulet);
    wet=sat(.09+.14*humidity+.23*fissure+.21*path+.36*retained+.56*wash);
    // Spray persists between hits. Fine grain stays damp farther out
    // than the connected film that reflects the falling water.
    float spray=max(wallSpray(pos,geometric,fallSpray[0]),
                max(wallSpray(pos,geometric,fallSpray[1]),wallSpray(pos,geometric,fallSpray[2])));
    spray=max(spray,max(wallRunoff(pos,fallSpray[0]),wallRunoff(pos,fallSpray[1])));
    float driftMist=bankMist(pos,geometric,fallSpray[0],fallSpray[1],fallSpray[2]);
    spray=max(spray,.67*driftMist);
    float soaked=smoothstep(.055,.72,spray*(1.+.29*fissure+.22*fleck));
    wet=max(wet,.98*soaked);
    mistCoat=smoothstep(.16,.74,spray*(1.+.68*rivulet+.34*fissure+.22*(relief-.52)));
    coat=max(coat,mistCoat);
    // A colony does not grow and disappear with each oscillation. The
    // exposed jet channels and the central impact toe are frequently
    // scoured; weathered pockets and protected side faces retain mats
    // (field study of bed-cluster refugia, 10.1080/00288330.1998.9516831).
    float impact=(1.-smoothstep(.43,.98,abs(local.z)))*
       smoothstep(-.30,-.07,restDepth)*(1.-.55*smoothstep(.52,.90,fissure));
    float scour=max(smoothstep(.12,.58,path),impact);
    float refuge=(1.-scour)*smoothstep(.10,.58,fissure);
    // One tile spans 128 mm. The wider read follows the creases and
    // offsets the colony margins independently of the leaf repeat.
    float clump=mossSwatch(local*vec3(1.05,.78,1.05)+block+.16*field.xyx,weight).g;
    vec3 shoot=mossSwatch(local/.128+block+vec3(.09,-.12,.11)*clump,weight);
    float moss=mossCover(local,geometric.y,path,cleft,restDepth,sat(roomLight.r),
                         clump+.25*fleck,shoot.r);
    float tips=sat(.95*shoot.b+.43*shoot.g-.13);
    // Resolve the cushion at walking distance, even after individual
    // sprays are smaller than a pixel. Keep this profile fixed in rain.
    float crownRise=smoothstep(.29,.86,clump);
    float pile=sat(.41*crownRise+.22*shoot.g+.54*shoot.r-.065);
    float algae=.72*smoothstep(.02,.32,fleck+.36*retained)*retained*refuge;
   #endif
   subsurface=smoothstep(.003,.066,depth);
   vec3 rock=mix(vec3(.161,.141,.114),vec3(.126,.085,.052),oxide);
   #ifdef CLIFF
    // Shaded stream banks retain the darker tufa colour and moss
    // above the scour line. Coastal faces bleach except inside joints.
    if(forestRock){
     moss*=smoothstep(-.04,.16,-depth)*(.46+.54*humidity);
    }else{
     rock=mix(vec3(.56,.53,.45),vec3(.32,.267,.196),oxide);
     moss*=.7*fissure;
    }
    base=mix(rock,linearize(scan),.39)*(.78+.47*grain+.46*field.x);
   #else
   base=mix(rock,linearize(scan),.57)*(.78+.47*grain+.46*field.x);
   #endif
   base=mix(base,vec3(.043,.056,.023),.66*algae);
   #ifdef CLIFF
    vec3 mat=mix(vec3(.021,.032,.009),vec3(.094,.124,.026),sat(grain+field.y));
    base=mix(base,mat,.9*moss);
   #endif
   // Rain follows the fractured joints. Keep the mineral stains and
   // vegetation tied to the surveyed falls, even during a downpour.
   float trace=rain.y*(1.-crown)*smoothstep(.21,.57,rivulet+.34*fissure);
   float pulse=max(0.,cos(69.*pos.y+11.7*t+8.*rivulet+5.*block));
   float trickle=trace*(.43+.57*pulse*pulse);
   wet=max(wet,sat(rain.x+.64*trace));
   coat=max(coat,sat(.34*rain.x+trickle));
   film=(1.-subsurface)*coat;
   base*=mix(vec3(1.),vec3(.31,.37,.46),wet)*(.74+.43*relief);
   ao=(1.-.56*fissure)*(.8+.2*smoothstep(.23,.56,relief));
   rough=mix(.77+.12*moss,.19+.16*pit,coat);
   spec=mix(.035,.0204,coat);
   // Smooth the substrate's high frequencies where a continuous layer
   // of water catches directional highlights from the canopy openings.
   float ridges=.0062*relief+.0021*grain+.0034*moss+.0006*bed+.0022*trickle;
   #ifdef CLIFF
    n=normalize(n-surfaceSlope(geometric,ridges)*(1.-.59*coat));
   #else
    // The same three relief taps hold the measured tangent normals.
    // Reserve the finer pore relief for the first few metres. Its
    // height is submillimetre, independent of the larger rock folds.
    vec3 mineral=wallGrain(geometric,weight,axis,1.44+.46*block,faceRock.rgb,topRock.rgb,sideRock.rgb);
    vec3 dx=dFdx(pos),dy=dFdy(pos);
    float footprint=max(dot(dx,dx),dot(dy,dy));
    float closeGrain=1.-smoothstep(.000001,.000036,footprint);
    vec2 micro=vec2(.56*local.x+.82*local.z,local.y-.53*local.x+.13*local.z)*6.31+block;
    vec2 microUV=origin+.222*abs(2.*fract(.5*micro)-1.);
    vec2 du=dFdx(micro)*.222,dv=dFdy(micro)*.222;
    vec4 poreMap=vec4(.5,.5,1.,.54);
    if(closeGrain>0.)poreMap=textureGrad(normalTex,microUV,du,dv);
    float pores=poreMap.a-.54;
    // Use the normal channels of the same close-up tap. Reverse each
    // mirrored tangent and project the crop onto the stone surface.
    vec2 d=fract(.5*micro)-.5;
    vec2 fine=mineralSlope(poreMap.rgb)*clamp(90.*d,-1.,1.)*min(vec2(1.),90.*(.5-abs(d)));
    vec3 facets=vec3(.56*fine.x-.53*fine.y,fine.y,.82*fine.x+.13*fine.y);
    facets-=geometric*dot(geometric,facets);
    base*=1.+.38*pores*closeGrain;
    // Water beads between the stems. Even soaked tips break up the
    // mirror film. Keep the bare stone's glaze visible through openings.
    float soakedMat=smoothstep(.17,.97,wet);
    base=mix(base,mossColor(pile,tips,soakedMat),moss);
    // Wet, spread leaves occlude the lower layers more than curled dry
    // ones. Open tips still see sky; preserve the cleft's own shading.
    float poreLight=mix(.56-.19*soakedMat,.99,sat(.76*pile+.35*tips));
    ao=mix(ao,poreLight*(1.-.23*cleft),moss);
    film*=1.-moss*(.87-.39*tips);
    vec3 reliefSlope=surfaceSlope(geometric,ridges+.00083*pores*closeGrain);
    vec3 stone=geometric-.74*reliefSlope+(.53+.52*closeGrain)*mineral;
    // Water bridges the deepest pores but still follows the stone.
    // Broaden the highlight when a pixel covers many small facets.
    vec3 glazeN=geometric-.31*reliefSlope+(.18+.19*closeGrain)*mineral+
                .24*facets*closeGrain*mistCoat;
    n=normalize(mix(stone,glazeN,film));
    float broken=sat(.69*pit+.52*fissure-.58*pores*closeGrain-.29*rivulet);
    rough=mix(rough,.15+.19*broken+.105*(1.-closeGrain),mistCoat*film);
    // Broad mounds beneath the finer tuft relief. Feather height at
    // gaps, not only its final normal, so the flanks face outwards.
    float matHeight=.010*crownRise*moss+.0036*shoot.g+.00062*shoot.r;
    vec3 tufts=surfaceSlope(geometric,matHeight);
    n=normalize(mix(n,geometric-.46*reliefSlope-.86*tufts,moss));
    rough=mix(rough,mix(.89,.55-.14*tips,soakedMat),moss);
   #endif
  #else
   wet=max(rain.x,sat(.12+.44*humidity+.36*pit-.24*crown));
   film=sat(.46*rain.x+.64*pit*crown*rain.z);
   base=mix(vec3(.176,.161,.138),vec3(.131,.082,.048),oxide)*tint;
   base*=(.66+.67*grain+.48*(bed-.5)+.13*crown)*(1.-.25*pit-.28*wet-.17*film);
   n=normalize(n-surfaceSlope(geometric,.0022*grain+.0012*bed));
   rough=mix(mix(.81,.56,wet)-.052*crown,.17,film);
   ao=1.-.27*pit;
  #endif
 #elif defined(HEADLAND)
  vec2 rockUV=pos.xy*.074+pos.z*.046;
  vec3 strata=linearize(texture2D(earth,rockUV).rgb);
  float bushes=texture2D(grit,pos.xz*.123).g;
  base=mix(vec3(.011,.029,.016),vec3(.068,.108,.041),detail*.58+bushes*.54);
  float stone=smoothstep(.45,.76,n.y+detail*.41-.23)*smoothstep(.14,1.3,pos.y+detail);
  base=mix(vec3(.13,.12,.104)*(.31+strata*3.),base,stone);
  ao=.68;
  spec=.006;
 #elif defined(CANOPY)
  #ifdef DISTANT
   if(threshold()<coverage)discard;
   if(!gl_FrontFacing)n=-n;
   vec2 edge=texture2D(grit,pos.xz*.37+pos.y*vec2(.29,-.23)).rg;
   if(coord.x>.5){
    base=vec3(.069,.048,.029)*(.69+.62*edge.r);
    ao=.61;
   }else{
    // Erode the shell most at grazing angles. Pin the clumps to the
    // world, including on the canopy roof and its darker underside.
    float clump=.45*edge.r+.34*detail+.21*edge.g;
    if(clump+.41*abs(dot(n,v))<.435)discard;
    n=normalize(n+vec3(edge.r-.5,.14+detail-.5,edge.g-.36)*.92);
    base=vec3(.053,.117,.039)*(.38+1.34*clump)*tint;
    ao=.42+.49*smoothstep(.08,.82,coord.y);
   }
  #else
   vec2 edge=texture2D(grit,pos.xy*.24+pos.z*.068).rg;
   float r=dot(coord,coord);
   if(r>.41+.41*edge.x+.31*edge.y)discard;
   n=vec3(-n.z*coord.x,coord.y,n.x*coord.x)+n*sqrt(max(.01,1.-r));
   n=normalize(n+vec3(edge.x-.5,.15,edge.y-.5)*1.6);
   base=vec3(.06,.116,.041)*(.42+.72*edge.x+.32*edge.y)*tint;
   ao=.39+.47*smoothstep(-.43,.75,coord.y);
  #endif
  spec=.004;
 #else
  #if defined(GRASS) && defined(NORMAL_MAP)
   // Sedges have an actual tapered silhouette. Keep it even at coarse
   // mips by using a central strip of the matching green or dry grass.
   float dryBlade=step(tint.g,tint.r);
   vec2 grassUV=(vec2(.40,2.10)+vec2(.20,.80)*coord+vec2(6.*dryBlade,0.))/vec2(8.,3.);
   vec4 tex=texture2D(albedo,grassUV);
   float gain=clamp(tex.g/mix(.69,.50,dryBlade),.75,1.17);
   tex=vec4(vec3(gain),1.);
  #elif defined(GRASS) || defined(STALK)
   vec4 tex=vec4(1.);
  #else
   #ifdef TILED_BARK
    // Keep integer wraps across trunk seams. A coarse mip bends the
    // grain over a fork without feeding fine noise into mip selection.
    vec2 field=textureLod(grit,pos.xz*.083+pos.y*vec2(.046,-.058),3.4).rg;
    vec2 barkUV=coord+vec2(.13*pos.y+.19*pos.x-.14*pos.z,.068*pos.x+.113*pos.z)
                     +vec2(.39,.10)*(field-vec2(.5,.33));
    vec2 dx=dFdx(barkUV),dy=dFdy(barkUV);
    // Select two displaced crops of the same scan. Only fetch both in
    // the transition, retaining individual ridges rather than averaging.
    float patchMix=smoothstep(.43,.59,field.r+.23*(detail-.5)+.16*(field.g-.33));
    vec2 offset=vec2(.473,.317);
    vec2 barkTap=barkUV+step(1.,patchMix)*offset;
    float pigmentScale=pigmentWidth();
    vec2 colorDx=dx*pigmentScale,colorDy=dy*pigmentScale;
    vec4 tex=textureGrad(albedo,barkTap,colorDx,colorDy);
    vec4 sampleN=textureGrad(normalTex,barkTap,dx,dy);
    if(patchMix>0. && patchMix<1.){
     vec4 otherN=textureGrad(normalTex,barkUV+offset,dx,dy);
     patchMix=sat(patchMix+3.2*patchMix*(1.-patchMix)*(otherN.a-sampleN.a));
     tex=mix(tex,textureGrad(albedo,barkUV+offset,colorDx,colorDy),patchMix);
     sampleN=mix(sampleN,otherN,patchMix);
    }
   #elif defined(STONE) || defined(PEBBLE) || defined(SCAN_BARK)
    vec4 tex=finePigment(coord);
   #else
    vec4 tex=texture2D(albedo,coord);
   #endif
  #endif
  #if defined(FOLIAGE) && defined(LEAF_MASK) && !defined(BLADE)
   // Preserve the full quad derivatives before the alpha test.
   vec2 leafDx=dFdx(coord),leafDy=dFdy(coord);
   // The smallest linear mips store area, not a binary cutout. Resolve
   // their mean alpha directly on both WebP and ASTC. The near edge and
   // the blade atlas (which stores droplets in alpha) stay untouched.
   float footprint=max(dot(leafDx,leafDx),dot(leafDy,leafDy));
   float subpixel=smoothstep(.00038,.009,footprint);
  #else
   const float subpixel=0.;
  #endif
  #if defined(FOLIAGE) || defined(SWARD)
   #ifdef BLADE
    float bead=1.-smoothstep(.61,.983,tex.a);
    if(tex.a>.4)tex.a=1.;
   #endif
   // Only protect the first-person near plane. In third person the
   // entire leaf remains between the camera and the traveler.
   if(!reflected && focus.w<.5){
    float clearance=smoothstep(.045,.14,length(pos-cameraPosition));
    if(multisample)tex.a*=clearance;
    else if(clearance<.5)discard;
   }
   if(multisample && !reflected){
    float spread=clamp(fwidth(tex.a),.085,.72);
    alpha=mix(smoothstep(.395-.5*spread,.395+.5*spread,tex.a),tex.a,subpixel);
    #ifdef TREE_ORIGIN
     // Keep alpha-to-coverage for the leaf cutout. Using alpha for LOD
     // as well would leave uncovered samples between the two draws.
     if(coverage<=threshold())discard;
    #elif defined(RANGE_FADE)
     alpha*=coverage;
    #endif
    if(alpha<.035)discard;
   } else {
    // Decorrelate the coverage test from the tree LOD split.
    float area=fract(52.982*fract(dot(floor(gl_FragCoord.yx),vec2(.06711056,.00583715))+.381));
    if(tex.a<=mix(.39,area,subpixel))discard;
    #ifdef RANGE_FADE
     if(coverage<1. && coverage<=threshold())discard;
    #endif
   }
  #elif defined(RANGE_FADE)
   if(coverage<1. && coverage<=threshold())discard;
  #endif
  if(!gl_FrontFacing)n=-n;
  geometric=n;
  base=linearize(tex.rgb)*tint;
  #ifdef NACRE
   // Species occupy separate integer UV intervals. Keep growth lines
   // in shell space and filter the fine ridges at a distance.
   float kind=floor(coord.x);
   float u=fract(coord.x),vShell=coord.y;
   float linePhase=6.283185*(u*(kind==2.?36.:73.)+.33*sin(vShell*13.)+.32*tex.r);
   float lines=sin(linePhase)*(1.-smoothstep(.65,3.1,fwidth(linePhase)));
   float bands=.5+.5*cos(32.*vShell+2.6*sin(82.*u)+2.7*tex.g);
   float marks=smoothstep(.37,.66,.39*tex.g+.47*bands+.23*tex.b);
   vec3 ivory=vec3(.845,.795,.68);
   vec3 enamel=mix(ivory,vec3(.32,.103,.036),marks);
   if(kind==0.)enamel=mix(enamel,vec3(.94,.48,.32),smoothstep(.92,.997,u));
   if(kind==1.){
     vec2 spot=vec2(u*12.,vShell*23.)+tex.gb*.74;
     spot.x+=.4*sin(spot.y*2.);
     float fleck=1.-smoothstep(.16,.32,length(fract(spot)-.5));
     enamel=mix(vec3(.086,.026,.014),vec3(.92,.71,.42),fleck+.19*marks);
     enamel=mix(enamel,ivory,smoothstep(.36,.49,abs(vShell-.5)));
   }
   if(kind==2.)enamel=mix(ivory,vec3(.65,.33,.205),(.36+.58*marks)*(1.-u));
   base=enamel*tint*(.89+.16*tex.r+.067*lines);
   n=normalize(n-surfaceSlope(geometric,.000085*lines+.00016*tex.b));
   rough=kind==1.?.22:.47;
  #endif
  float cavity=.5;
  #ifdef FOLIAGE
   vec4 habit=plantFinish(coord);
   float shelter=sat(.79*leafMoisture+.56*(1.-sat(roomLight.r))+.19*roomLight.a);
   float supply=forestWeather.x+.15*forestWeather.y+.095*humidity*shelter;
   float airLoss=forestWeather.z*(1.-.84*shelter);
   float upward=smoothstep(-.52,.61,geometric.y);
   float dew=sat(supply*habit.y*(.76+.27*upward)*(1.-.39*airLoss));
   // Catch the most water on the skyward face. Light sliding over the
   // moving cuticle follows the gradient of its actual downward travel.
   float rainFilm=caughtRain.x*(.18+.82*upward)*(.60+.4*habit.w);
   dew=max(dew,caughtRain.x*(.24+.76*upward));
   #if defined(SOFT) || defined(EPIPHYTE)
    // Unresolved mist leaves a thin film on exposed fronds between
    // direct hits. Back-facing leaflets stay drier. Only hits bend them.
    vec3 toPool=pos-fallSpray[2].xyz;
    bool nearSpray=showSurface && dot(toPool,toPool)<6.25 && fallSpray[2].w>0.;
    if(nearSpray){
      float damp=bankMist(pos,geometric,fallSpray[0],fallSpray[1],fallSpray[2]);
      dew=max(dew,damp*(.35+.48*upward));
      rainFilm=max(rainFilm,damp*(.19+.37*upward)*habit.w);
    }
   #endif
   #if defined(FLEX) && (defined(BLADE) || defined(STALK) || defined(MUSA))
    if(caughtRain.x+rainSlots.w>0.)
   #else
    if(caughtRain.x>0.)
   #endif
    n=normalize(n+n.y*surfaceSlope(n,caughtRain.y));
   float waterBead=0.;
  #endif
  #ifdef NORMAL_MAP
   #if defined(FOLIAGE) && defined(LEAF_MASK) && !defined(BLADE)
    // Tissue shares a sample with the normal. Recover only a quarter of
    // the colour correction in slow, opaque interiors. Leave the cutout,
    // fast flutter, unsupported bends and glossy dew at the original LOD.
    float slow=step(.999,leafDrift.z)*(1.-smoothstep(.04,1.,dot(leafDrift.xy,leafDrift.xy)));
    float veins=mix(1.,pigmentWidth(),.25*slow*smoothstep(.72,.96,tex.a));
    vec4 sampleN=textureGrad(normalTex,coord,leafDx*veins,leafDy*veins);
   #elif defined(GRASS)
    vec4 sampleN=texture2D(normalTex,grassUV);
   #elif !defined(TILED_BARK)
    vec4 sampleN=texture2D(normalTex,coord);
   #endif
   vec3 bump=sampleN.rgb*2.-1.;
   #if defined(LEAF_MASK) || defined(MARISOL) || defined(SWARD) || defined(GRASS)
    // Packed XY frees blue for roughness or grass transmission. Account
    // for small overflows at grazing normals after WebP decoding.
    bump.z=sqrt(max(.01,1.-dot(bump.xy,bump.xy)));
   #endif
   #ifdef MARISOL
    wet=1.-smoothstep(.0,.08,pos.y-seaLine);
    rough=mix(clamp(sampleN.b,.28,.9),.24,wet);
    film=.34*wet;
    base*=1.-.21*wet;
   #elif !defined(BLADE) && !defined(TRAVELER)
    // Poly Haven normal maps use positive Y up. Images load unflipped.
    bump.y=-bump.y;
   #endif
   #if defined(RUNOFF) || defined(BARK) || defined(ROOTS) || defined(PEBBLE)
    cavity=sat(.5+1.64*(.52-sampleN.a));
    float height=(sampleN.a-.52);
    #ifdef BARK
     #ifdef PALM_CANE
      bump.xy*=.26;
     #else
      bump.xy*=1.17;
     #endif
     vec3 ridge=surfaceSlope(n,height*.0055);
    #else
     vec3 ridge=surfaceSlope(n,height*.0017);
    #endif
    #ifdef COCONUT
     // Scars from shed leaves. Suppress the narrow lip below a pixel.
     float phase=coord.y*13.2+.15*sin(coord.y*6.31)+.067*sin(12.566*coord.x+coord.y*4.9)+.055*height;
     float resolved=1.-smoothstep(.08,.39,fwidth(phase));
     float ring=fract(phase+.5)-.5;
     float lip=1.-smoothstep(.015,.132,abs(ring));
     base*=1.+resolved*(.115*lip-.21*(1.-smoothstep(.014,.084,abs(ring-.105))));
     bump.y+=resolved*lip*ring*4.7;
    #endif
    #ifdef BARK
     n=normalize(perturb(n,barkUV,bump)-ridge);
    #else
     n=normalize(perturb(n,coord,bump)-ridge);
    #endif
   #else
    #ifdef BLADE
     bump.xy*=1.-.58*bead*(1.-dew);
    #endif
    #ifdef TILED_BARK
     n=perturb(n,barkUV,bump);
    #else
     n=perturb(n,coord,bump);
    #endif
   #endif
  #endif
  #ifdef TRAVELER
   rough=.73;
   #ifdef PART_SKIN
    base*=vec3(.85,.65,.54);
    rough=.62;
    spec=.024;
   #elif defined(PART_HAIR)
    if(tex.a<.39)discard;
    // Soft, broad sheen along a clump. Its UV runs from root to tip.
    rough=.49;
    spec=.016;
    ao=.66+.33*smoothstep(.12,.76,coord.y);
   #elif defined(PART_EYES)
    rough=.24;
    spec=.036;
   #elif defined(PART_BROWS)
    if(tex.a<.49)discard;
    base*=vec3(.34,.25,.21);
   #elif defined(PART_SHIRT)
    base*=.945+.11*texture2D(grit,coord*8.).b;
   #elif defined(PART_SHORTS)
    rough=.82;
   #endif
   float depth=seaLine-pos.y;
   float stain=1.-smoothstep(-.043,.04,pos.y-legLine+.032*(detail-.5));
   wet=max(stain,smoothstep(-.054,.0,depth));
   subsurface=smoothstep(.004,.057,depth);
   film=wet*(1.-subsurface)*.52;
   base*=mix(1.,.76,wet);
   rough=mix(rough,.285,wet);
  #endif
  #ifdef ROOTS
   vec3 cavities=texture2D(armTex,coord).rgb;
   vec2 ringsUV=pos.xz*1.12+pos.y*vec2(.51,.34);
   float furrow=texture2D(grit,ringsUV).b;
   vec3 bark=texture2D(earth,ringsUV*.73).rgb;
   base*=mix(vec3(.94,1.,.96),bark*2.49,.45)*(.64+.48*furrow+.23*detail);
   float lichen=smoothstep(.49,.94,detail*.57+bark.g*.68+furrow*.29)*smoothstep(.0,.8,n.y);
   base=mix(base,vec3(.051,.079,.019),.65*lichen);
   base*=.39+.61*cavities.r;
   ao=.28+.66*cavities.r;
   vec2 grain=texture2D(earthN,ringsUV).rg*2.-1.;
   n=normalize(n+.29*vec3(grain.x,0.,-grain.y));
   rough=clamp(.72*cavities.g+.125,.36,.88);
   spec=.023;
  #endif
  #if defined(SELVA) || defined(PACHIRA_WOOD)
   // Use the measured bark roughness. The tiled bark also carries height,
   // while the Pachira UV atlas has a scan of the occlusion in each fork.
   rough=clamp(tex.a,.31,.95);
   #ifdef SELVA
    cavity=sat(.31+1.62*(.685-sampleN.a));
    n=normalize(n-surfaceSlope(geometric,.0034*sampleN.a));
    ao=1.-.24*cavity;
   #else
    cavity=1.-sampleN.a;
    ao=.6+.4*sampleN.a;
   #endif
  #endif
  #ifdef SCAN_BARK
   // Keep the scan's UV islands intact. A second, metre-scaled bark
   // height field restores the grain on large buttresses. Two oblique
   // projections keep the pores visible as a branch turns away.
   vec2 firstUV=vec2(pos.x+.23*pos.z,.74*pos.y-.18*pos.z);
   vec2 secondUV=vec2(pos.z-.23*pos.x,.74*pos.y+.18*pos.x);
   float grain=mix(texture2D(barkDetail,firstUV).a,texture2D(barkDetail,secondUV).a,
                   smoothstep(.14,.86,abs(geometric.x)));
   float mottle=texture2D(grit,pos.xz*.35+pos.y*vec2(.16,-.11)).r;
   float crust=smoothstep(.61,.76,.67*mottle+.33*detail+.32*(grain-.685)+.09*geometric.y);
   n=normalize(n-surfaceSlope(geometric,.0026*grain));
   base=mix(base,vec3(dot(base,vec3(.32,.57,.11)))*vec3(1.13,1.,.85),.46);
   base*=1.+.83*(grain-.685)+.44*(mottle-.5);
   base=mix(base,vec3(.149,.16,.116)*tint,crust*.59);
   rough=mix(rough,.82,crust);
  #elif defined(TILED_BARK)
   base*=1.+.62*(field.r-.5)+.34*(detail-.5);
  #elif defined(WOOD)
   // Vertical bark grain and patches of pale crustose lichen on the
   // sheltered, upper faces of mature forks. No extra texture bindings.
   vec2 grainUV=vec2(.67*pos.x+.52*pos.z,.27*pos.y-.18*pos.z);
   // The scan has its own UV islands. Warp only the detail layer so
   // the painted folds and their normals still follow each buttress.
   vec3 patchNoise=texture2D(grit,vec2(.39*pos.z-.27*pos.x,.19*pos.y+.11*pos.x)).rgb;
   vec3 grain=texture2D(grit,grainUV*3.17+.37*patchNoise.rg).rgb;
   float pores=grain.g-.5;
   n=normalize(n-surfaceSlope(n,.0016*pores));
   base=mix(base,vec3(dot(base,vec3(.32,.57,.11)))*vec3(1.08,1.,.89),.36);
   base*=.72+.27*grain.r+.29*pores+.34*patchNoise.b;
   float crust=smoothstep(.60,.75,.25*grain.b+.24*patchNoise.g+.39*detail+.12*humidity+.13*geometric.y);
   base=mix(base,vec3(.16,.169,.119),crust*.67);
   rough=.79;
  #endif
  #ifdef MOSS
   base*=mix(vec3(.69,.75,.7),vec3(.47,.71,.44),smoothstep(.06,.82,n.y+.35*detail));
   rough=.83;
   ao=.81;
  #endif
  #if defined(ROOTS) || defined(MOSS) || defined(BARK) || defined(WOOD)
   #ifdef BARK
    #ifdef PALM_CANE
     rough=mix(.60,tex.a,.24);
    #else
     rough=tex.a;
    #endif
    ao=1.-.24*cavity;
   #endif
   // Moist sheltered bark retains a little film in the scan's grooves
   // after the sun has dried the high points.
   float shadeDamp=sat(.28*humidity+.22*detail+.26*coast.b+.52*leafMoisture);
   rough=clamp(rough+.085*(cavity-.5)-.06*leafMoisture,.29,.95);
   wet=sat((.09+.61*cavity)*shadeDamp);
   #ifdef MOSS
    wet*=.66;
   #endif
   rough=mix(rough,.43,wet);
   base*=mix(vec3(1.),vec3(.62,.68,.57),wet);
   film=.19*wet*wet;
  #endif
  #if defined(STONE) && defined(PACKED_ARM)
   vec3 arm=texture2D(armTex,coord).rgb;
   ao=.16+.84*arm.r;
   rough=.4+.55*arm.g;
   cavity=sat(cavity*.76+.56*(1.-arm.r));
   base=mix(base,vec3(dot(base,vec3(.2126,.7152,.0722))),.55)*.94;
   base*=.88+.2*texture2D(grit,pos.xy*1.3+pos.z*.69).r;
   ao*=.72+.28*smoothstep(-.04,.27,pos.y);
  #elif defined(RUNOFF)
   vec3 arm=vec3(1.,rough,0.);
  #endif
  #ifdef RUNOFF
   // Sample the moving waterline at the pixel. Keep incident spray,
   // the draining skin and moisture held in the stone separate.
   // The encoded front tops out at .66 m, with .32 m of spray reach.
   vec4 front=vec4(0.);
   if(pos.y<=max(.66,seaLine)+.32)front=runoffFront(pos.xz+.034*geometric.xz);
   float level=seaLine;
   if(pos.y<.69&&pos.y>-.44)level=seaHeight(pos.xz,t)+rippleAt(pos.xz).z;
   float depth=level-pos.y;
   float width=clamp(fwidth(depth),.002,.025);
   float contact=smoothstep(-.018-width,.006+width,depth);
   subsurface=smoothstep(.006,.075,depth);
   float skin=1.-subsurface;
   vec2 damp=stoneWater(pos.xz+.085*geometric.xz,pos.y+.018*(.49-cavity));
   vec2 sizeUV=vec2(textureSize(drainageMap,0));
   float pixel=max(length(dFdx(coord)*sizeUV),length(dFdy(coord)*sizeUV));
   float lod=max(.0,log2(max(1.,pixel))+.18);
   // Time to each outlet decreases downstream. Vary the supply speed
   // without changing the course of the channels from one wave to another.
   float phase=3.15*t+.53*sin(1.45*t+11.*tint.r)+23.*tint.r;
   vec2 clock=vec2(cos(phase),-sin(phase));
   vec3 route=riverProfile(coord,lod,clock);
   float cavityTrace=smoothstep(.13,.68,cavity);
   float wick=.006+.033*cavityTrace+.023*route.r+.019*(detail-.42);
   float high=max(level,front.g);
   float rim=1.-smoothstep(-.028,.060,pos.y-high-wick);
   float spray=coast.a*(1.-smoothstep(.08,.32,pos.y-high))*front.a;
   float supply=sat(damp.y+.34*spray);
   float recent=smoothstep(.005,.34,supply);
   float retreat=smoothstep(.003,.052,-depth);
   float moving=retreat*recent*(.53+.47*smoothstep(.0,.078,high-level));
   // The scan's first channel ranks hollows by depth below their spill
   // points. As rain accumulates a level film spreads onto their margins.
   vec3 rain=stoneRain(roomLight.r,geometric.y,siteRain);
   float pool=retreat*smoothstep(.65,.96,geometric.y)*smoothstep(.07,.56,rain.z)
             *smoothstep(.065,.34,route.r-.46*(1.-rain.z));
   moving=max(moving,retreat*rain.y);
   float sheet=max(contact,1.-smoothstep(-.016-width,.016+width,
                    pos.y-max(level,front.b)-.32*wick-.014*route.g*recent));
   // Low spots hold water after the crown has cleared. The trailing
   // stain is diffuse and cannot continue feeding a moving rivulet.
   float storage=max(pool,route.r*smoothstep(.002,.24,supply));
   // Resolve narrow wet paths inside the scan's drainage channels.
   // World-space XZ keeps them vertical on a wall and the same physical
   // size on every instance. A bead moves down each irregular path.
   vec3 dx=dFdx(pos),dy=dFdy(pos);
   float footprint=max(length(dx),length(dy));
   float closeFilm=(1.-smoothstep(.0016,.0065,footprint))*(1.-smoothstep(.55,.91,abs(geometric.y)));
   vec2 paths=texture2D(grit,1.43*pos.xz+pos.y*vec2(.054,-.036)).rg;
   float thread=smoothstep(.41,.67,paths.g+.13*(paths.r-.5));
   float bulge=max(.0,cos(pos.y*87.+t*16.+5.*paths.r+23.*tint.r));
   float drops=thread*bulge*bulge;
   float stream=(.43*route.g+.81*route.b)*moving*mix(1.,.36+.78*thread+.52*drops,closeFilm);
   vec3 beadSlope=surfaceSlope(geometric,.00035*thread+.00092*drops);
   // As the water retreats the convex ridges clear first. Keep a
   // continuous reflecting sheet only at the advancing contact.
   float clearRidge=retreat*(1.-sat(.32*route.r+.81*route.g));
   // Release the broad sheet first. Water stored in a groove keeps
   // feeding narrow moving beads after the open face loses its gloss.
   float receding=retreat*smoothstep(.004,.083,high-level);
   sheet*=1.-receding*(1.-supply)*(.96-.72*route.r);
   float coat=sat(max(sheet*(1.-.87*clearRidge),.19*supply)+stream+.56*storage+.08*spray);
   coat=max(coat,max(pool,rain.x*(.23+.29*cavityTrace)));
   float pore=smoothstep(.016,.64,damp.x*(.78+.34*cavityTrace+.21*arm.g+.23*route.r));
   wet=sat(max(max(contact,.92*rim),.92*pore)+.22*spray);
   wet=max(wet,sat(rain.x+.52*rain.y*route.g+pool));
   #if ${fallsFilm}
    // Large bank scans share a material with the shore. Only evaluate
    // waterfall spray inside the reach of the three impact regions.
    vec3 offset=pos-vec3(${falls.x - 1.1},${falls.y + .7},${falls.z}.);
    if(dot(offset,offset)<9.){
     float driftMist=bankMist(pos,geometric,fallSpray[0],fallSpray[1],fallSpray[2]);
     wet=max(wet,.91*smoothstep(.04,.61,driftMist*(1.+.31*cavityTrace)));
     mistCoat=smoothstep(.13,.68,driftMist*(.73+.56*thread+.24*cavityTrace));
     coat=max(coat,mistCoat);
    }
   #endif
   #if defined(STONE) || defined(PEBBLE)
    float sediment=depth>.014?plungeBasin(pos.xz,depth):0.;
    // Project at a fixed scale across the scans, including steep faces.
    // The stain is tied to long-term exposure. Only the water film moves.
    vec3 tri=geometric*geometric;
    tri=tri*tri*tri;
    tri/=max(.001,tri.x+tri.y+tri.z);
    vec3 site=pos/0.64+tint.r*vec3(1.3,2.8,-1.1);
    vec3 relief=tri.x*texture2D(intertidal,site.zy).rgb+
                tri.y*texture2D(intertidal,site.xz).rgb+
                tri.z*texture2D(intertidal,site.xy).rgb;
    float exposed=1.-channelMix(pos.xz)*smoothstep(.15,2.4,pos.z);
    float low=pos.y-.11*(detail-.48)-.064*(route.r+cavityTrace)-.033*(relief.r-.45);
    float weather=exposed*(1.-smoothstep(.04,.29,low));
    float shelter=sat(.49*cavityTrace+.51*route.r);
    float stain=max(weather,pore*.74)*(.38+.62*shelter);
    base*=mix(vec3(1.),vec3(.42,.46,.43),stain);
    float grain=relief.r-.46;
    float pits=(.0012+.0019*stain)*grain;
    float shell=0.;
    #ifdef STONE
     // Interrupted colonies favour stable rock. Green turf remains
     // lower, in pockets below the pale upper splash-zone colonies.
     float patchiness=.44*detail+.22*relief.r+.34*shelter;
     float turf=exposed*(1.-smoothstep(-.042,.113,low))*smoothstep(-.67,-.21,low)
                *smoothstep(.32,.54,patchiness+.095*geometric.y);
     vec3 algae=mix(vec3(.012,.035,.009),vec3(.092,.159,.028),sat(.48+1.7*grain));
     base=mix(base,algae,turf*.84);
     pits+=.0026*turf*(grain+.35);
     float belt=exposed*smoothstep(-.11,.035,low)*(1.-smoothstep(.19,.385,low))
                *smoothstep(.19,.39,patchiness);
     float plate=relief.b*2.-1.;
     shell=belt*smoothstep(.02,.48,relief.g);
     pits+=.006*relief.g*belt;
     base*=1.-.71*belt*max(0.,-plate);
     base=mix(base,vec3(.58,.53,.44)*max(.036,plate),shell);
     rough=mix(rough,.84,shell);
    #endif
    base*=1.+(.26+.52*stain)*grain;
    vec3 micro=surfaceSlope(geometric,pits);
    n=normalize(n-micro*(.66+.47*weather+.42*shell));
   #endif
   base*=mix(vec3(1.),vec3(.39,.414,.398),wet);
   base*=1.-.12*cavity-.19*stream;
   #if defined(STONE) || defined(PEBBLE)
    // Below the waterfall, scoured mineral faces replace the intertidal
    // stain and dark draining coat. Hold sediment in the measured pits
    // and leave the exposed shoulders bright enough to catch sky fill.
    if(sediment>0.){
      float shoulder=smoothstep(.06,.91,1.-cavity+.61*grain);
      vec3 mineral=linearize(tex.rgb)*vec3(.78,.79,.76);
      mineral+=vec3(.148,.124,.092)*(.15+.85*shoulder);
      mineral*=tint*clamp(.74+.51*shoulder+.83*grain,.45,1.48);
      base=mix(base,mineral,sediment);
      ao*=1.-.22*sediment*(1.-shoulder);
    }
   #endif
   film=skin*sat(.17*wet+.91*coat);
   glaze=skin*sat(.11*wet+.90*coat);
   rough=mix(rough,.405,wet);
   rough=mix(rough,.209+.086*arm.g,skin*coat);
   rough=mix(rough,.158,skin*sat(stream+.8*storage));
   vec3 coatN=normalize(mix(n,geometric,skin*(.44*coat+.12*wet)));
   // Thicknesses in metres. Convert the chart gradient to a surface
   // gradient using the local scale and orientation, even on mirrored UVs.
   vec2 slope=vec2(0.);
   if(skin>.001 && (moving*route.g>.001 || supply>.002)){
     vec2 stepUV=.88*exp2(lod)/sizeUV;
     vec3 weight=vec3(.00077*smoothstep(.002,.24,supply),.00091*moving,.00175*moving);
     slope=filmSlope(coord,stepUV,lod,clock,weight);
   }
   vec3 ax=cross(dy,geometric),ay=cross(geometric,dx);
   float area=dot(dx,ax);
   vec3 grad=(ax*dot(slope,dFdx(coord))+ay*dot(slope,dFdy(coord)))
             *sign(area)/max(abs(area),1.e-10);
   grad+=beadSlope*(moving*route.g*closeFilm);
   n=normalize(coatN-grad*skin*inversesqrt(1.+12.*dot(grad,grad)));
   if(pool>.001){
     vec2 rings=vec2(0.);
     float nearPool=1.-smoothstep(3.,5.,length(cameraPosition-pos));
     if(nearPool>0. && siteRain.x>0.)rings=nearPool*rainRipples(pos.xz,siteRain.x);
     n=normalize(mix(n,vec3(rings.x,1.,rings.y),pool));
     rough=mix(rough,.114,pool);
   }
   spec=mix(spec,.0204,glaze);
  #elif defined(RIVER_WOOD)
   // Capillary rise in the grain leaves a damp shoulder above the film.
   // Keep the wick soft through short ripples and small rapid crests.
   float depth=seaLine-pos.y;
   float wick=.024+.058*cavity+.029*(detail-.5);
   float rim=smoothstep(-.06,.025,depth+wick);
   float sheet=smoothstep(-.022,.012,depth);
   base*=mix(vec3(1.),vec3(.45,.47,.42),rim*(1.-wet));
   wet=max(wet,rim);
   subsurface=smoothstep(.006,.058,depth);
   film=(1.-subsurface)*(.19*rim+.81*sheet);
   rough=mix(rough,mix(.42,.21,sheet),rim);
  #elif defined(STRANDED) || defined(WOOD)
   // The encoded front peaks at .66 m. Leave room for the wick,
   // draining fingers and spray, then skip the tidal work up the tree.
   float level=seaLine;
   float depth=level-pos.y;
   float width=clamp(fwidth(depth),.002,.025);
   vec2 flowUV=pos.xz*1.12+pos.y*vec2(.042,.073);
   vec2 flowDx=dFdx(flowUV),flowDy=dFdy(flowUV);
   film=0.;
   if(pos.y<max(1.5,seaLine+.44)){
    vec4 front=tidalFront(pos.xz);
    float channel=textureGrad(grit,flowUV,flowDx,flowDy).r;
    float streak=smoothstep(.45,.82,channel+.14*cavity);
    float wick=.015+.064*cavity+.095*(detail-.5);
    float contact=smoothstep(-.018-width,.006+width,depth);
    float highWater=max(level,front.g);
    float cleft=sin(15.*pos.x+8.*pos.z+channel*3.+1.5*sin(pos.y*7.));
    float finger=.012*cleft+.016*(channel-.5)+.009*sin(11.*pos.z-5.*pos.x+4.*pos.y);
    float rim=1.-smoothstep(-.04,.082,pos.y-highWater-wick-finger);
    float recede=smoothstep(.009,.106,highWater-level);
    float tongue=finger*(1.+recede)+recede*.036*streak;
    float runoff=1.-smoothstep(-.033-width,.052+width,pos.y-max(level,front.b)-wick*.39-.046*streak-tongue);
    float dribble=smoothstep(.11,.33,highWater-level)*rim*streak*
      (.26+.31*cavity+.13*sin(pos.y*34.+t*5.1+7.*channel));
    float sheet=max(contact,sat(runoff+.82*dribble));
    float spray=coast.a*(1.-smoothstep(.11,.36,pos.y-highWater))*front.a;
    float woodWet=wet;
    wet=max(wet,sat(max(contact,rim*.9)+.29*spray));
    float seep=smoothstep(.04,.29,wet-woodWet);
    subsurface=smoothstep(.006,.075,depth);
    film=(1.-subsurface)*sat(.18*rim+.82*sheet+.18*spray);
    rough=mix(rough,mix(.47,.19,sheet),max(contact,rim));
    base*=mix(vec3(1.),vec3(.47,.456,.421),seep*wet);
   }
   base*=1.-.12*cavity;
  #endif
  #ifdef FOLIAGE
   float tissue=.78;
   rough=.58;
   spec=.024;
   #ifdef LEAF_MASK
    // One registered sample carries the vein relief, cuticle and thin
    // tissue. Albedo alpha is reserved for coverage and existing beads.
    tissue=1.27*sat((sampleN.a*255.-64.)/180.);
    rough=clamp(sampleN.b,.32,.90);
    float wax=1.-smoothstep(.45,.69,rough);
    wet=dew*wax*habit.w;
    rough=mix(rough,max(.30,.78*rough),wet);
    spec=mix(.019,.034,wax);
    // Warm thick ribs against greener lamina. The surface film darkens
    // diffuse pigment while the shadowed GGX lobe catches direct sun.
    base*=mix(vec3(1.045,.985,.924),vec3(.956,1.024,.99),sat(tissue-.15));
    base*=1.-.074*wet;
   #endif
   ${leafFacesGLSL}
   #ifdef COAST_PALM
    if(!gl_FrontFacing && palmSilver>0.){
     float value=dot(base,vec3(.22,.65,.13));
     float bloom=palmSilver*(1.-.31*wet);
     base=mix(base,vec3(.82,.94,.90)*(1.45*value+.055),bloom);
     tissue*=1.-.43*bloom;
     rough=mix(rough,.73,bloom);
     spec=mix(spec,.018,bloom);
    }
   #endif
   #ifdef RIDGE_LEAF
    // Cecropia has a silvery felt of hairs beneath the blade. Keep the
    // contrast of its veins and the local colour of the individual tree.
    bool felt=!gl_FrontFacing && coord.x<.5 && coord.y<.5;
    if(felt){
     float leafValue=dot(base,vec3(.23,.66,.11));
     base=mix(base,vec3(.77,1.,.81)*(1.64*leafValue+.045),.85);
     tissue*=.81;
     wet=0.;
     rough=.73;
     spec=.015;
    }
   #endif
   base=mix(base,vec3(dot(base,vec3(.22,.63,.15))),.055);
   ao=.62+.32*smoothstep(.035,.63,coord.y);
   #ifdef GRASS
    // A folded sedge blade. Suppress its narrow keel at a distance.
    float bladeX=coord.x*2.-1.;
    float visibleRib=1.-smoothstep(.12,.73,fwidth(bladeX));
    float keel=1.-smoothstep(.03,.24,abs(bladeX));
    n=perturb(n,coord,vec3(.24*visibleRib*bladeX,.0,1.));
    base*=1.+visibleRib*(.31*keel+.12*smoothstep(.72,1.,abs(bladeX)));
    base*=mix(vec3(1.),vec3(1.45,.82,.65),smoothstep(.82,.999,coord.y));
    tissue=.86-.37*keel;
    ao=.54+.46*coord.y;
    rough=.52+.12*keel-.095*dew*(1.-smoothstep(.82,.999,coord.y));
    #ifdef NORMAL_MAP
     tissue*=clamp(sampleN.b*1.5,.55,1.23);
     rough+=.72*(sampleN.a-.50);
    #endif
    spec=.021;
   #elif defined(STALK)
    // Longitudinal stem fibres. Fade ribbing at distance and leave the
    // narrower petioles, whose UVs have constant X, smooth.
    float rib=coord.x*20.+.15*coord.y;
    float visible=smoothstep(.00001,.0001,fwidth(coord.x))*(1.-smoothstep(.12,.42,fwidth(rib)));
    n=perturb(n,coord,vec3(.13*visible*sin(6.283185*rib),.0,1.));
    tissue=0.;
    rough=.55-.10*dew;
    base*=vec3(.21,.23,.135);
   #elif defined(BLADE)
    float dead=step(.5,coord.x)*step(.5,coord.y);
    ao=.65+.32*fract(coord.y*2.);
    float runner=(1.-step(.5,coord.x))*step(.5,coord.y);
    base*=mix(vec3(1.),vec3(.67,.79,.89),dead)*mix(vec3(1.),vec3(.73,.8,.89),runner);
    // Keep mottling on the blade through wind and contact.
    base*=.94+.115*texture2D(grit,5.25*dropOffset).r;
    bead*=dew*(1.-dead);
    rough=mix(rough,.18,bead);
    spec=mix(spec,.026,bead);
    base*=vec3(.9,.93,.84);
   #elif defined(SWARD)
    float tip=fract(3.*coord.y);
    ao=.60+.38*smoothstep(.03,.87,tip);
    // The last two columns contain dry blades. Retain their lower
    // transmission while picking up the measured variation along each blade.
    #ifdef NORMAL_MAP
     tissue=1.20*sat((sampleN.b*255.-64.)/180.)*(1.-.41*step(.75,coord.x));
    #endif
   #elif defined(COMPOUND)
    ao=.73+.25*fract(2.*coord.y);
   #endif
   #ifdef FROND
    ao=.46+.49*smoothstep(0.,.86,coord.y);
    base*=vec3(.9,.98,.88);
   #endif
  #endif
  #if defined(SWARD) && defined(NORMAL_MAP)
   rough=clamp(sampleN.a,.34,.97);
   #ifdef FOLIAGE
    rough-=.085*dew*(1.-smoothstep(.49,.69,rough));
   #endif
   spec=.022;
  #endif
 #endif
 #ifdef FOLIAGE
 ${leafWaterGLSL}
 #endif
 // Keep shadow bias on the geometric surface. Filter the sharpest
 // highlights where many normal variations occupy one display pixel.
 // Blend the last metres of the local projection into canopy shelter
 // on the trail, trunks and leaves, including the eastern switchbacks.
 float inland=smoothstep(9.,17.,max(pos.z,pos.x-28.));
 float outside=mix(1.,.10+.90*smoothstep(.18,.95,roomLight.r),inland);
 float sh=visibility(pos,geometric,outside);
 #ifdef FOLIAGE
  sh*=cloudLight(pos);
 #else
  vec3 direct=clearSun*cloudBeam;
 #endif
 #if defined(GROUND) || defined(STONE) || defined(LIMESTONE) || defined(LEAF_MASK) || defined(TILED_BARK) || defined(SCAN_BARK)
  vec3 dxN=dFdx(n),dyN=dFdy(n);
  float variance=min(.062,.036*(dot(dxN,dxN)+dot(dyN,dyN)));
  rough=sqrt(sqrt(square(square(rough))+square(variance)));
 #endif
 float nl=max(0.,dot(n,sun));
 #if defined(STONE) || defined(LIMESTONE) || defined(ROOTS) || defined(BARK) || defined(GROUND) || defined(WOOD)
  if(advancedLight)sh*=microVisibility(ao,sat(dot(geometric,sun)));
 #endif
 #ifdef GROUND
  // Contact blocks sky fill, without changing albedo or direct sunlight.
  ao*=1.-.38*soleMask;
  // Shadow the illuminated grains and their specular lobe before the
  // water refracts the bed. Sky fill and coast reflections stay visible.
  if(showSurface && sh>.001 && soil<1.){
    float area=abs(beadDx.x*beadDy.y-beadDx.y*beadDy.x);
    float shadowPixel=max(.46*pixel,sqrt(area));
    sh*=mix(1.,shoreTransmission(pos,geometric,depth,shadowPixel,t),1.-soil);
  }
 #endif
 // The canopy opening controls the directional skylight.
 float openSky=sat(roomLight.r);
 float enclosure=1.-openSky;
 float access=1.-.77*roomLight.a;
 float direction=dot(n.xz,roomLight.gb);
 float hemi=max(.055,.57+.43*n.y);
 float skyWeight=max(.018,hemi*(.294+.706*openSky)+.66*direction);
 vec3 canopyTint=mix(vec3(1.),vec3(.91,1.02,.97),enclosure*enclosure);
 vec3 sky=ambient*skyWeight*canopyTint;
 vec3 ground=vec3(.057,.046,.033)*air*(1.-.74*n.y)*(.8+.2*openSky);
 vec3 fill=(sky+ground)*access*ao;
 // First-order cosine response to two diffuse bounces. Use the final
 // normal, including leaf backs and the relief on wet rock and sand.
 if(bounceKey>=0.){
  float response=max(0.,1.+2.*dot(n,bounceAxis));
  fill+=direct*bounceEnergy*(response*ao);
 }
 float sunFlux=1.;
 #if defined(GROUND)||defined(TRAVELER)||defined(RUNOFF)||defined(STRANDED)||defined(WOOD)||defined(MARISOL)||defined(TUFA)
  // Use the same moving waterline for the wet edge, focused sunlight
  // and absorption. A vertex interpolation can straddle a whole surge.
  #if defined(GROUND)||defined(RUNOFF)
   float lightDepth=depth;
  #else
   float lightDepth=seaLine-pos.y;
  #endif
  vec3 focusPoint=pos;
  #if ${poolReceiver}
   if(lightDepth>.003 && pos.z>19.7 && sh>.001){
     float poolWeight=poolDatum(pos.xz)*smoothstep(.003,.052,lightDepth);
     if(poolWeight>0.){
       vec3 toward=poolLightDir(sun);
       nl=mix(nl,poolIncidence(n,toward,sun.y),poolWeight);
       #ifndef GROUND
        if(causticQuality>.5 && nl*sh>.001){
          #ifdef TUFA
           float floorY=poolBed(creekColumn);
          #else
           float floorY=poolBed(creekCell(pos.xz).b);
          #endif
          focusPoint.xz+=poolWeight*poolRayOffset(toward,pos.y-floorY);
        }
       #endif
     }
   }
  #endif
  sunFlux=solarFocus(focusPoint,lightDepth,nl*sh);
  #if ${plungeReceiver}
   if(sediment>0.){
     // A shadow retains sky fill, but cannot carry a focused sunbeam.
     float beam=sat(.55*direct.g)*sh;
     float skyReturn=plungeFill(n,sun,sunFlux,beam);
     #ifndef GROUND
      skyReturn*=1.64;
     #endif
     float opening=(.64+.36*openSky)*(.48+.52*access);
     fill+=ambient*vec3(1.12,1.,.84)*(sediment*opening*ao*skyReturn);
   }
  #endif
 #endif
 #ifdef FOLIAGE
  float leafY=dot(base,vec3(.2126,.7152,.0722));
  float green=smoothstep(.01,.12,base.g-max(base.r,base.b));
  float keyLight=sh*max(0.,dot(geometric,sun));
  base=mix(base,vec3(leafY)*vec3(1.05,1.,.89),(.095+.105*keyLight)*green);
  base*=1.-green*keyLight*(.13+.18*smoothstep(.12,.39,leafY));
 #endif
 vec3 col=base*(fill+direct*(nl*sh*occ*sunFlux));
 #if defined(GROUND)||defined(TRAVELER)||defined(RUNOFF)||defined(STRANDED)||defined(WOOD)||defined(MARISOL)||defined(TUFA)
  col*=exp(-max(.0,lightDepth)*vec3(.255,.094,.061)*mix(1.,.52,smoothstep(.32,1.,seaLine)));
 #endif
 #ifndef FOLIAGE
  vec3 indirectPart=base*fill;
 #endif
 float grazing=1.-sat(dot(n,v));
 #ifdef FOLIAGE
   // Thin tissue scatters some green and yellow light toward the eye.
   // Both the translucent side and the wax sheen see the same moving gaps.
   float through=pow(max(0.,dot(-v,sun)),7.);
   float sunBack=max(0.,-dot(geometric,sun));
   vec3 transmission=base*vec3(.46,.57,.29)*tissue;
   col+=transmission*direct*sh*sunBack*(.48+.84*through);
   float opening=sat(openSky+.48*direction);
   vec3 leafFill=base*ambient*(.079+.115*openSky)*ao*access*(.18+.82*opening);
   // Diffuse light enters the shaded back of a thin blade through
   // the opposite hemisphere, including skylight through overhead gaps.
   float backSky=sat(.53-.47*geometric.y-.59*direction);
   leafFill+=transmission*ambient*backSky*(.091+.31*openSky)*ao*access;
   col+=leafFill;
   vec3 leafRay=reflect(-v,n);
   float gap=sat(.12+.88*openSky+dot(leafRay.xz,roomLight.gb)*1.49);
   float sheen=(.012+.115*pow(grazing,4.))*(.16+.84*max(0.,leafRay.y));
   #ifdef LEAF_MASK
    sheen*=mix(.53,1.15,1.-smoothstep(.36,.74,rough))+.48*wet;
   #endif
   #ifdef BLADE
    sheen+=bead*(.13+.31*max(.0,leafRay.y));
   #endif
   // Reflected sky follows the local canopy gap. Only the shadowed GGX
   // lobe below adds direct sunlight to the curved water surface.
   sheen+=waterBead*(.062+.29*max(0.,leafRay.y))+.034*wet;
   col+=ambient*gap*sheen*access*(.40+.60*openSky)*(1.-rainFilm);
   if(rainFilm>.001){
    // A water film mirrors bright openings at low angles, with a dark
    // return from the forest floor. Keep the direct sun in the GGX lobe.
    float fresnel=.0204+.9796*square(square(grazing))*grazing;
    vec3 skyReturn=mix(horizon,ambient*1.67,smoothstep(.0,.54,leafRay.y));
    vec3 reflectedLeaf=mix(fill*.22,skyReturn,gap*access*smoothstep(-.12,.16,leafRay.y));
    #if defined(SOFT) || defined(EPIPHYTE)
     // A droplet can reflect the white plunge even when the frond
     // itself is shaded. Its reflection turns with the bending blade.
     if(nearSpray){
       float cone=.06+.14*rough;
       float litFall=max(reflectedFall(pos,leafRay,cone,fallSpray[0],fallSpray[1]),
                         reflectedFall(pos,leafRay,cone,fallSpray[1],fallSpray[2]));
       litFall*=sat(foamAmount);
       reflectedLeaf=mix(reflectedLeaf,ambient*2.17,litFall);
       float glimmer=smoothstep(.18,.77,leafRay.y)*(.18+.82*gap);
       fresnel+=min(.54,.42*waterBead+.14*rainFilm)*(1.-fresnel)*max(litFall,glimmer);
       reflectedLeaf+=ambient*(.62*glimmer+.58*waterBead);
     }
    #endif
    col=mix(col,reflectedLeaf,rainFilm*fresnel);
   }
 #elif defined(TRAVELER)
   #ifdef PART_SKIN
    col+=vec3(.82,.274,.112)*base*direct*sh*.31*max(0.,.45-dot(n,sun))*pow(grazing,2.);
   #elif defined(PART_HAIR)
    vec3 fiber=dFdx(pos)*dFdy(coord.x)-dFdy(pos)*dFdx(coord.x);
    fiber*=inversesqrt(max(1.e-18,dot(fiber,fiber)));
    float along=dot(fiber,normalize(v+sun));
    col+=direct*sh*vec3(.021,.016,.011)*pow(max(0.,1.-along*along),16.)*max(0.,dot(n,sun));
   #elif defined(PART_SHIRT) || defined(PART_SHORTS)
    col+=base*(fill+direct*sh*max(.0,dot(v,-sun)))*.38*pow(grazing,3.);
   #endif
 #endif
 float specScale=.74-.32*film;
 #if ${fallsFilm}
  specScale=mix(specScale,.93,mistCoat*film);
 #endif
 col+=direct*sh*ggx(n,v,rough,spec)*specScale*(1.-.93*subsurface);
 #ifndef FOLIAGE
 if(film>.014){
  vec3 refl=reflect(-v,n);
  float skyAccess=sat(.06+.94*openSky+dot(refl.xz,roomLight.gb));
  #ifdef GROUND
   // A draining sheet reflects the coast even in a palm's shadow.
   // Direct sunlight is already shadowed in the specular term above.
   float ct;
   float fresnel=waterFresnel(sat(dot(n,v)),ct)*film*(.64+.36*film);
   vec3 reflectedColor=mix(fill*.36,skyColor(refl,0.),skyAccess*smoothstep(-.08,.19,refl.y));
   // Reuse the same mirrored coast as the water, with blur from sand roughness.
   if(mirrorDetail>0&&!reflected && pos.y>-.3 && pos.y<.48){
    float blur=clamp(rough*rough*11.+.17*length(cameraPosition-pos),.0,4.);
    vec4 coastColor=coastReflection(sandReflection,mirrorVP,pos,refl,blur,0.);
    reflectedColor=mix(reflectedColor,coastColor.rgb,.85*coastColor.a);
   }
  #elif defined(TUFA) && !defined(CLIFF)
   // On the cascade, a shaded wet groove can still face a bright canopy
   // opening. Only the direct GGX highlight above sees the sun disc.
   // Keep the single air/water interface on the stone, and mask grazing
   // facets with the same microfacet width as the wet substrate.
   float ct,mu=sat(dot(n,v)),width=rough*rough;
   float filmMask=2.*mu/(mu+sqrt(mix(width*width,1.,mu*mu)));
   float fresnel=waterFresnel(mu,ct)*film*filmMask;
   float stoneGap=skyAccess*smoothstep(-.08,.19,refl.y);
   vec3 reflectedColor=fill*.36;
   if(stoneGap>0.)reflectedColor=mix(reflectedColor,skyColor(refl,0.),stoneGap);
  #else
   float fres=pow(1.-sat(dot(n,v)),4.);
   float fresnel=(.0204+.73*fres)*film*(.47+.53*sh);
   float disc=1.;
   #if ${fallsFilm}
    disc-=mistCoat;
   #endif
   vec3 reflectedColor=mix(fill*.36,skyColor(refl,disc),skyAccess*smoothstep(-.08,.19,refl.y));
  #endif
  #ifdef RUNOFF
   // Water coating reflects the bright sky and the lagoon, including
   // a low-frequency return on facets that face down into the water.
   vec3 seaLight=ambient*vec3(.26,.51,.54)+direct*vec3(.093,.153,.141)*(.4+.6*sh);
   // Faint return from turbulent water just outside the wet face.
   if(plankton>0. && abs(pos.y-seaLine)<.44){
     vec2 basinPoint=pos.xz+.20*geometric.xz+.14*refl.xz;
     float local=plankton*lingeringLight(basinPoint)*(1.-smoothstep(.018,.44,abs(pos.y-seaLine)));
     seaLight+=vec3(.004,.19,.37)*local;
     col+=base*vec3(.001,.046,.081)*local*wet;
   }
   float lagoon=1.-smoothstep(.4,1.2,pos.y-seaLine);
   reflectedColor=mix(reflectedColor,seaLight,.72*glaze*openSky*lagoon*(1.-smoothstep(-.55,.02,refl.y)));
   col+=direct*sh*glaze*ggx(n,v,mix(.33,.172,glaze)+.04*cavity,.0204)*(.52*disc);
  #endif
  #if ${fallsFilm}
   // The opaque pass precedes the waterfall. Approximate its extent
   // from this frame's strikes instead of sampling last frame's colour.
   if(mistCoat>0. && showSurface && foamAmount>0.){
    float spread=rough*rough;
    float upper=reflectedFall(pos,refl,spread,fallSpray[0],fallSpray[1]);
    float lower=reflectedFall(pos,refl,spread,fallSpray[1],fallSpray[2]);
    vec3 whitewater=ambient*(.66+.68*openSky)+direct*(.31*sh);
    reflectedColor=mix(reflectedColor,whitewater,mistCoat*sat(foamAmount)*max(upper,lower));
   }
  #endif
  col=mix(col,reflectedColor,fresnel);
  indirectPart*=1.-fresnel;
 }
 if(advancedLight&&!reflected){
  // Keep the leaf coverage output intact for MSAA. Other surfaces get
  // an estimate of how much light should respond to local occlusion.
  #ifndef SWARD
   alpha=.80*indirectRatio(indirectPart,col);
  #endif
 }
 #endif
 #ifdef FOLIAGE
  if(leafDrift.z>0.)alpha=leafByte();
 #endif
 if(reflected)alpha=1./(1.+8.*gl_FragCoord.w);
 gl_FragColor=vec4(storeLight(mist(col,pos)),alpha);
}`
export function makeSurface(u, textures, id, flags = []) {
  const asset = wetAssets[id]
  if (asset) flags = [...flags, 'RUNOFF']
  // Project the island's reef scan on outcrops and scoured terrain without
  // the runoff atlas authored for that particular boulder's UVs and outlets.
  const textureId = flags.includes('TUFA') || flags.includes('CLIFF') || flags.includes('GROUND') ? 'reef'
    : id === 'grass' ? 'sward' : asset?.material || id
  const use = Object.fromEntries(flags.map((f) => [f, 1]))
  if (u.mobileMaterial?.value ?? !u.multisample.value) use.MOBILE = 1
  // Stems and petioles use their own fibre pattern instead of the leaf atlas.
  if (textures[textureId + '-n'] && !use.STALK) use.NORMAL_MAP = 1
  if (
    use.FOLIAGE && use.NORMAL_MAP &&
    [
      'blade',
      'musa',
      'epiphyte',
      'parlor',
      'frond',
      'coastal-leaf',
      'pachira',
      'ramon',
      'ridge',
      'monstera',
      'quequeste',
      'arum',
      'fern',
      'calathea',
      'bloom',
    ].includes(textureId)
  )
    use.LEAF_MASK = 1
  if (textureId === 'selva' || textureId === 'ficus') use.SELVA = 1
  if (textureId === 'epiphyte' && use.FOLIAGE) use.EPIPHYTE = 1
  if (textureId === 'ridge') use.RIDGE_LEAF = 1
  if (textureId === 'pachira-wood') use.PACHIRA_WOOD = 1
  if (use.SELVA || use.BARK) use.TILED_BARK = 1
  if (use.PACHIRA_WOOD || textureId === 'tree') use.SCAN_BARK = 1
  if (id === 'sward') use.SWARD = 1
  if (asset?.arm) use.PACKED_ARM = 1
  if (id === 'pebble') use.PEBBLE = 1
  if (use.FLEX || use.SOFT || use.ROOTS || use.MOSS || (use.BARK && !use.COCONUT)) use.RANGE_FADE = 1
  const uniforms = {
    ...u,
    fadeSphere: uniform(new T.Vector4(0, 0, 0, 1000)),
    albedo: uniform(textures[textureId]),
    normalTex: uniform(textures[textureId + '-n']),
    barkDetail: uniform(textures['selva-n']),
    armTex: uniform(textures[textureId + '-arm']),
    drainageMap: uniform(textures[(asset?.material || id) + '-runoff']),
    intertidal: uniform(textures.intertidal),
    strata: uniform(textures.strata),
    strataN: uniform(textures['strata-n']),
    earth: uniform(textures.earth),
    earthN: uniform(textures['earth-n']),
  }
  if (use.TUFA && !use.CLIFF) uniforms.fallsMoss = uniform(textures['falls-moss'])
  if (use.FOLIAGE) {
    // No sky disc on leaves. Reuse the directional slot for the clear beam.
    uniforms.direct = u.clearSun
    const finish = leafWeather[id] ?? leafWeather.blade
    uniforms.leafFinish = uniform(new T.Vector4(...finish.slice(0, 4)))
    if (!use.STALK) {
      uniforms.dropScale = uniform(new T.Vector2(finish[4], finish[5]))
      uniforms.leafWater = uniform(textures['leaf-water'])
    }
  }
  const create = (depth) =>
    new T.ShaderMaterial({
      name: id + (depth ? ' depth' : ''),
      uniforms,
      defines: depth ? { ...use, SUN_PASS: 1 } : use,
      colorWrite: !depth,
      alphaToCoverage: Boolean((use.FOLIAGE || use.SWARD) && !depth && u.multisample.value),
      side: flags.includes('DOUBLE') || depth ? T.DoubleSide : T.FrontSide,
      vertexShader: (use.LOCAL_COLOR && !depth ? 'attribute vec3 shade;\n' : '') + vert,
      fragmentShader: depth ? shadow : frag,
    })
  const m = create(false)
  m.sunPass = create(true)
  return m
}
