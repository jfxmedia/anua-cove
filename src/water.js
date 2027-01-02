import { streamAirGLSL } from './stream-air.js'
import { upperWater } from './upper-water.js'
import { rapidSpray } from './rapid-spray.js'
import { brinkFoldGLSL, brinkLightGLSL } from './brink.js'
import { rainFieldGLSL } from './shower-field.js'
import { cloudVertex } from './cloud-shadow.js'
import { insideBody, poolContact } from './cascade-contact.js'
import { cascadeFoam } from './cascade-foam.js'
import { creekPlungeGLSL } from './creek-water.js'
import { raftSurface } from './raft-surface.js'
import { sprayHitsRock } from './falls-rock.js'
import { waterfall } from './waterfall.js'
import { creekAt, falls, landing, sprayBedCeiling } from './jungle-creek.js'
import { fallsLightGLSL } from './falls-light.js'
import { flowFraction } from './rain-cycle.js'
import { waterMotionGLSL } from './surface-motion.js'
import { seaDefines, seaMapsGLSL } from './material-arrays.js'
import { seaProfileDefines } from './sea-profile.js'
import { flashField, planktonGLSL, sprayLight } from './bioluminescence.js'
import { tileIndex, supportsTileBatches } from './visibility.js'
import { streamLife } from './stream-life.js'
import { diveBubbles } from './air-bubbles.js'
import { immersionGLSL, volumeGLSL, undersideGLSL } from './immersion.js'
import { waveletGLSL, waveletField } from './wavelets.js'
import { facetsGLSL } from './caustics.js'
import { sprayLightGLSL, splashFootprintGLSL } from './spray-light.js'
import { seaHaze } from './sea-haze.js'
import * as T from 'three'
import { climateGLSL } from './crown-cover.js'
import { changedItems } from './dynamic-attributes.js'
import { resolveLight } from './light-field.js'
import { poolLensGLSL, refractionGLSL } from './refraction.js'
import { reflectionGLSL, waterShelterGLSL } from './reflection.js'
import { series } from './geometry.js'
import { shoreMesh } from './shore-mesh.js'
import { cornerGLSL, defaultLayers, meshGLSL, particleMarkers } from './water-layers.js'
import { wavesGLSL, seaFragmentWavesGLSL } from './surf.js'
import { first, uniform } from './atmosphere.js'
import { entryProfile, stoneEntry } from './stone-entry.js'
import { flightAt, poolReturns } from './entry-return.js'
import { impactSheets } from './impact-sheets.js'
import { breakerPatches } from './breaker-patches.js'
import { breakingFront } from './breaking-front.js'
import { beachPathsGLSL, driftPeriod } from './foam-drift.js'
import { faceScale } from './swash-roller.js'
import { faceAtlasGLSL, lipLiftGLSL, swashFrontGLSL } from './swash-front.js'
import { bubblePatchGLSL, filmBlendGLSL } from './foam-relief.js'
import { filmShadeGLSL } from './shore-light.js'
import { shoreLookupGLSL } from './shore-pages.js'
import { surfContact } from './surf-contact.js'
import { rockSpray } from './spray.js'
import { rockSheets } from './rock-sheets.js'
import { rng, land, inset } from './coast.js'
export const waveVert =
  rainFieldGLSL +
  cloudVertex +
  cornerGLSL +
  wavesGLSL +
  waveletGLSL +
  faceAtlasGLSL +
  lipLiftGLSL +
  `
${brinkFoldGLSL}
varying float localRain;
attribute vec3 bedProfile;
uniform float t,foamAmount;
uniform bool phoneEffects;
varying vec3 pos;
varying vec2 gradient,depthSlope,bankProfile;
varying float crest,waterDepth,frothHeight,faceOffset;
varying vec2 lipPacking;
varying vec2 pulse;
varying vec3 mirrorShelter;
${waterShelterGLSL}
// Cubic B-spline as four bilinear reads of the packed liquid level.
// Positive weights cannot ring across the wet/dry step. Keep taps
// inside the basin and never filter the air tracer through a stone.
vec3 shorePair(float x){
 float t=fract(x);
 float u=1.-t;
 float a=u*u*u/6.,d=t*t*t/6.;
 float b=(4.-6.*t*t+3.*t*t*t)/6.;
 float l=a+b;
 return vec3(floor(x)-a/l,floor(x)+1.+d/(1.-l),l);
}
float softBank(vec2 p){
 vec2 dims=vec2(textureSize(poolMap,0));
 vec2 at=beachUV(p,0.)*dims-.5;
 vec3 x=shorePair(at.x),z=shorePair(at.y);
 vec4 uv=(vec4(x.xy,z.xy)+.5)/dims.xxyy;
 vec2 a=mix(textureLod(poolMap,uv.yz,0.).rg,textureLod(poolMap,uv.xz,0.).rg,x.z);
 vec2 b=mix(textureLod(poolMap,uv.yw,0.).rg,textureLod(poolMap,uv.xw,0.).rg,x.z);
 return dot(mix(b,a,z.z),vec2(65280.,255.))/32768.-1.;
}
void main(){
 pos=position;
 corner=vec3(equal(ivec3(int(position.y)),ivec3(0,1,2)));
 vec3 foam;
 float arrival;
 vec3 wave=waveSample(pos.xz,t,arrival,true,foam);
 // Keep the solved height on every shore, including the mountain coast.
 float fade=1.-smoothstep(107.,230.,length(pos.xz-cameraPosition.xz));
 vec4 perturbation=rippleAt(pos.xz);
 float wetDepth=wave.x-bedProfile.y;
 if(foam.z>.94 && abs(wetDepth)<.032){
   vec2 delta=pos.xz-cameraPosition.xz;
   float closeUp=1.-smoothstep(4.,12.,dot(delta,delta));
   if(closeUp>0.){
     float blend=closeUp*smoothstep(.94,1.,foam.z)*(1.-smoothstep(.012,.032,abs(wetDepth)));
     float rounded=clamp(softBank(pos.xz)-wave.x,-.003,.003);
     wave.x+=blend*rounded;
     wetDepth=wave.x-bedProfile.y;
   }
 }
 float lift=perturbation.w*smoothstep(.001,.013,perturbation.z);
 pos.y=wave.x*fade+perturbation.z*smoothstep(.006,mix(.084,.031,lift),wetDepth);
 if(pos.x>=${falls.x} && pos.x<${falls.x + 1.24} && abs(pos.z-${falls.z}.)<.65)
   pos.y+=brinkFold(pos.xz,t).x;
 mirrorShelter=waterShelter(pos);
 waterDepth=max(.0,pos.y-bedProfile.y);
 // Keep the centred slope at the waterline and near the camera. Far
 // out on a phone, reuse the centre height for one-sided differences.
 // Only the shading slope changes. Displacement and pulse stay exact.
 vec2 toEye=pos.xz-cameraPosition.xz;
 float forward=phoneEffects?smoothstep(36.,100.,dot(toEye,toEye))*smoothstep(.30,.55,wetDepth):0.;
 gradient=surfaceGradient(pos.xz,t,wave.x,forward);
 depthSlope=gradient-bedProfile.xz;
 // Preserve the dry side of the crossing. Interpolating the clamped
 // column alone moves the waterline to the next row of vertices.
 bankProfile=vec2(pos.y-bedProfile.y,dot(pos.xz-cameraPosition.xz,depthSlope));
 pulse=wave.yz;
 crest=wave.x;
 // A clear toe can receive a spill from the next cell. Move the drawn
 // face only, leaving the depth, wet edge and buoyancy at solved height.
 frothHeight=0.;
 faceOffset=0.;
 lipPacking=vec2(0.);
 if(waterDepth>.0005 && waterDepth<.28 && foamAmount>0.){
   float distance2=dot(pos.xz-cameraPosition.xz,pos.xz-cameraPosition.xz);
   float near=1.-smoothstep(25.,100.,distance2);
   float wet=smoothstep(.004,.024,waterDepth)*(1.-smoothstep(.14,.28,waterDepth));
   float shift=0.;
   if(near>0. && foam.z>0.){
     vec4 face=beachFace(pos.xz)*foam.z;
     shift=(face.g-face.r)*${255 * faceScale};
     lipPacking=near*face.ba;
   }
   if(near>0. && (foam.y>.008 || foam.x>.025 || lipPacking.x>.045)){
     vec2 clump=raftField(pos.xz).rg;
     float mantle=min(.006,.45*waterDepth*foam.x)*clump.r;
     float roll=smoothstep(.008,.84,foam.y)*(.009+.006*foam.x+.014*clump.y);
     // The rolling air and the advancing water share a leading edge.
     frothHeight=min(.36*waterDepth,max(mantle,roll-.5*max(0.,shift)));
     frothHeight=max(wet*frothHeight,lipLift(waterDepth,foam.x,wave.z,lipPacking.x));
     frothHeight*=near*min(1.,foamAmount);
   }
   float support=shift>0.?smoothstep(.001,.008,waterDepth)*(1.-smoothstep(.14,.28,waterDepth)):wet;
   faceOffset=near*support*shift*min(1.,foamAmount);
   pos.y+=frothHeight+faceOffset;
 }
 cloudBeam=cloudLight(pos);
 localRain=siteWeather(pos.xz).x;
 gl_Position=projectionMatrix*viewMatrix*vec4(pos,1.);
}`

const ringEnd = 0.34,
  flashEnd = 0.78,
  sedimentEnd = 2.52

// Keep the simulation's seven slots and their timestamps intact for wakes,
// caustics and drifting sediment. Only the sea draw needs a packed list.
export function seaImpacts(events, plumes) {
  const idle = new T.Vector4(0, 0, -10, 0)
  const active = events.map(() => idle)
  const clouds = plumes.map(() => new T.Vector4(0, 0, 0, 0))
  function select(time, plankton, particles) {
    // Match the subtraction of two f32 uniforms, including at long uptimes.
    const now = Math.fround(time)
    const surfaceEnd = Math.fround(plankton > 0 ? flashEnd : ringEnd)
    let count = 0
    for (let i = 0; i < events.length; i++) {
      const age = Math.fround(now - Math.fround(events[i].z))
      if (age < 0) continue
      if (age >= surfaceEnd && !(particles && plumes[i].z > 0 && age < Math.fround(sedimentEnd))) continue
      active[count] = events[i]
      clouds[count++].copy(plumes[i])
    }
    // Fixed-length shader replays must never see a stale or duplicate hit.
    active.fill(idle, count)
    // The shader reads only xyz for sediment. Use the spare lane for the
    // loop bound, without adding a uniform slot or altering a live plume.
    clouds[0].w = count
  }
  return { active, clouds, select }
}

export const waveFrag =
  meshGLSL +
  first +
  shoreLookupGLSL +
  reflectionGLSL +
  seaFragmentWavesGLSL +
  facetsGLSL +
  resolveLight +
  immersionGLSL +
  seaMapsGLSL +
  planktonGLSL +
  `
uniform vec3 clearSun;
varying float cloudBeam,localRain;
uniform int mirrorDetail;
${brinkFoldGLSL}
${brinkLightGLSL}
uniform float foamAmount,currentBlend,mirrorHeight,causticQuality;
uniform vec4 surfUV;
uniform vec2 surfShift;
uniform vec4 clouds[7];
uniform vec4 fallSpray[3];
${fallsLightGLSL}
uniform mat4 projectionMatrix;
uniform highp sampler2DArray currentMap,rockFlow;
// A simple crossfade halves the variance of two independent samples
// halfway through. The strand threshold turns that into a visible pulse.
// Preserve the channel means of foam.png and normalize the two weights.
${filmBlendGLSL}
${streamAirGLSL}
vec3 foamBlend(vec3 f,vec3 g,float weight,float gain){
 const vec3 mean=vec3(.5115,.3337,.5583);
 return clamp(mean+(mix(f,g,weight)-mean)*gain,0.,1.);
}
vec3 advect(vec2 p,vec2 v,float rate,float scale,float seed){
 // Crossfade the two moving samples as each approaches its reset.
 float a=fract(t*rate+seed),b=fract(a+.5);
 vec2 offset=.68*v/rate;
 vec3 f=foamAt((p-offset*(a-.5))*scale).rgb;
 vec3 g=foamAt((p-offset*(b-.5))*scale+vec2(.34,.7)).rgb;
 float phase=smoothstep(.0,1.,abs(2.*a-1.));
 return foamBlend(f,g,phase,inversesqrt(1.-2.*phase*(1.-phase)));
}
uniform vec2 size,clip;
uniform bool adaptiveWater;
uniform mat4 reflectionVP,worldToBoat;
uniform sampler2D mirror,under,depth;
varying vec3 pos;
varying vec2 gradient,depthSlope,bankProfile;
varying float crest,waterDepth,frothHeight,faceOffset;
varying vec2 lipPacking;
varying vec2 pulse;
varying vec3 mirrorShelter;
${refractionGLSL}
${poolLensGLSL}
float distanceToEye(vec2 uv){
 return eyeDistance(textureLod(depth,uv,0.).r);
}
${undersideGLSL}
${swashFrontGLSL}
${beachPathsGLSL}
// Blend the samples, never the coordinates. Each path restarts only
// while hidden. The outer sea and stream retain their own flow clocks.
vec3 filmAt(vec2 p,vec2 v,float rate,float scale,float seed,vec4 paths,float phase,float beach){
 if(beach<=0.)return advect(p,v,rate,scale,seed);
 vec3 f=foamAt((p-paths.xy)*scale).rgb;
 vec3 g=foamAt((p-paths.zw)*scale).rgb;
 vec3 film=foamBlend(f,g,phase,filmGain(phase,(paths.xy-paths.zw)*scale));
 if(beach<1.)film=mix(advect(p,v,rate,scale,seed),film,beach);
 return film;
}
${bubblePatchGLSL}
${filmShadeGLSL}
// Only foamy pixels near the player read this sparse pair of rotations.
// Their shorter radius measures how much of the original pattern is
// still coherent after stretching, overlap and drainage.
vec3 carriedCells(vec2 p){
 vec2 dims=vec2(textureSize(poolMap,0));
 float ppm=basinScale(dims);
 vec2 at=vec2(0.,dims.y-3.*sandSize.y*ppm)+3.*ppm*(p+sandOffset);
 if(inWindow(p))
   at=vec2(3.*sandSize.x*ppm,dims.y-4.*windowSize.y*8.)+24.*(p-surfOrigin);
 vec4 q=(textureLod(poolMap,at/dims,0.)*255.-128.)/124.;
 float strength=min(length(q.xy),length(q.zw));
 if(strength<.016)return vec3(0.);
 vec2 shift=atan(q.yw,q.xz)*.159154943;
 return vec3(bubbleTurn*p*5.+shift,strength);
}
vec4 movingCells(vec2 uv,vec4 offsets,float phase,float lod,float supply){
 // Below a quarter millimetre the paths are within a single source texel.
 vec2 delta=offsets.xy-offsets.zw;
 if(dot(delta,delta)<.0000000625)
   return bubbleAt(uv-bubbleTurn*mix(offsets.xy,offsets.zw,phase)*5.,lod);
 vec4 a=bubbleAt(uv-bubbleTurn*offsets.xy*5.,lod);
 vec4 b=bubbleAt(uv-bubbleTurn*offsets.zw*5.,lod);
 return exposedCap(a,b,phase,supply);
}
vec4 surfaceCells(vec2 p,vec4 paths,float exchange,float beach,vec2 velocity,float pin,float pixel,float supply){
 vec2 uv=bubbleUV(p);
 float lod=bubbleLod(pixel);
 if(pin>=1.)return bubbleAt(uv,lod);
 vec4 cell=vec4(0.);
 if(beach>0.)cell=movingCells(uv,paths,exchange,lod,supply);
 if(beach<1.){
   vec2 age=fract(1.1*t+vec2(0.,.5));
   float phase=smoothstep(.0,1.,abs(2.*age.x-1.));
   cell=mix(movingCells(uv,.62*velocity.xyxy*(age.xxyy-.5),phase,lod,supply),cell,beach);
 }
 if(pin>0.)cell=mix(cell,bubbleAt(uv,lod),pin);
 return cell;
}
// Dome lighting is independent of wall opacity. A clear window can
// still reflect the sun. Filtered normals flatten as cells get smaller.
vec2 cellLight(vec4 cell,vec2 slope,vec3 view,float height){
 vec2 tilt=height*domeSlope(cell)-slope;
 vec3 cap=normalize(vec3(tilt.x,1.,tilt.y));
 float sunward=max(.0,dot(cap,sun));
 float shine=max(.0,dot(reflect(-view,cap),sun));
 shine*=shine;
 shine*=shine;
 return vec2(sunward,shine*shine*shine*shine);
}
// The fragment needs both height/ripple and transport. They visit
// different atlas entries, but use exactly the same wake patch and UV.
// Keep all three contributing reads and share their coordinate work.
vec4 surfaceWake(vec2 p,out vec4 motion){
 vec2 uv=(p-rippleOrigin)/vec2(32.,14.);
 vec2 edges=min(uv,1.-uv)*vec2(32.,14.);
 vec2 dims=vec2(textureSize(wavelets,0));
 float w=dims.x-wakeRegion.z;
 float shore=smoothstep(.10,1.15,min(edges.x,edges.y));
 vec4 r=vec4(0.);
 if(shore>0.)r=fromRipple(textureLod(wavelets,uv*vec2(w/dims.x,1.),0.))*shore;
 float f=patchAt(p,uv);
 motion=vec4(0.);
 if(f>0.){
   vec2 tc=(vec2(w,0.)+uv*wakeRegion.z)/dims;
   vec4 b=fromRipple(textureLod(wavelets,tc,0.))*f;
   r.xyz+=b.xyz;
   r.w=max(r.w,b.w);
   tc=(vec2(w,wakeRegion.z)+uv*wakeRegion.z)/dims;
   vec4 a=textureLod(wavelets,tc,0.);
   motion=vec4((a.rg*255.-128.)/94.,a.ba)*f;
 }
 return r;
}
${waterMotionGLSL}
${creekPlungeGLSL}
vec4 finishWater(vec3 water,float here){
 // Raindrops break up the mirror beyond the resolved ripple range.
 if(eyeDepth<0.)water=mix(water,.32*horizon,.34*localRain*smoothstep(8.,36.,here));
 water=mix(water,horizon*.62,.78*(1.-exp(-here*.0033)));
 // In the distance the column hides the bed. Carry the light in front
 // of it over foam and glints too. The field ray ends at sea level.
 if(here>9. && eyeDepth<0.){
   vec4 rays=textureGather(lightField,gl_FragCoord.xy/size,1);
   water+=clearSun*(.218*.25*dot(rays,rays)*smoothstep(9.,22.,here));
 }
 return vec4(storeLight(water),1.);
}
void main(){
 float ink=meshLine();
 ivec2 pixelCoord=ivec2(gl_FragCoord.xy);
 float baseDepth=bedDepth(pixelCoord);
 float here=1./gl_FragCoord.w;
 float thickness=baseDepth-here;
 vec2 dx=dFdx(pos.xz),dy=dFdy(pos.xz);
 // A hole in the foam reflects the water below it. Using the slope
 // of the raised blanket here makes the mesh visible in each opening.
 vec2 bend=vec2(dFdx(faceOffset),dFdy(faceOffset));
 vec2 gapChange=vec2(dFdx(thickness),dFdy(thickness));
 vec3 bedX=vec3(dx,dot(depthSlope,dx)),bedY=vec3(dy,dot(depthSlope,dy));
 if(thickness<=.0)discard;
 // Cut the water inside the planks. Follow the raked stem, transom and
 // flared sides in the same local frame as the moving boat.
 vec3 hull=(worldToBoat*vec4(pos,1.)).xyz;
 float plankGap=1.;
 if(abs(hull.x)<1.88 && abs(hull.z)<.91){
   float h=clamp((hull.y-.05)/.42,0.,1.);
   float bow=-1.24-.26*clamp((hull.y-.158)/.464,0.,1.);
   float stern=1.386+.114*clamp((hull.y-.089)/.426,0.,1.);
   float s=clamp((hull.x+1.5)/3.,0.,1.);
   float beam=(.546-.523*pow(1.-s,3.65)-.146*pow(s,5.))*(.708+.292*h+.049*sin(3.14159*h));
   plankGap=max(max(bow-hull.x,hull.x-stern),abs(hull.z)-beam);
   if(plankGap<-.008)discard;
 }
 if(!showSurface){
   gl_FragColor=wireOnly(ink);
   return;
 }
 vec3 view=normalize(cameraPosition-pos);
 vec2 p=pos.xz;
 vec4 trail;
 vec4 scatter=surfaceWake(p,trail);
 float column=min(waterDepth,thickness*max(view.y,.025));
 float shore=smoothstep(0.,.38,column);
 // A clamped contour at the edge of this tile must never seed an
 // unbounded streak of foam across the horizon.
 ShoreLookup survey=shoreLookup(p);
 float surveyMask=shoreMask(survey.primary);
 float validFlow=surveyMask;
 // Outside the survey both samples have exactly zero influence,
 // including the meniscus which is multiplied by validFlow below.
 vec4 history=vec4(0.),rockField=vec4(0.);
 if(validFlow>0.){
   history=shoreRead(shoreMap,survey,0.)*validFlow;
   rockField=shoreRead(rockFlow,survey,0.);
 }
 // Keep moving breakers in the distance. Only local foam history and
 // advection fade before the sector stops ticking.
 float live=filmRange(p-cameraPosition.xz);
 history.g*=live;

 vec3 flow=mix(vec3(.502,.502,1.),rockField.rgb,validFlow);
 float edge=flow.b*2.;
 vec2 away=(flow.rg-vec2(.502))*2.;
 float eddy=1.-smoothstep(.03,1.08,edge);
 float swirl=max(.36*history.a,eddy);
 validFlow*=live;
 vec4 transported=vec4(0.);
 if(validFlow>0.){
   // On a survey tick the previous sample has the entire weight.
   // Only intervening frames need both current fields.
   transported=shoreRead(currentMap,survey,currentBlend<=0.?2.:0.);
   if(currentBlend>0. && currentBlend<1.)
     transported=mix(shoreRead(currentMap,survey,2.),transported,currentBlend);
 }
 vec2 velocity=(transported.rg*255.-128.)/80.*validFlow;
 float collision=transported.a*validFlow;
 float liveBreak=breakerStrength(vec3(crest,pulse),waterDepth,crest-waterDepth);
 float breaking=max(transported.b*validFlow,liveBreak);
 float channel=channelMix(p);
 float upstream=channel*smoothstep(16.4,17.5,p.y);
 vec2 poolAir=vec2(0.);
 if(upstream>0.){
   vec4 current=creekCurrent(p);
   velocity=mix(velocity,current.xy*creekScale,upstream);
   poolAir=current.zw;
 }
 // Only nearby shallows need the two transported fields. Filter the last
 // metre well inside the tile, including when a camera follows from behind.
 vec2 load=vec2(0.);
 vec2 at=p-surfShift;
 float range=max(abs(at.x),abs(at.y));
 if(range<7.2 && waterDepth<.59 && channel<.99){
   load=textureLod(poolMap,at*surfUV.xy+surfUV.zw,0.).ba;
   load*=(1.-smoothstep(5.9,7.2,range))*(1.-channel)*live;
 }
 float foldStrength=load.y*smoothstep(.005,.025,column)*(1.-smoothstep(.31,.59,waterDepth));
 vec4 stream=vec4(0.);
 if(channel>0.)stream=springAt(p);
 // A dry bank has zero tracer mass. Extend the clear-water optical
 // state to its last subpixel so white surf never outlines inland stones.
 float headwater=channel*smoothstep(1.85,5.48,p.y);
 float fresh=max(headwater,channel*stream.b);
 bool interior;
 float pool=poolMix(p,interior);
 float beachFlow=sandy(p)?pool:0.;
 float rolling=1.-pool+beachFlow;
 // The travelling sea resolves a new front every frame. Using the last
 // packed break here also leaves a stationary copy until the next tick.
 float face=rolling*(1.-channel)*advancingFace(waterDepth,gradient,pulse);
 breaking=mix(breaking,liveBreak,face);
 vec2 solved=vec2(0.),localSolved=vec2(0.);

 if(pool>0.){
   localSolved=basin(p).ba;
   // Local foam signals must vanish smoothly at the end of the blend.
   // Use raw values only inside the weighted history and breaker mixes.
   solved=localSolved*pool;
   history.g=mix(history.g,localSolved.x,pool);
   float bore=0.;
   if(beachFlow>0.){
     velocity=mix(velocity,flowPair(beachUV(p,2.))/12800.,beachFlow);
     bore=surfMotion(p).z;
   }
   breaking=mix(breaking,max(.69*localSolved.y,bore),pool);
 }
 float exposure=filmExposure(face,pulse.y,gradient,velocity);
 // The coarse contact map can still carry the previous seam. On a
 // rising beach face let the current pressure solve supply the new one.
 foldStrength*=mix(1.,exposure,beachFlow);
 collision=max(collision,smoothstep(.19,.92,foldStrength));
 // A steep, unbroken face has almost no surface air. The beach
 // solver sends an impact flash separately from the advected film.
 float onSand=beachFlow*(1.-channel)*(1.-eddy);
 float impact=max(solved.y,foldStrength);
 float intact=onSand*(1.-smoothstep(.04,.48,impact));
 // Foam is carried by the surface current. The freshwater tracer
 // diffuses independently, including when a roller reverses the mouth.
 if(channel>0.){
   history.g=mix(history.g,stream.a,channel);
   breaking*=1.-.88*fresh;
   collision*=1.-.69*fresh;
 }
 // Use the rising face for transmitted light and suspended sand.
 // Surface air comes from breaking, impact and the transported film.
 float rising=smoothstep(.015,.35,pulse.y);
 float ridge=rolling*smoothstep(.017,.101,pulse.x)*(.28+.72*rising);
 float wash=smoothstep(-.10,.14,crest);
 vec2 turn=vec2(-away.y,away.x);
 // Glancing flow wraps the face. Only the component directed into
 // stone can replenish a collar. The returning sheet carries it away.
 float normalSpeed=dot(velocity,away);
 vec2 slide=(turn*dot(velocity,turn)+away*max(0.,normalSpeed))*eddy;
 vec2 drift=vec2(-.05,.24)*t;
 vec4 tapA=chopAt(p*vec2(.26,.205)-drift*.27);
 vec2 a=tapA.rg-.5;
 vec2 aSlope=tapA.ba-.5;
 vec4 tapB=chopAt(p.yx*vec2(.58,.49)+drift*.19);
 vec2 b=tapB.gr-.5;
 vec2 bSlope=tapB.ab-.5;
 vec4 tapC=chopAt(p*1.47-drift*.71+a*.06);
 vec2 c=tapC.rg-.5;
 vec2 cSlope=tapC.ba-.5;
 vec4 tapSparkle=chopAt(mat2(.72,-.69,.69,.72)*p*2.41-drift*.44+b*.086);
 vec2 sparkle=tapSparkle.gr-.5;
 vec2 sparkleSlope=tapSparkle.ab-.5;
 vec2 localGradient=gradient;
 #if !defined(MOBILE) && !defined(SEA_PROFILE_GRADIENT)
 // In the central grid the 7–8 cm vertex spacing already resolves
 // the 24.4 cm stencil. Fade inside the last dense metre.
 if(here<7.){
   float reuse=smoothstep(3.,7.,here);
   if(reducedEffects){
     float margin=min(17.-abs(p.x),min(p.y+18.,5.-p.y));
     float dense=smoothstep(.0,1.,margin);
     reuse=max(reuse,dense*smoothstep(.10,.26,column)*smoothstep(1.6,2.7,here));
     // On a phone avoid evaluating the offshore wave train four more
     // times per pixel over the dense mesh. Keep continuous slopes at
     // the lens and inside the solved shallows, where taps read the
     // local height atlas. Wind ripples and foam still shade per pixel.
     if(phoneEffects){
       float solvedWeight=smoothstep(.90,1.,max(pool,channel));
       reuse=max(reuse,dense*(1.-solvedWeight)*smoothstep(.65,1.35,here));
     }
   }
   if(reuse<1.)localGradient=mix(surfaceGradient(p,t,interior),gradient,reuse);
 }
 #endif
 // The resolved pressure waves turn the same facets that bend sunlight.
 float local=smoothstep(.007,.095,waterDepth)*(1.-smoothstep(7.,17.,here));
 vec2 rebound=scatter.xy*local;
 float cap=scatter.w*local;
 float speedMask=smoothstep(.09,.95,length(velocity));
 // Follow the surge through a gap even after the offshore pulse fades.
 float surge=surgeFace(velocity,localGradient,column,pool*(1.-channel));
 // A narrow jet carries the fine film nearly at current speed. Keep
 // wind chop and the slower, trapped water in the lee independent.
 float jet=max(pool,eddy)*speedMask*(1.-channel)*live;
 vec2 slope=vec2(0.);
 float fineStrength=0.;
 // At full upstream weight the creek slope replaces the whole sea
 // normal. Keep the original gradients and both fields through the bend.
 if(upstream<1.){
   float offshore=smoothstep(5.,21.,here);
   if(offshore<1.){
     vec2 ripplePoint;
     vec2 wind=windSlope(windPointAt(p,trail.xy),t,ripplePoint);
     vec2 lens=lensSlope(wind,localGradient,waterDepth);
     float aeration=max(max(history.g,breaking),max(impact,max(scatter.w,trail.z+.66*trail.w)));
     fineStrength=rippleStrength(waterDepth,aeration,seaWind.x,channel);
     fineStrength*=1.-smoothstep(.0025,.0121,max(dot(dx,dx),dot(dy,dy)));
     // Trade some unrelated chop for the small lenses lighting the bed.
     // Use the pre-discard world footprint, including grazing views.
     vec2 fine=vec2(0.);
     if(fineStrength>0.)fine=fineStrength*rippleSlope(ripplePoint,t,rippleWeights(dx,dy));
     slope=shoalLens(lens,localGradient,waterDepth,pool*(1.-channel))
           +fine+(1.-.33*fineStrength)*(.083+.12*shore)*(aSlope+.76*bSlope+.53*cSlope+.36*sparkleSlope);
   }
   if(offshore>0.){
     // A grazing pixel covers more wavelets than a downward one.
     float texels=.173*foamWidth();
     float area=abs(dx.x*dy.y-dx.y*dy.x)*texels*texels;
     float lod=clamp(.5*log2(max(1.,area)),.0,5.75);
     vec2 seaA=chopAt(p*vec2(.154,.194)-drift*.37,lod).rg-.5;
     vec2 seaB=chopAt(mat2(.73,.68,-.68,.73)*p*.061+drift*.122,max(.0,lod-1.5)).rg-.5;
     slope=mix(slope,seaA*.48+seaB*.36+gradient*.45,offshore);
   }
   // Rocks screen the short wind chop within a few decimetres of the wall.
   float sheltered=eddy*(1.-smoothstep(.02,.19,breaking));
   float calm=pool*(1.-speedMask);
   slope=mix(slope,localGradient,.58*calm);
   slope=mix(slope,localGradient*.84,.41*sheltered);
   slope+=rebound+.048*eddy*bSlope;
   // Give the traveling face more relief than the quieter water behind it.
   slope=mix(slope,localGradient*1.19+rebound+.045*(aSlope+.82*bSlope),.60*max(ridge,surge)*(1.-offshore));
   slope+=(.153*collision+.28*breaking)*(aSlope+.77*cSlope);
   vec2 across=vec2(-velocity.y,velocity.x);
   slope+=.092*jet*across*dot(across,cSlope+.61*sparkleSlope)/(.45+dot(across,across));
 }
 float rippleFront=0.,poolChop=0.,upwelling=0.;
 if(channel>.0){
   vec2 flow=velocity;
   float speed=length(flow);
   vec2 dir=flow/max(.045,speed);
   vec2 along=vec2(-dir.y,dir.x);
   vec2 textureFlow=advect(p+.037*b,flow,.93,.71,.26).gb-.5;
   vec2 small=advect(p+.014*a,flow,1.42,1.78,.48).rg-.5;
   vec2 roughWater=dir*dot(textureFlow,dir)+.53*along*dot(textureFlow,along);
   // A slowly varying train of fine riffles over sand. The same current
   // that carries leaves stretches the moving glints into the bend.
   vec2 bubbleUV=vec2(.43,.64)*p+a*.094+b*.07;
   vec2 windlet=advect(bubbleUV,flow*vec2(.43,.64),.53,4.02,.15).gb-.5;
   if(upstream<1.){
     float seam=4.*fresh*(1.-fresh);
     vec2 ripples=roughWater*.123+small*.067;
     ripples+=.041*windlet;
     float turbulence=clamp(1.13*speed+.84*breaking+.26*collision,0.,1.);
     vec2 riverSlope=localGradient*.92+rebound+
       (.39+.27*turbulence)*(slope-localGradient-rebound)+ripples*(.23+1.19*turbulence);
     slope=mix(slope,riverSlope,fresh);
     slope+=seam*channel*(.082*textureFlow+.047*small);
   }
   // At the spring, falling packets and disturbances supply the broad
   // slope. Corrugate those facets where air and shear disturb the film.
   // Short capillary folds ride the outgoing pressure front. Use its
   // resolved curvature and slope, so even the reflected leaves move
   // with the overlapping ripples after the air has vented.
   rippleFront=upstream*smoothstep(.003,.091,cap+1.6*length(rebound));
   float broken=sat(.16*stream.a+1.1*poolAir.x+.48*rippleFront+.38*speed);
   vec2 drape=localGradient+(1.42+.46*rippleFront)*rebound+(.019+.094*broken)*windlet+
     (.016+.082*broken)*small+roughWater*(.013+.117*broken)*speedMask;
   drape+=.095*rippleFront*(sparkleSlope+.61*cSlope);
   // The pressure grid resolves the broad cavity, but not the small
   // capillary waves on its rim. Use the two sides of the surveyed
   // landing for phase and the moving impact for the envelope. Tracking
   // the instantaneous centre with phase would drag old ripples sideways.
   if(upstream>0. && fallSpray[2].w>0. && abs(pos.y-${falls.y})<.24 && p.x<${falls.x}){
     vec2 fromJet=p-fallSpray[2].xz;
     float distance2=dot(fromJet,fromJet);
     float reach=fallSpray[2].w*(1.-smoothstep(.25,23.,distance2));
     // The same raised parcels drive the lens, the mirror and the
     // rolling film. Suppress near-dry facets at the bank.
     float pressure=smoothstep(.001,.043,length(localGradient)+.7*length(rebound));
     float supply=sqrt(reach)*upstream*smoothstep(.018,.15,waterDepth);
     poolChop=supply*(.78+.22*max(pressure,rippleFront))*inversesqrt(1.+.20*distance2);
     upwelling=supply*smoothstep(.006,.058,crest-${falls.y})*pressure;
     vec2 delta=p-vec2(${landing.toFixed(5)},${falls.z}.);
     vec2 left=delta+vec2(.042,.179),right=delta-vec2(.058,.151);
     vec2 radius=max(vec2(.01),vec2(length(left),length(right)));
     // omega^2 = g k + (surface tension / density) k^3. The two
     // wavelengths are 8.5 and 4.8 cm. Damp unresolved wavelets.
     vec2 k=vec2(74.,131.);
     vec2 resolved=1.-smoothstep(vec2(1.),vec2(3.3),k*sqrt(dot(dx,dx)+dot(dy,dy)));
     vec2 phase=k*radius-vec2(27.49,38.06)*t+4.9*a+2.2*b+14.*rebound;
     vec2 slopeBand=vec2(.079,.045)*resolved*cos(phase)/radius;
     drape+=rippleFront*reach*(left*slopeBand.x+right*slopeBand.y);
     // Cross the fast and slow gravity waves from the two chutes.
     // Warp their fronts with advected facets and the solved pressure.
     vec2 waveNumber=vec2(23.,37.);
     vec2 omega=sqrt(9.81*waveNumber+.0000728*waveNumber*waveNumber*waveNumber);
     vec2 path=radius+.019*textureFlow+.011*small+.031*a+.042*localGradient;
     vec2 packet=waveNumber*path-omega*t;
     vec2 filterBand=1.-smoothstep(vec2(1.),vec2(3.3),waveNumber*sqrt(dot(dx,dx)+dot(dy,dy)));
     // Longer folds stay coherent through each group of small ripples.
     // Keep the group moving at the dispersive group speed and bend
     // it with the current, so the fronts never read as nested rings.
     vec2 group=cos(.42*waveNumber*path-.21*omega*t+3.1*b);
     vec2 train=vec2(.229,.161)*filterBand*(.85+.38*group)*cos(packet)/radius;
     drape+=poolChop*(left*train.x+right*train.y+.32*windlet+.19*small+
                      .17*sparkleSlope+1.05*localGradient+.81*rebound);
     drape+=upwelling*(.39*textureFlow+.24*windlet+.63*localGradient);
   }
   // Follow the moving corrugations into the throat. The cross-current
   // turns short ripples into lengthwise ribs as the bed falls away.
   if(p.x>=${falls.x} && p.x<${falls.x + 1.24} && abs(p.y-${falls.z}.)<.65){
     vec3 riffle=brinkFold(p,t);
     float throat=(1.-smoothstep(.03,.85,p.x-${falls.x}))*(1.-smoothstep(.35,.6,abs(p.y-${falls.z}.)));
     drape+=riffle.yz+throat*(vec2(.084,.18)*small+vec2(.071,.16)*textureFlow);
   }
   slope=mix(slope,drape,upstream);
 }
 float rings=0.,sediment=0.,strike=0.;
 vec2 cloudPoint=p+b*.24+a*.16;
 vec2 cloudAxis=velocity*inversesqrt(.12+dot(velocity,velocity));
 for(int i=0;i<int(clouds[0].w);i++){
  vec4 e=events[i];float age=t-e.z;
  vec2 offset=p-e.xy;
  float ring=0.;
  // An entry can aerate a passing crest, but its slope already comes
  // from the pressure grids. Do not superimpose a circular animation.
  if(age<${ringEnd}){
    float edge=smoothstep(.006,.11,length(rebound)+.32*cap);
    ring=e.w*edge*(1.-smoothstep(.025,.32,age))*(1.-smoothstep(.015,.43,dot(offset,offset)));
  }
  rings+=ring;
  if(plankton>0. && age<${flashEnd}){
   // Light originates in the turbulent impact pocket. Only the first
   // short, steep part of a pressure ring can trigger more flashes.
   vec2 d=offset-velocity*age*.65+.029*b+.021*a;
   float radius=.091+.069*e.w+.24*age;
   float impulse=exp(-dot(d,d)/(radius*radius));
   strike+=e.w*smoothstep(.0,.027,age)*exp(-5.9*age)*(1.89*impulse+.44*ring);
  }
  // Local silty water spreads and clears as suspended fines settle.
  vec4 finesCloud=clouds[i];
  if(particleEffects && finesCloud.z>0. && age<${sedimentEnd}){
    vec2 delta=cloudPoint-finesCloud.xy;
    float radius=.086+.133*age;
    // Stretch can shrink the distance to .53 of its original value.
    // At eight radii even that worst case contributes less than 2e-8.
    if(dot(delta,delta)>64.*radius*radius)continue;
    delta-=.47*cloudAxis*dot(delta,cloudAxis);
    sediment+=exp(-dot(delta,delta)/(radius*radius))*finesCloud.z*
      smoothstep(.01,.18,age)*(1.-smoothstep(.19,${sedimentEnd},age));
  }
 }
 // Surface turbulence and fine entrained air share the moving field.
 // Air collects in the shed vortices. Refraction and foam move together.
 float churn=trail.w*local;
 float entrained=trail.z*local;
 float stirred=min(1.6,.72*churn+.43*entrained);
 vec2 shear=trail.xy*local;
 slope+=(.16*churn+.082*entrained)*(cSlope+.68*sparkleSlope)+.083*shear;
 slope+=rebound*(.24+.34*churn);
 float sheetEdge=1.-smoothstep(.008,.064,column);
 float threads=.5;
 if(sheetEdge*live>.001 && channel<.5)threads=sandRill(p);
 // On a solved beach only the stone itself interrupts the advancing
 // lip. The metre-wide eddy still drives turbulence around the stone.
 float contactWidth=mix(.085,.012,smoothstep(.02,.25,lipPacking.x));
 float lipContact=mix(1.-swirl,smoothstep(.0,contactWidth,edge),beachFlow);
 float sand=(1.-channel)*lipContact*live*smoothstep(.0,.12,view.y);
 float grain=sat(threads+.51*b.x+.33*c.y);
 float heldTip=0.,pull=0.;
 if(gl_FrontFacing && sand>.01 && waterDepth<.025 && column>.0005){
   heldTip=smoothstep(.12,.49,shoreRead(shoreMap,survey,2.).a*surveyMask)*(1.-smoothstep(.0,.06,history.a));
   pull=returnPull(velocity,depthSlope,pulse.y,column,solved.x)*onSand*sand;
 }
 float pinnedTip=heldTip*(1.-pull);
 float inflow;
 // A floating stack rides up with the swell. Submerge it when the
 // breaking front actually reaches this part of the returning film.
 float lip=lipPacking.x*lipContact*floatingLip(exposure,pulse.y);
 float layers=lipLayers(lip,lipPacking.y);
 // The raised mesh can cover dry sand between its last two vertices.
 // Round the foam at the signed crossing, before the dry vertex.
 float toeColumn=column;
 if(waterDepth<.036){
   float bedGap=bankDepth(bankProfile,p-cameraPosition.xz,depthSlope);
   toeColumn=min(column,max(0.,bedGap));
 }
 vec4 toe=swashFront(bedX,bedY,waterDepth,toeColumn,velocity,pulse.y,gl_FrontFacing?sand:0.,grain,pinnedTip,lip,inflow);
 slope+=toe.xy;
 // Follow the reconstructed face with the light. The bed and wet-edge
 // gradients above still describe the undisturbed solver samples.
 if(faceOffset!=0.){
   float det=dx.x*dy.y-dx.y*dy.x;
   slope+=(dy.yx*bend.x-dx.yx*bend.y)*vec2(1.,-1.)*sign(det)/max(abs(det),1.e-10);
 }
 // The moving surface meets the scanned face below any raised foam.
 // Tilt the clear water only, leaving its depth and collision plane intact.
 if(gl_FrontFacing && thickness<.08 && rockField.a>0. && live>0.){
   float exposed=(255.*rockField.a-128.)/254.-(pos.y-frothHeight-faceOffset);
   float clear=1.-smoothstep(.001,.008,frothHeight+max(0.,faceOffset));
   slope+=rockMeniscus(dx,dy,gapChange,thickness,waterDepth,exposed)*clear*validFlow;
 }
 // Redirect the incident wake along the timber, including still water.
 if(plankGap<.35){
   vec2 wall=vec2(worldToBoat[0].z,worldToBoat[2].z)*sign(hull.z);
   slope-=wall*dot(rebound+.48*localGradient,wall)*(1.-smoothstep(0.,.35,plankGap));
 }
 // A pixel can cover several short wind waves along a grazing ray.
 // Move their unresolved tilt into the reflected cone and sun lobe.
 float span2=dot(bedX.xy,bedX.xy)+dot(bedY.xy,bedY.xy);
 // Keep rain on the clear interfaces, including the creek and pools.
 // Fade sub-pixel rings and leave the foam, swell and body forces intact.
 bool rainHit=false;
 if(localRain>0. && gl_FrontFacing && span2<.0009){
   float nearRain=1.-smoothstep(3.,7.,length(cameraPosition-pos));
   float clearRain=nearRain*(1.-smoothstep(.00004,.0009,span2))*
                   (1.-smoothstep(.001,.012,frothHeight))*smoothstep(.0005,.004,column);
   if(clearRain>.001){
     float rainRate=localRain*(1.-.72*headwater*sat(mirrorShelter.x));
     vec2 rings=clearRain*rainRipples(p,rainRate);
     slope+=rings;
     rainHit=dot(rings,rings)>.000064;
   }
 }
 float unresolved=span2/(.0484+span2);
 slope*=1.-.44*unresolved;
 vec3 n=normalize(vec3(-slope.x,1.,-slope.y));
 float excitation=0.,pixel=0.;
 vec2 warp=.017*a+.008*b+.075*rebound;
 if(plankton>0.){
   pixel=length(fwidth(p))*.71;
   float marine=1.-smoothstep(.04,.74,fresh);
   float volume=smoothstep(.005,.069,waterDepth)*smoothstep(.002,.034,thickness);
   // The crest starts to spill before it reaches the beach. Do not
   // excite long, gently rising offshore swell or a static foam edge.
   float steep=ridge*smoothstep(.072,.36,pulse.y)*smoothstep(.031,.087,pulse.x)
                *(1.-smoothstep(.22,1.14,waterDepth));
   float forcing=max(breaking,collision);
   float moving=max(.51*steep,.58*smoothstep(.07,.89,forcing));
   float current=lingeringLight(p+warp-.041*velocity);
   float splash=.31*smoothstep(.15,.72,cap)*smoothstep(.012,.097,length(rebound));
   float wake=.79*smoothstep(.065,1.41,stirred);
   excitation=plankton*marine*volume*min(1.72,moving+.73*current+strike+splash+wake);
 }
 if(!gl_FrontFacing){
    // The back of the feeder is visible through gaps in the falling
    // strands. A ray from dry air there sees the channel bed, not the
    // underwater view of the sky. Keep refraction for swimmers.
    if(eyeDepth<=0. && cameraPosition.x<${falls.x} && pos.x>=${falls.x} &&
       pos.y>${falls.y + falls.drop - .2} && abs(pos.z-${falls.z}.)<1.)discard;
    vec3 below=towardAir(n,-view,pos,length(cameraPosition-pos),sat(history.g*.7+.35*breaking));
    // A swimmer looking along the feeder sees through the curved
    // edge as the horizontal ceiling ends above the exposed sill.
    if(eyeDepth>0. && p.x>=${falls.x} && p.x<${falls.x + .12} && abs(p.y-${falls.z}.)<.56){
      below=mix(openEdgeLight(pixelCoord,baseDepth,-view),below,smoothstep(.0,.12,p.x-${falls.x}));
    }
    if(particleEffects && upstream>0. && eyeDepth>0.)
      below=throughPlunge(below,-view,length(cameraPosition-pos),cameraPosition.y+eyeDepth,sat(foamAmount));
    if(excitation>.001){
      vec3 lit=radiate(excitation,p,velocity,warp,pixel,history.g,cap);
      below+=lit*exp(-length(cameraPosition-pos)*vec3(.311,.116,.084))*.8;
    }
    gl_FragColor=vec4(meshTint(storeLight(below),ink),1.);
    return;
 }
 float ndv=sat(dot(n,view)),ct;
 float reflectance=waterFresnel(ndv,ct);
 // At the creek the same canopy that shades the gravel intercepts
 // skylight reaching suspended air. Do not darken the lit bed or mirror.
 float enclosure=headwater*sat(mirrorShelter.x);
 float skyShare=1.-.78*enclosure;
 float vis=.66;
 if(
 #ifdef SEA_DAYLIGHT
   daylightSea ||
 #endif
   sun.y>0.)vis=mix(.66,visibility(pos,vec3(0.,1.,0.),1.-enclosure),smoothstep(.0,.058,sun.y));
 vis*=cloudBeam;
 // Refract the view ray through the moving interface.
 vec3 underRay=(ndv*n-view)/1.333-ct*n;
 float perMetre=1./max(.43,-underRay.y);
 float bentPath=waterDepth*perMetre;
 float submerged=thickness*(cameraPosition.y-pos.y)/here;
 // Beer-Lambert extinction with green-blue particulate in-scattering.
 // The bed already carries its incident-light attenuation. Tint only
 // the return path, measured along the transmitted ray in the shallows.
 float returnPath=clamp(submerged*perMetre,0.,1.16*bentPath);
 float optical=mix(min(thickness,bentPath*1.39),returnPath,smoothstep(.025,.17,view.y));
 // On long, grazing paths the optical model replaces the entire bed.
 // Only reconstruct its nine-tap lighting while the bed contributes.
 float haze=smoothstep(1.18,5.,thickness/max(.01,bentPath))*smoothstep(.04,.65,column);
 // A grazing view of the shallow plunge pool can hit submerged gravel
 // or the face of a stone much farther along the eye ray than the
 // refraction path through the local vertical column. The beach haze
 // must not paint that receiver sand-coloured. Recover its real world
 // position from the shared scene depth and check the existing creek
 // chart. Keep this visibility decision at the original pixel.
 float creekOptics=upstream*smoothstep(17.5,18.5,p.y);
 if(creekOptics>0. && haze>.005){
   vec3 receiver=pos-view*(thickness*length(cameraPosition-pos)/here);
   if(inCreekChart(receiver.xz)){
     vec4 cell=creekCell(receiver.xz);
     if(cell.r>0.){
       float level=creekHeight(cell,receiver.xz);
       float wetColumn=3.2*cell.b-.52;
       float receiverDepth=level-receiver.y;
       float confidence=smoothstep(-.015,.035,wetColumn)*smoothstep(.0,.04,receiverDepth)
          *(1.-smoothstep(.04,.16,receiverDepth-wetColumn))
          *(1.-smoothstep(.13,.50,abs(level-pos.y)));
       float recover=creekOptics*confidence*smoothstep(.005,.055,haze);
       // Snell shortens the return path. Use the actual submerged
       // receiver depth when this is a plausible hit in the same reach.
       optical=mix(optical,clamp(receiverDepth*perMetre,0.,8.),recover);
       haze*=1.-recover;
     }
   }
 }else if(pool>.45 && channel==0. && haze>.005 && thickness<2.8){
   // At low angles the eye can see a submerged stone beyond the top
   // of a bore. Keep the original opaque pixel and its caustic lighting.
   float span=thickness*length(cameraPosition-pos)/here;
   vec3 hit=pos-view*span;
   float overlap=min(pool,poolMix(hit.xz));
   if(overlap>.45 && span<2.8 && channelMix(hit.xz)==0.){
     float level=dot(basin(hit.xz).rg,vec2(65280.,255.))/32768.-1.;
     float wetDepth=level-hit.y;
     float recover=coastalBedConfidence(wetDepth,waterDepth,level-pos.y,span)
                   *smoothstep(.45,1.,overlap)*smoothstep(.005,.055,haze);
     optical=mix(optical,max(0.,wetDepth)*perMetre,recover);
     haze*=1.-recover;
   }
 }
 vec3 lagoon=mix(vec3(.008,.229,.239),vec3(.004,.066,.128),smoothstep(.89,4.7,waterDepth));
 lagoon=mix(lagoon,vec3(.023,.313,.291),fresh);
 lagoon*=air*(.39*skyShare+.61*vis)*vec3(1.+.08*warm,1.-.35*warm,1.-.45*warm);
 // When the real bed is unavailable the deep limit is scattered light,
 // not a bright fictitious sand floor inside the fern-shaded canyon.
 vec3 bottom=mix(vec3(.41,.385,.292)*air*skyShare,lagoon,creekOptics);
 // The thin launch film turns clear over its actual stone receiver.
 float lipTurn=0.;
 if(p.x>=${falls.x} && p.x<${falls.x + .32} && abs(p.y-${falls.z}.)<.54){
   lipTurn=(1.-smoothstep(.0,.32,p.x-${falls.x}))*(1.-smoothstep(.36,.54,abs(p.y-${falls.z}.)));
   haze*=1.-lipTurn;
 }
 #ifdef SEA_PROFILE_BED_LIGHT
 if(haze<1.)bottom=mix(rawBedLight(pixelCoord),bottom,haze);
 #else
 vec3 bedSun=clearSun*(1.-smoothstep(9.,22.,here));
 if(haze<1.){
   vec4 lens=vec4(0.);
   if(poolChop>.001 && eyeDepth<=0. && here<10.){
     float strength=smoothstep(.0,.13,poolChop)*(1.-smoothstep(6.,10.,here));
     lens=poolLens(view,underRay,thickness,waterDepth,baseDepth,strength,gradient-depthSlope);
   }
   if(lens.a>0.)bottom=mix(poolBedLight(pixelCoord,baseDepth,bedSun,lens),bottom,haze);
   else bottom=mix(bedLight(pixelCoord,baseDepth,bedSun),bottom,haze);
 }
 #endif
 // The bed already contains its own shadow. Light the column and foam
 // using the surface footprint folded into vis above.
 vec3 direct=clearSun;
 vec3 trans=exp(-min(optical,45.)*mix(vec3(.96,.479,.441),vec3(.72,.215,.167),fresh));
 trans=mix(trans,exp(-min(optical,45.)*vec3(.285,.087,.058)),upstream);
 vec3 water=bottom*trans+lagoon*(1.-trans);
 // Diffuse return through the clear spring. Preserve the opaque pixel
 // at wet rocks and leaves, including the short path at the waterline.
 if(creekOptics>0.){
   // A clear reach gets its colour mostly from the bed and reflected
   // canopy. The suspended bubbles below supply their own scattering.
   vec3 poolLight=(ambient*(.44+.56*skyShare)+vis*direct*.41)*vec3(.037,.32,.23);
   vec3 path=exp(-optical*vec3(.46,.20,.14)*creekOptics);
   water=water*path+poolLight*(1.-path);
 }
 // The rolling shoulder still filters the bed in full shadow. Only
 // direct scattering and the later sun glints vanish at zero visibility.
 float thin=max(ridge,surge)*smoothstep(.022,.19,length(localGradient))*smoothstep(.032,.21,column);
 // Keep the body translucent below the moving shoulder. A spilling
 // patch loses the clear face as its own local air concentration rises.
 float clarity=1.-smoothstep(.04,.49,max(impact,history.g));
 float glass=max(intact,surge*clarity)*thin*(.6+.34*smoothstep(-.4,.55,a.x+b.y));
 water*=1.-glass*vec3(.36,.065,.04);
 if(vis>0.){
   float backlight=smoothstep(.06,.89,-dot(view.xz,sun.xz))*(1.-darkness);
   // Approximate single scattering along the refracted path. The
   // oblique sun lights through thinner green faces, with the warm
   // wavelengths dying away fastest in longer columns.
   float cosTheta=clamp(dot(underRay,sun),-1.,1.);
   float scatterPhase=.39/max(.24,1.25+cosTheta);
   float solarPath=min(5.,optical)*(.47+.54*(1.-sun.y));
   vec3 beamTrans=exp(-solarPath*vec3(.69,.22,.143));
   float incidence=smoothstep(-.17,.49,dot(n,sun));
   float veil=(1.-.62*entrained)*(1.-.43*churn);
   vec3 inscatter=vec3(.041,.137,.129)*(1.-trans)*beamTrans*scatterPhase;
   vec3 lipLight=vec3(.024,.194,.161)*thin*backlight*(1.-channel)*(.71+.58*scatterPhase);
   lipLight+=vec3(.009,.107,.124)*glass*(.44+.56*incidence);
   water+=direct*vis*veil*(incidence*inscatter+lipLight);
 }
 // Entrained air beneath the skin stays translucent after a spilling
 // lip has passed. Use the same travelling cells for the film above it.
 vec2 transport=mix(velocity,slide,.65*eddy)*(1.+.46*jet);
 // The fine film and the broad walls exchange independently. Both
 // weights reach the same endpoints when a hidden path restarts.
 float cycle=t/${driftPeriod};
 float q=abs(2.*fract(cycle)-1.);
 vec2 skew=clamp(3.*vec2(a.x+b.y,a.y-b.x)+vec2(0.,.43),-1.,1.);
 vec2 blend=smoothstep(vec2(0.),vec2(1.),q+q*(1.-q)*skew);
 float exchange=blend.x;
 float filmMotion=1.-beachFlow*(1.-max(speedMask,solved.y));
 // Only the upper surface samples the two transported foam paths.
 vec4 paths=vec4(0.);
 if(beachFlow>0.)paths=beachPaths(p);
 vec3 microFilm=filmAt(p+a*(.064*filmMotion),transport,.81,1.65,.13,paths,exchange,beachFlow);
 float bubbles=microFilm.b;
 // A moving bore lifts sand just behind the millimetre-thin contact.
 // Mix into the transmitted ray below the air, reflections and foam.
 float lifted=0.;
 if(waterDepth<.22 && sand>.0){
   float roll=max(toe.z+.55*toe.w, .82*sheetEdge*speedMask*max(rising,breaking));
   lifted=max(load.x,roll)*sand*(1.-history.a)*smoothstep(.001,.008,column)
          *(1.-smoothstep(.085,.22,waterDepth));
   float billow=sat(.19+.69*microFilm.r+.37*grain+.81*c.y);
   vec3 grains=vec3(.43,.26,.115)*(.55*ambient+.48*vis*direct);
   // Wind the finest aggregates through the travelling folds. Below a
   // pixel they merge into the warm translucent suspension.
   float closeSand=lifted*(1.-smoothstep(.000006,.000087,span2));
   if(closeSand>.025){
     vec2 cell=(p+.022*c+.015*microFilm.rg)*93.;
     vec3 seed=bubbleSeed(cell);
     vec2 delta=fract(cell)-.5-(seed.xy-.5)*.61;
     float speck=1.-smoothstep(.005,.046+4600.*span2,dot(delta,delta));
     grains*=1.+closeSand*speck*(3.2*seed.z-1.1);
   }
   water=mix(water,grains,lifted*(.23+.5*billow));
 }
 vec4 raft=vec4(0.),localRaft=vec4(0.);
 float distort=0.;
 if(pool>0. && particleEffects){
   distort=1.-beachFlow*(1.-smoothstep(.068,.12,column));
   localRaft=raftFieldAt(p,scatter.xy*(.037*distort));
   raft=localRaft*pool;
 }
 float aerated=sat(.49*breaking+.53*collision+.32*history.g+.27*raft.g+.17*ridge*rising);
 aerated*=smoothstep(.024,.32,column)*(1.-headwater);
 // Keep the steep face clear above the broken bore.
 float faceWindow=smoothstep(.038,.14,pulse.x)*smoothstep(-.12,.13,pulse.y)*rolling
                  *smoothstep(.08,.22,column);
 aerated*=1.-.64*faceWindow;
 // Large pockets vent well before the surface film has drained. Light
 // the submerged cloud from the gas still carried by the jet.
 float plunge=upstream*stream.a*sat(foamAmount);
 float cloud=upstream*poolAir.x*sat(foamAmount);
 vec2 capRelief=vec2(0.);
 float submergedOpacity=0.;
 // Only the short-lived supply and wet film mark the entry. A dense
 // return far below the surface cannot renew this patch or damp a wave.
 float entry=smoothstep(.08,.52,cloud)*smoothstep(.13,.69,plunge);
 bool seePockets=creekOptics>0. && particleEffects && foamAmount>0. && inPlunge(p);
 vec3 froth=(ambient*(.76*skyShare)+vis*direct*.31)*vec3(.29,.62,.57);
 // Dense fresh air shortens the optical path through tinted water.
 // Keep the loose, submerged edge blue-green. The core scatters the
 // local light, rather than going to constant white in deep shade.
 if(cloud>0.){
   float packedCloud=cloud*smoothstep(.16,.76,cloud);
   vec3 milk=(ambient*(.91*skyShare)+vis*direct*.36)*vec3(.83,.92,.91);
   water=mix(water,mix(froth,milk,packedCloud),cloud*(.43+.30*packedCloud));
   vec3 throat=(ambient*(1.74+.99*skyShare)+vis*direct*.55)*vec3(1.19,1.17,1.09);
   water=mix(water,throat,entry*(.62+.22*microFilm.r+.14*rippleFront));
 }
 // Each channel contains the optical contribution of a different
 // depth. Accumulate front to back so shallow air masks deeper swarms
 // and the far side moves with refraction across the wave fronts.
 if(seePockets){
   vec2 bendRay=underRay.xz*perMetre;
   float path=min(waterDepth,optical/perMetre);
   vec4 pockets=plungeLayers(p,bendRay,path,0.);
   vec4 deep=vec4(0.);
   if(path>plungeSplit)deep=plungeLayers(p,bendRay,path,1.);
   // Integrate extinction once per layer. A distant packet can tint
   // clear water without producing a second white splash downstream.
   float fine=smoothstep(.18,.75,.7*microFilm.r+.3*microFilm.b);
   float extinction=(1.23+.48*entry)*perMetre*sat(foamAmount);
   vec4 scatterAir=1.-exp(-pockets*extinction);
   vec3 pass=1.-scatterAir.xyz;
   vec4 weight=scatterAir*vec4(1.,pass.x,pass.x*pass.y,pass.x*pass.y*pass.z);
   float opacity=dot(weight,vec4(1.));
   float distant=(1.-opacity)*(1.-exp(-dot(deep,vec4(1.))*extinction));
   vec3 glow=ambient*(.66+.81*skyShare+1.24*entry)+vis*direct*.49;
   vec3 color=weight.x*vec3(1.06,1.08,1.)*(.94+.13*fine)+weight.y*vec3(.73,.96,.86)
             +weight.z*vec3(.51,.82,.74)+weight.w*vec3(.37,.71,.63)
             +distant*vec3(.19,.52,.43);
   opacity+=distant;
   color=mix(color,opacity*vec3(1.25,1.20,1.09),entry);
   water=water*(1.-opacity)+glow*color;
   // Only the shallow part of the swarm reaches the rough interface.
   // Resolve the interstices between the independent geometric domes.
   float surfaceAir=smoothstep(.12,.74,pockets.r+.43*entry)*sat(foamAmount);
   if(surfaceAir>.001){
     // Spread surfacing air across the raised shoulder. Keep one
     // transported cap for both the transmitted and reflected light.
     vec2 turn=-localGradient*(.03+.06*upwelling);
     vec4 film=surfaceCells(p+.009*sparkle+turn,vec4(0.),0.,0.,velocity,0.,sqrt(.5*span2),surfaceAir);
     film=viewedBubble(film,view,.78);
     float walls=bubbleWall(film);
     float opening=smoothstep(.16,.81,film.a);
     capRelief=surfaceAir*vec2(walls-.37,opening*dot(domeSlope(film),view.xz));
     float crown=surfaceAir*(.10+.63*walls+.14*opening+.12*rippleFront);
     vec3 pearl=glow*vec3(1.08,1.,.92)*(.48+.72*fine+.62*walls+.25*rippleFront);
     water=mix(water,pearl,crown);
   }
   submergedOpacity=opacity;
 }
 water=mix(water,froth,aerated*smoothstep(-.18,.41,a.y+b.x+.46*microFilm.r));
 float silt=sat(sediment*(.64+2.6*b.x+1.4*a.y))*smoothstep(.017,.16,column)*(1.-smoothstep(.52,1.4,waterDepth));
 water=mix(water,air*vec3(.35,.306,.183)*(.43+.57*vis),.56*silt);
 vec3 dxN=dFdx(n),dyN=dFdy(n);
 float footprint=dot(dxN,dxN)+dot(dyN,dyN);
 vec3 ray=reflect(-view,n);
 // Integrate visibility through the horizon. A single downward ray
 // hits another wave, but some neighbouring facets still see sky.
 float sigma=sqrt(footprint+.0081*unresolved);
 float width=.022+min(.32,1.12*sigma);
 float escape=smoothstep(-.73*width,width,ray.y);
 // Integrate subpixel normal changes over the reflected footprint.
 // At high DPI even a small slope change can span several mirror texels.
 float cone=.26*float(textureSize(mirror,0).y);
 float reflectionLod=.12+.5*log2(1.+min(42.,cone*cone*sigma*sigma))+.94*breaking+.81*collision;
 // Most of the mirror already contains the sky. Only evaluate the
 // atmospheric shader again outside its coverage or with it disabled.
 vec4 coast=vec4(0.);
 // There is only one mirror. The upper shelf and lower plunge pool
 // cannot share its datum. Use the datum of the *rendered* texture,
 // not the scheduler's requested plane, and tolerate small ripples
 // and the slope through the bends before fading to directional sky.
 float planeCoverage=1.-creekOptics*smoothstep(.16,.58,abs(mirrorHeight-pos.y));
 if(mirrorDetail>0 && planeCoverage>0.){
   float guard=phoneEffects?(1.-smoothstep(.06,.23,column)):0.;
   // Deep silhouettes (dark cliffs, bright gaps in the canopy) have
   // more parallax than the open beach. On both profiles retain the
   // unshifted mirror sample when the perturbed ray crosses a cliff.
   guard=max(guard,creekOptics*(1.-smoothstep(.12,.42,waterDepth)));
   coast=coastReflection(mirror,reflectionVP,pos,ray,reflectionLod,guard);
   coast.a*=planeCoverage;
 }
 vec3 refl=coast.rgb;
 if(coast.a<1.){
   // Only fill the missing fraction. Keep direct sun and any resolved
   // tree silhouettes in the mirror independent of this diffuse estimate.
   float cover=sat(mirrorShelter.x+dot(ray.xz,mirrorShelter.yz));
   vec3 outside=mix(skyColor(ray,0.),ambient*vec3(.11,.15,.08),cover);
   refl=mix(outside,refl,coast.a);
 }
 // Resolved facets use exact Fresnel. For many slopes per pixel use
 // a broad, masking-limited mean about the level surface. Keep the
 // local sky and headland colours even at grazing angles.
 float mean=.0204+.42*square(square(1.-sat(view.y)));
 reflectance=mix(reflectance*escape,mean,.74*unresolved);
 float brokenLight=sat(.63*aerated+.64*churn+.48*entrained+.82*cloud);
 reflectance*=1.-.39*brokenLight;
 vec3 transmitted=water*(1.-reflectance);
 water=transmitted+refl*reflectance;
 // Let an approaching wave catch a narrow streak of the canopy opening.
 // Distinguish its lit and sheltered slopes with the actual curvature
 // and view direction. A steady river tilt cannot make this highlight.
 bool movingGlint=false;
 if(creekOptics>0.){
   // Both the short outgoing fronts and the moving pressure slope
   // turn the sky reflection. Leave the upper feeder undisturbed.
   float basinSlope=1.-smoothstep(.14,.35,abs(pos.y-${falls.y}));
   vec2 swell=basinSlope*localGradient;
   vec2 facing=.79*view.xz+.67*mirrorShelter.yz;
   float wave=dot(rebound+(.34+.37*upwelling)*swell,facing);
   float crestLight=smoothstep(.008,.14,cap+.57*length(swell)+.17*poolChop);
   float rim=smoothstep(.001,.041,wave+.006*crestLight);
   float lee=smoothstep(.003,.045,-wave);
   // The same small facets which turn the mirrored canopy break the
   // bright crest into glints. Broaden and dim each unresolved peak.
   vec2 folds=slope-localGradient-1.42*rebound;
   float width=.0019+.25*min(.028,sqrt(span2))+.073*min(.08,sigma);
   float tilt=wave-.022+.68*dot(folds,facing)+.033*sparkle.x;
   float glint=.0062*width/(width*width+tilt*tilt);
   float openWater=creekOptics*(1.-.69*cloud)*smoothstep(.016,.14,column);
   float windowAir=submergedOpacity*(1.-entry);
   float shade=(.25+.13*windowAir)*lee*openWater;
   // An opening in the canopy has a finite width across the crest.
   // Reject facets tilted too far sideways, breaking up long contours.
   float yaw=dot(folds+.6*rebound,vec2(-facing.y,facing.x))+.038*c.y;
   float alignment=1.-smoothstep(.009,.058,abs(yaw));
   float flash=openWater*crestLight*glint*(.11+.45*rippleFront+.23*windowAir);
   flash*=.13+.87*alignment*(.38+.62*smoothstep(-.21,.23,sparkle.y+.58*c.x));
   vec3 silver=ambient*(.42+.65*skyShare)+.55*min(refl,2.5*ambient);
   // The opaque mirror contains the rock and trees, but misses water
   // above it. Reflect the same two finite spray columns as the rock film.
   if(basinSlope>0. && fallSpray[2].w>0. && ray.y>0.){
     float cone=.014+.37*min(.14,sigma);
     float upper=reflectedFall(pos,ray,cone,fallSpray[0],fallSpray[1]);
     float lower=reflectedFall(pos,ray,cone,fallSpray[1],fallSpray[2]);
     float white=basinSlope*max(upper,lower)*sat(foamAmount)*openWater;
     flash+=white*(.08+1.38*reflectance)*(.43+.57*microFilm.g);
   }
   water=water*(1.-shade)+silver*(.011*rim*openWater+flash);
   movingGlint=shade>.09 || flash>.024 || poolChop>.001;
 }
 // Carry the fine glints with the same moving cells along the rock.
 vec3 sunGlint=vec3(0.);
 if(vis>0.){
   vec2 glintSlope=.069*sparkle+.068*jet*(microFilm.rb-vec2(.51,.56));
   vec3 facets=normalize(n+vec3(glintSlope.x,0.,glintSlope.y));
   float glint=ggx(facets,view,.125+min(.21,.34*sigma+.094*brokenLight),.0204);
   // Unresolved capillary facets integrate the sun disc over the pixel's
   // angular footprint. Glints track the actual sun and die out in shade.
   vec3 H=normalize(view+sun);
   float grazing=max(.09,dot(facets,view));
   float spread=min(.096,.013+.27*sigma+.025*breaking);
   float var=spread*spread;
   float angular=max(0.,1.-dot(facets,H));
   float fres=.0204+.9796*pow(1.-sat(dot(view,H)),5.);
   float pin=min(15.,exp(-angular/var)*fres/(25.1327*var*grazing));
   pin*=smoothstep(.015,.24,dot(facets,sun))*smoothstep(.008,.092,column);
   sunGlint=direct*vis*(.48*glint+.64*pin)*(1.-.62*breaking)*(1.-.67*brokenLight);
   water+=sunGlint;
 }
 // The fast surface bends away from its bed before the first jet.
 // Match the transparent sheet and stop reusing stationary bed history.
 if(lipTurn>0.){
   vec4 foldLight=brinkLight(pos,view,mirrorShelter);
   // Match the blend unit on the free sheet. Mixing linear light on
   // just one side turns each highlight into a step at the last row.
   float film=1.-inletWeight(p.x-${falls.x});
   vec3 joint=mix(storeLight(bottom),storeLight(foldLight.rgb),foldLight.a*film);
   water=mix(water,readLight(joint)+sunGlint*film,lipTurn);
   movingGlint=true;
 }
 // A reflected cloud and the sun disc can move independently of the
 // current. Reject dominant reflected light using the actual linear
 // contributions, including bright glints at low Fresnel reflectance.
 // In shallow clear windows the scene lookup follows the stationary bed.
 // The resolver separately verifies the underlying geometry and its depth.
 // Expanding rain rings move independently of the column. Reject
 // their history before either clear-water shortcut can tag the bed.
 bool trackWater=!rainHit && trackFrame.x>0. && !movingGlint && ink==0. && reflectance<.55 &&
    thickness>.01 && column>.008 && breaking<.045 && collision<.04 &&
    stirred<.025 && rings<.02 && excitation<.001 &&
    lifted<.045 && silt<.045 && surge<.06;
 bool trackBed=false;
 // 254 is still reactive (never reprojected). Identify direct solar
 // highlights independently of the bed, foam and reflected scenery.
 bool sunPeak=false;
 if(trackWater){
   vec3 luma=vec3(.2126,.7152,.0722);
   float total=max(.0001,dot(water,luma));
   float specular=dot(sunGlint,luma);
   sunPeak=specular>.16*total;
   float reflectedLight=specular+reflectance*dot(refl,luma);
   trackWater=specular<.09*total && reflectedLight<.52*total;
   float bedLightShare=dot(bottom*trans,luma)*(1.-reflectance)*(1.-haze);
   trackBed=optical<.65 && bedLightShare>.68*total;
   // Direct caustics run across a stationary bed faster than the water
   // carrying them. Neither the bed nor the column predicts that light.
   if(fineStrength>.36 && sun.y>.1 && vis*direct.g>.06 && causticQuality>.5 && bedLightShare>.32*total)
     trackWater=false;
 }
 // A settled opaque film can remain exposed after the column drains
 // below the clear-water limit. Submerged air is also a poor proxy for
 // the motion of the white surface over it. Keep the old limits for
 // transmission and refraction, including both clear-column shortcuts.
 bool trackFilm=trackWater && beachFlow>.98 && channel==0. &&
                history.g>.025 && exposure>.98 && impact<.04 && layers<.02;
 // Fresh, submerged air rolls independently of the surveyed current.
 // Even a gap in the surface film cannot reproject the plume as a bed.
 trackWater=trackWater && thickness>.035 && column>.025 && aerated<.055 && cloud<.055 && submergedOpacity<.055;
 // Skip the drifting films outside the widest rim, contact and collar
 // when no current, wake or impact can supply surface air.
 // The face already changes transmission, sky reflection and scattering.
 // Its rise alone cannot cast a second shadow over the composite.
 if(waterDepth>=.68 && column>=.13 && thickness>=.30 && edge>=.28 &&
    pool==0. && channel==0. && history.g==0. && breaking==0. && collision==0. &&
    cap==0. && stirred==0. && rings==0. && (live==0. || scatter.z<=.001) && excitation<=.001){
   gl_FragColor=finishWater(water,here);
   if(trackWater)gl_FragColor.a=waterByte(trackBed,pos,velocity,pulse.y,gradient);
   else if(sunPeak)gl_FragColor.a=254./255.;
   gl_FragColor.rgb=meshTint(gl_FragColor.rgb,ink);
   return;
 }
 #ifdef SEA_PROFILE_FOAM_TAIL
 // Diagnostic only: keep the optical core and signed bed crossing, but
 // omit the drifting surface blanket, cap relief and trapped pockets.
 float sheet=bankCoverage(bankProfile,pos.xz-cameraPosition.xz,depthSlope,thickness,submerged,threads);
 sheet=max(sheet,min(1.,toe.z+toe.w));
 water=mix(bottom,water,sheet);
 gl_FragColor=finishWater(water,here);
 gl_FragColor.rgb=meshTint(gl_FragColor.rgb,ink);
 #else
 // The solved swash already bends the film around obstacles. Keep its
 // undistorted sample in the shallows and reserve the second lookup
 // for rougher water and the rocky inlet.
 if(distort>0.){
   localRaft=mix(localRaft,raftFieldAt(p,.032*a+.015*b+scatter.xy*.03),.44*distort);
   raft=localRaft*pool;
 }
 // Submerged air still scatters light above. Only exposed history can
 // draw a surface film.
 history.g*=exposure;
 raft*=exposure;
 localRaft*=exposure;
 // At 13 cm column even the widest textured rim has faded (.12112 m).
 // Only certify open pixels well inside the wet bed, outside every contact,
 // bow, pocket, lip and spring. Check both raft taps after displacement.
 // Preserve all transmitted light, suspended air, glints and the wave face.
 bool clearColumn=adaptiveWater && column>=.13 && bankProfile.x>=.04 &&
    thickness>=.30 && edge>=.28 && channel==0. && excitation<=.001 &&
    history.g==0. && localSolved.x==0. && localSolved.y==0. &&
    localRaft.r==0. && localRaft.g==0. && breaking==0. && collision==0. &&
    cap==0. && stirred==0. && rings==0. && foldStrength==0. &&
    scatter.z<=.001 && lipPacking.x==0. && lipPacking.y==0.;
 // Keep clear lanes in the derivative group with their exact zero height.
 // Returning here would leave a neighbouring bubble with an undefined slope.
 float webHeight=0.;
 float pixelWidth,area,cellPixel,fragments,cellular,strands,foam,bow,nearFilm,mass;
 float fringe,density,windowCover,resolvedWeb,packingAir,webWeight,tuft,packedAir;
 float surfaceAir,airColumn,opened,bridge;
 vec3 f,fill,ivory,carried=vec3(0.);
 // Each response stores the weights of sky fill and direct light.
 // Resolve RGB once the dome, crest and wet contact are known.
 vec2 wallLight,rimLight;
 if(!clearColumn){
   // Foam filaments break up and are carried inland, while a second field
   // records backwash. Depth differences also catch irregular vertical rock faces.
   // A thin patch of foam compresses on the leading side of a ripple,
   // then thins and stretches as the surface flattens.
   // Near rocks the calculated paths already include deflection. Applying
   // instantaneous speed again would pull the entire web on each impact.
   vec2 slip=slide*(1.-beachFlow);
   vec2 current=p+filmMotion*(-.17*shear+.14*a+.044*b)-.19*slip+.215*rebound;
   float drained=max(0.,raft.r-raft.g);
   // One moving pair supplies the clumps (RGB) and the order in which
   // the film opens (alpha). The sand shadow uses the same metre tile.
   pixelWidth=max(length(bedX.xy),length(bedY.xy));
   area=dx.x*dy.y-dx.y*dy.x;
   cellPixel=max(.46*pixelWidth,sqrt(abs(area)));
   float footprintTexels=cellPixel*foamWidth();
   f=vec3(0.);
   vec2 ranks=vec2(0.);
   if(beachFlow>0.){
     float lod=log2(max(1.,footprintTexels));
     vec4 left=foamAt(p-paths.xy,lod),right=foamAt(p-paths.zw,lod);
     f=foamBlend(left.rgb,right.rgb,blend.y,filmGain(blend.y,paths.xy-paths.zw));
     ranks=vec2(left.a,right.a);
   }
   if(beachFlow<1.){
     // Keep deflected flow outside the solver. Use an explicit footprint
     // where adjacent pixels can take different paths through the overlap.
     float age=fract(t*.64);
     vec2 offset=.68*(transport+shear)/.64;
     float lod=log2(max(1.,.58*footprintTexels));
     vec3 first=foamAt((current-offset*(age-.5))*.58,lod).rgb;
     vec3 second=foamAt((current-offset*(fract(age+.5)-.5))*.58+vec2(.34,.7),lod).rgb;
     float phase=smoothstep(.0,1.,abs(2.*age-1.));
     f=mix(foamBlend(first,second,phase,inversesqrt(1.-2.*phase*(1.-phase))),f,beachFlow);
   }
   float rim=(1.-smoothstep(.003,.052+(f.r-.28)*.096,column))*(1.-smoothstep(14.,30.,here));
   float impactAir=sat(.6*speedMask+.78*collision+.46*breaking+.29*history.g);
   float contact=swirl*(1.-smoothstep(.009,.064+.22*impactAir,thickness))*(.28+.72*impactAir);
   float collar=(1.-smoothstep(.008,.067+.21*impactAir,edge))*(.08+.73*impactAir);
   float replenished=sat(collision+.74*cap+.41*history.g+smoothstep(.04,.38,-normalSpeed));
   collar*=.14+.86*replenished;
   contact*=mix(1.,.22+.78*replenished,eddy);
   // Use the same current for fragmentation as for coverage. A scrolling
   // stencil across the crest would shear through the advected air.
   float activeSurf=max(breaking,collision);
   float crestSheet=breaking*(.69+.30*wash);
   fragments=smoothstep(.26,.77,.59*f.g+.34*f.b+.28*microFilm.g);
   float spill=smoothstep(.18,.83,.57*f.g+.26*f.r+.30*fragments);
   // Foam caught in the pool follows the tracer. Let isolated quiet
   // pockets clear, even along the rock where the sea usually foams.
   collar*=1.-pool*.84;
   contact*=1.-pool*.52;
   rim*=1.-pool*.54;
   rim*=mix(1.,.39+threads*.95,sheetEdge*(1.-channel));
   float oldFoam=history.g*(.802-.36*activeSurf);
   float rippleEdge=cap*smoothstep(.02,.21,eddy+history.g+collision);
   oldFoam*=clamp(.96+scatter.z*7.5+.22*rippleEdge,.57,1.16);
   float agitation=max(oldFoam,crestSheet)+.36*collision+.33*collar+.19*rippleEdge;
   agitation=mix(agitation,history.g*(.64+.08*rippleEdge)+.43*localRaft.r+.19*localRaft.g+.22*localSolved.y+.043*collision+.064*rippleEdge,pool);
   agitation+=.29*min(1.64,stirred)*(.54+.65*f.g);
   float coverage=clamp(agitation+rim*.38+contact*.44+rings*.83,0.,1.34);
   // The turbulent front joins into a sheet. Flow pulls that sheet
   // into strands. The packed lip and its drainage are resolved below.
   cellular=smoothstep(.21,.73,microFilm.g+.19*(f.g-.5));
   float web=smoothstep(.26,.62,.57*microFilm.g+.32*f.g+.22*bubbles);
   mass=smoothstep(.32,.70,.72*f.r+.28*microFilm.r);
   float resolved=1.-smoothstep(.000013,.00025,span2);
   strands=mix(web,smoothstep(.38,.71,.74*microFilm.g+.53*f.g),resolved);
   float walls=smoothstep(.32,.68,.62*microFilm.g+.54*f.g);
   // The lip carries the stretched fraction even with parcels disabled.
   float stretched=smoothstep(.06,.58,lipPacking.y)*(1.-layers);
   float thinning=max(smoothstep(.03,.44,drained),stretched)*resolved;
   float networkAir=mix(strands,walls*(.41+.59*web),thinning);
   // Open water and the stream have no beach film. Their tracer and
   // the breaking face supply the opacity, never the pattern alone.
   float lace=web*smoothstep(.09,.46,coverage);
   float sheetAir=smoothstep(.1,.94,coverage+.52*(mass-.5)+.24*(web-.5))*smoothstep(.0,.18,coverage);
   foam=sat(foamAmount*(sheetAir*(.53+.27*cellular+.2*bubbles)+.32*lace+
                     rim*.095+contact*.11+activeSurf*.112));
   float packing=mix(1.,.49+.79*mass+.21*web,1.-smoothstep(.00031,.0036,span2));
   float etched=localRaft.g*(.76+.24*cellular)+max(0.,localRaft.r-localRaft.g)*(.032+1.16*networkAir);
   float foldLine=localSolved.y*(.15+.42*fragments+.48*cellular);
   float baseAir=1.-intact*(1.-smoothstep(.025,.31,history.g));
   foam=mix(foam,sat(max(foam*(.41+.41*cellular)*baseAir,foamAmount*max(etched,foldLine)*packing)),pool);
   if(channel>0.){
     float seam=4.*fresh*(1.-fresh);
     float airLine=stream.a*channel*(.51+1.25*fragments)+seam*channel*(.053+.24*breaking)*lace;
     float foamJet=smoothstep(.047,.65,airLine)*(.36+.64*f.b);
     foam=mix(foam,max(.66*foam,foamJet),channel);
     foam*=1.-.955*fresh;
     foam+=fresh*(.16*rings+.051*collision)*bubbles;
   }
   float diffuse=.20+.49*max(.0,dot(normalize(vec3(-slope.x*.53,1.,-slope.y*.53)),sun));
   // Premultiplied raft slopes light the sunward rims. Thick clusters
   // shade their far side, where the sky still fills the gaps.
   float relief=pool*dot(2.*localRaft.ba-localRaft.rr,sun.xz);
   float shade=sat(.51*drained+.26*coverage*(1.-web)-.75*relief*vis);
   fill=vec3(.82,.89,.91)*ambient*(.85-.17*shade)*skyShare;
   ivory=vec3(.92,.91,.84)*direct*vis*max(.0,diffuse+.31*relief)*(.91-.41*shade);
   wallLight=vec2(1.);
   // An intact shoulder lifts through the old surface. New air can
   // remain at the fold, while the translucent face stays visible.
   float detail=(1.-smoothstep(2.,6.,here))*(1.-channel);
   wallLight*=(.74+.21*bubbles+.098*f.g+.061*f.r)*(1.+.113*rippleEdge+.26*detail*(cellular-.37));
   foam*=1.-faceWindow*(.96-.19*spill);
   foam*=mix(.72,1.,web)*(1.-detail*(1.-web)*(.25+.34*drained));

   // Clear spring water suppresses sea foam, but newly entrained air
   // still scatters the light for a few moments behind a passing body.
   vec2 trace=p-.16*shear+.021*a+.036*rebound;
   float texelSpan=pixelWidth*foamWidth();
   if(entrained>.003 && headwater<1.){
     // Filter the smallest air pockets to their screen footprint. Broader
     // folds follow the advected field and the measured current on the bed.
     vec3 beads=foamAt(trace*1.16,clamp(log2(max(1.,texelSpan)),.0,5.)).rgb;
     float fold=smoothstep(.34,.67,.47*f.g+.25*f.r+.28*beads.r);
     float flecks=smoothstep(.32,.68,.65*beads.g+.29*beads.b+.16*bubbles);
     float whitewater=entrained*(.041+.51*flecks+.17*churn)*(.31+.87*fold);
     float air=smoothstep(.08,.68,entrained)*smoothstep(.025,.45,churn);
     float froth=air*(.24+.51*flecks+.37*fold)*(.55+.58*web);
     float pockets=min(.95,max(whitewater*(1.-.28*fresh),froth)*min(1.,foamAmount));
     foam=max(foam,pockets);
     // After the churn subsides a few larger bubbles can still reach
     // the surface. Drift their rims and clear centres with the film.
     float returning=smoothstep(.13,.58,entrained);
     float closeAir=max(air,.55*returning)*(1.-smoothstep(.004,.012,pixelWidth))*sat(foamAmount);
     if(closeAir>.005){
       vec2 pos=.6*(p+.014*a+.011*b+.014*rebound);
       vec2 cell=filmBeads(pos,.17*(transport+shear),2.8*t,1.34*t,.6*pixelWidth,.6*paths,exchange,beachFlow);
       float visible=closeAir*(.31+.69*smoothstep(.16,.71,.52*beads.r+.48*flecks));
       float membrane=mix(foam*(1.-.65*cell.y),1.,cell.x);
       foam=mix(foam,membrane,visible);
       wallLight+=visible*cell.x*vec2(.19,.19+.51*beads.b);
     }
   }
   // Renew whitewater at a loaded face while the obstacle deflects flow.
   // Behind the obstacle the original transported foam can drift and drain.
   float loaded=max(scatter.w*max(eddy,history.a),trail.w);
   bow=smoothstep(.001,.012,scatter.z)*smoothstep(.08,.65,loaded)*live*
             smoothstep(.003,.024,column)*min(1.,foamAmount);
   // A short white fold at a crossing. As the load settles out, leave
   // just the drifting walls around open cells over the visible bed.
   float shallow=sand*history.g*smoothstep(.003,.022,column)*(1.-smoothstep(.048,.145,waterDepth));
   float churning=max(foldStrength, lifted*sheetEdge);
   strands*=.32+.68*cellular;
   foam*=1.-.71*shallow*(1.-strands)*(1.-foldStrength);
   // A closing seam piles up first, then separates into small moving
   // arcs in the return current. Keep the trough between arcs transparent.
   float surge=smoothstep(.28,.77,foldStrength);
   float frayed=mix(walls*(.28+.72*cellular),.29+.71*web,surge);
   float edging=churning*(.09+.68*frayed+.22*bubbles)+.43*shallow*strands;
   wallLight+=surge*frayed*vec2(.09,.18);
   foam=max(foam,min(1.,foamAmount)*sat(edging));
   bow=max(bow,min(1.,foamAmount)*smoothstep(.33,.96,churning)*(.42+.5*web));
   // A crossing feeds the same travelling cells as the wall below.
   // Independent short-lived rims here would fill their openings twice.
   float foamFold=bow*(.48+.52*fragments);
   // Fade seawater lace out before computing its height, cap shading
   // and opacity. Freshwater has its own carried air below.
   foam=max(foam,foamFold)*(1.-headwater);
   wallLight+=foamFold*vec2(.22,.44);
   nearFilm=1.-smoothstep(.0025,.009,cellPixel);
   fringe=0.;density=0.;windowCover=0.;
   float afloat=0.;
   resolvedWeb=1.-smoothstep(.012,.062,cellPixel);
   // RockFlow covers a metre around obstacles. In the solved swash the
   // current already turns around them. Keep the transported pattern right
   // up to the narrow contact band, even as the wider eddy falls quiet.
   float contactFilm=beachFlow*(1.-channel)*mix(.16,1.,lipContact);
   float floating=contactFilm*(1.-smoothstep(.04,.48,impact));
   if(raft.r>.006 && floating>.01 && resolvedWeb>0. && column>.0008 && column<.12){
     carried=carriedCells(p);
     float wet=smoothstep(.0008,.004,column)*(1.-smoothstep(.068,.12,column));
     afloat=wet*floating*exposure*smoothstep(.016,.32,carried.z)*resolvedWeb;
   }
   // A bore traps air across its face. Behind it a single film opens up
   // in order of thickness. Separate white masks over the same water fill
   // one another's holes, particularly after the small bubbles disappear.
   float reliefHeight=0.,filmCover=0.;
   packingAir=0.;webWeight=0.;
   float webRank=0.;
   tuft=0.;
   if(beachFlow>0. && foamAmount>0.){
     float tail=threadPacking(lip,lipPacking.y);
     // The advancing face can overtake the old material. Only the new
     // roller can expose air here while the old film is underneath it.
     float roller=rollerStrength(localSolved.y);
     float exposed=max(history.g,roller*localSolved.x);
     float supply=filmPacking(exposed,waterDepth,max(localSolved.y,foldStrength),localRaft.r,localRaft.g,layers,tail);
     // Pack more air in the projecting lobes of the roll. Carry some
     // of it down the shallower shoulder, even on a weak arrival.
     float rush=inflow*max(toe.z,toe.w);
     float shoulder=inflow*smoothstep(.001,.008,column)*(1.-smoothstep(.01,.026,waterDepth));
     // The feeding sheet fills the back of the nose. Vary relief here
     // without cutting a row of windows between the crest and its wake.
     float lipLoad=max(.89*rush,.76*shoulder)*(.92+.08*mass);
     supply+=lipLoad*(1.-supply)*smoothstep(.0,.12,supply);
     // Keep wakes and fresh rock splashes independent of beach drainage.
     webWeight=contactFilm*live*
               (1.-smoothstep(.25,.55,waterDepth))*(1.-sat(stirred+bow));
     if(webWeight>.001 && supply>.0001){
       webRank=drainageRank(ranks.x,ranks.y,q,paths);
       // Vary the width along a crest. At impact the thick fold can bridge
       // a window, but a depleting marker can only leave a narrower thread.
       float fold=max(roller,layers);
       // The fine cap texture modulates light, not the thickness of a
       // whole stack. Keep a little width variation on thinning threads.
       float knots=((mass-.5)*.13+(microFilm.r-.51)*.06)*(1.-smoothstep(.18,.6,supply));
       float air=sat(supply+knots*min(1.,2.*supply)*(1.-.63*fold));
       vec2 layer=perforatedFilm(air,webRank,cellPixel);
       float connected=afloat*smoothstep(.02,.4,carried.z);
       // Keep the wet junctions while the surrounding film drains.
       // A depleted web breaks into small groups along its last walls.
       // Sample the existing moving film so the gaps follow the backwash.
       // The exposed sheet can still stream away after the raised lip
       // has settled. Thin its weak links first and protect the packed root.
       float beads=smoothstep(.22,.57,.64*microFilm.g+.36*microFilm.r);
       layer*=filmSurvival(air,fold,stretched,speedMask*(1.-inflow),resolvedWeb,beads);
       filmCover=max(layer.x,connected);
       packingAir=webWeight*max(air,connected);
       tuft=max(connected,layer.y);
       float height=max(frothHeight*max(layers,rush),min(.58*waterDepth,.003+.013*air+.013*fold));
       height+=max(.0,faceOffset)*layers;
       reliefHeight=tuft*height;
       float foot=fold*smoothstep(.12,.51,length(localGradient));
       float shelter=1.-.35*foot;
       vec2 scatterLight=vec2(.76+.24*tuft,(.43+.62*tuft+.13*web)*shelter);
       wallLight=mix(wallLight,scatterLight,webWeight);
     }
   }
   // Apply one web to the exposed tracer from every current, including
   // the river mouth. Pack it against the rock after the beach film so
   // the moving openings cannot erase the incoming pressure.
   float pressure=max(smoothstep(.12,.74,-normalSpeed),max(collision,solved.y*speedMask));
   float pile=eddy*sat(pressure)*sat(.38+.51*fragments+.33*mass+.19*web);
   float wetSheet=live*(1.-fresh)*smoothstep(.003,.026,column);
   vec2 movingFoam=currentFoam(foam,sat(foamAmount),max(history.g,raft.r),wetSheet,networkAir,
                              max(speedMask,collision),sat(max(layers,impact)+bow+stirred),pile,filmCover,webWeight);
   foam=movingFoam.x;
   packedAir=movingFoam.y;
   wallLight+=packedAir*vec2(.14,.21);
   rimLight=wallLight;
   // The contact can travel beyond the original footprint. Follow the
   // released rafts on the water side, without rolling a second crest.
   float loose=pull*max(heldTip,smoothstep(.015,.5,raft.r))*(1.-afloat);
   if(toe.z+toe.w+loose>.001 && foamAmount>0.){
     float clumps=.43*f.r+.57*microFilm.r+.12*(f.b-.55);
     float air=sat(.95*history.g+.69*breaking+.38*collision);
     float flecks=smoothstep(.21,.57,.46*microFilm.g+.39*bubbles+.15*f.g);
     fringe=swashFoam(toe.zw,clumps,flecks,air);
     fringe=max(fringe,pinnedTip*min(1.,.69*toe.z+1.6*toe.w)*(.24+.46*flecks));
     fringe=max(fringe,loose*(.12+.49*networkAir+.29*flecks)*(.55+.45*mass));
     fringe=max(fringe,lifted*toe.z*(.35+.65*flecks));
     float load=inflow*rolling*min(1.,1.38*toe.z+2.*toe.w);
     density=load*(.42+.58*smoothstep(.18,.72,.46*clumps+.28*flecks+.26*air+.14*inflow));
     // Incoming bubbles stack across the nose. Open the web behind
     // the crown first, then let the entire rim drain as discharge falls.
     float shoulder=smoothstep(.14,.93,toe.z+.86*toe.w);
     float lobes=smoothstep(-.91,.42,webRank+.62*(mass-.5));
     float raised=smoothstep(.003,.016,frothHeight)*smoothstep(.025,.16,solved.x);
     float packedNose=webWeight*smoothstep(.08,.44,max(packingAir,layers));
     float noseCover=sat(rolling*max(raised,max(inflow,layers))*shoulder)*(.84+.16*lobes);
     noseCover=max(noseCover,packedNose*shoulder);
     density=max(density,noseCover);
     fringe=max(fringe,noseCover*(.91+.09*flecks));
     rimLight+=vec2(.12+.16*flecks,.14);
   }
   // Raise every exposed web, wherever air was actually entrained. The
   // scalar height follows the transported strands even outside a basin.
   // Take derivatives before branching on coverage or pixel footprint.
   surfaceAir=smoothstep(.025,.22,foam)*smoothstep(.001,.011,thickness);
   // On a spent sheet the air carried per unit area limits the relief
   // above a single film. Leave the rolling fringe and fresh folds raised.
   airColumn=max(solved.x,history.g)*min(.047,column);
   float tuftHeight=.0012+.0034*web+.0021*mass+.0027*raft.r+.018*packedAir;
   // Expansion redirects packed coverage into strands. Lower the exposed
   // layer between strands while fresh air can still support the lip.
   opened=intact*thinning*(1.-networkAir);
   float filmHeight=mix(tuftHeight,min(tuftHeight,.0012+airColumn),intact)*(1.-.65*opened);
   // The returning film sits at the surface. A thinning column reveals the
   // bed through individual windows, without dimming all their walls.
   bridge=afloat*nearFilm*sat(foamAmount);
   float filmRelief=mix(foam*surfaceAir*filmHeight,reliefHeight,webWeight);
   // Broad moving clumps swell above a packed sheet. Only relief
   // changes here, so troughs between groups cannot perforate the lip.
   float pillow=smoothstep(.32,.85,max(packingAir,density))*webWeight;
   float mound=pillow*(.002+.006*mass+.003*web);
   webHeight=max(max(filmRelief,fringe*tuftHeight),bridge*(.001+.006*carried.z))+mound;
 }
 vec2 dh=vec2(dFdx(webHeight),dFdy(webHeight));
 vec2 capDx=dFdx(carried.xy),capDy=dFdy(carried.xy);
 if(clearColumn){
   gl_FragColor=finishWater(water,here);
   if(trackWater)gl_FragColor.a=waterByte(trackBed,pos,velocity,pulse.y,gradient);
   else if(sunPeak)gl_FragColor.a=254./255.;
   gl_FragColor.rgb=meshTint(gl_FragColor.rgb,ink);
   return;
 }
 // Keep centimetre-scale relief after individual caps become subpixel.
 // The directional change in height shades only the white material.
 // A packed incoming lip has a continuous, rounded flank. Fine
 // individual-cell height noise must not emboss the entire face.
 // Keep the solved crest tilt and cool flank shading; the drainage
 // field and bubble shoulders remain unchanged behind the crest.
 float packedFront=smoothstep(.20,.70,density)*smoothstep(.12,.55,max(inflow,layers));
 float shape=resolvedWeb*max(fringe,surfaceAir);
 vec2 ridgeSlope=vec2(0.);
 float backing=foamBacking(max(packingAir,packedAir),density,max(foam,fringe));
 vec2 facet=vec2(1.);
 vec3 bounce=vec3(0.);
 if(shape>.002 || bridge>.002){
   ridgeSlope=(dy.yx*dh.x-dx.yx*dh.y)*vec2(1.,-1.)*sign(area)/max(abs(area),1.e-10);
   ridgeSlope*=inversesqrt(1.+2.5*dot(ridgeSlope,ridgeSlope));
   ridgeSlope*=mix(1.,.30,packedFront);
   // Light the sloping flank of the wave as well as each mound.
   vec2 tilt=ridgeSlope+webWeight*(localGradient+.5*toe.xy);
   vec3 crestNormal=normalize(vec3(-tilt.x,1.,-tilt.y));
   float facing=dot(crestNormal,sun)-sun.y;
   float slopeShade=dot(ridgeSlope,ridgeSlope);
   facet=foamFacet(shape,facing,slopeShade,webWeight,backing);
 }
 if(max(bridge,max(fringe,surfaceAir))>.002){
   float supply=smoothstep(.0006,.009,airColumn);
   float group=smoothstep(.21,.76,.47*microFilm.r+.31*f.r+.22*bubbles);
   float height=sat(.55*supply+.35*group+.35*toe.z+.42*density+.52*bridge+.36*layers);
   float support=.21*group+.18*height+(.08*foam-.31*opened)*(1.-bridge);
   float overlap=.14*height+.19*(1.-max(0.,view.y));
   vec2 opacityScale=meanFilm(support,overlap);
   #ifndef SEA_PROFILE_FOAM_CAPS
   if(nearFilm>.002){
     float stopped=pinnedTip*(1.-smoothstep(.0,.69,inflow))*(1.-smoothstep(.004,.012,column));
     // Keep the larger dome shoulders distinct while the fine froth
     // filters to the mean. Both backtraces use the same footprint.
     float capPixel=cellPixel*(1.-.23*nearFilm*webWeight);
     // Sample the flowing caps once on either side of the handoff.
     // A fully coherent patch needs only its own transported sample.
     vec4 cell=vec4(0.);
     // A parcel can stretch around a stone much farther than a single
     // bubble can. Keep the strand but resolve its domes along the bounded
     // backtraces when the transported coordinates fold or shear.
     float follow=0.;
     if(bridge>.015)
       follow=smoothstep(.015,.45,bridge)*capCoherence(dx,dy,capDx,capDy);
     if(follow<1.)
       cell=surfaceCells(p,paths,exchange,beachFlow,transport,stopped,capPixel,support);
     if(bridge>.015){
       vec4 carriedCap=bubbleAt(carried.xy,bubbleLod(capPixel));
       // Fade back to the travelling field when two films lose coherence.
       // Changing material coordinates abruptly at the perimeter pops cells.
       cell=mix(cell,carriedCap,follow);
       // Retain bright junctions until that group of bubbles ruptures.
       // The baked cap persistence varies per bubble, even on a still frame.
       // Cut openings in the transported coordinates too. Otherwise every
       // separated strand exposes the round footprint of the solver kernel.
       vec2 lace=foamAt(carried.xy,log2(max(1.,5.*cellPixel*foamWidth()))).rg;
       float film=.48*min(.59,carried.z)+.73*(lace.x-.51)+.24*(lace.y-.34);
       float joined=smoothstep(.34,.61,cell.a+film);
       float walls=bridge*smoothstep(-.065,.16,film)*(.10+.90*joined);
       // A thin released strand can open its own windows. A folded
       // strand riding a stack shares the continuous foam underneath.
       foam*=1.-bridge*(1.-backing);
       fringe=max(fringe,walls);
     }
     cell=viewedBubble(cell,view,nearFilm*(.48+.52*height));
     float survive=smoothstep(.14,.54,cell.a+support);
     float walls=bubbleWall(cell);
     vec2 light=cellLight(cell,slope+ridgeSlope,view,.68+.61*height);
     vec2 screen=capScreen(walls,survive,light.y,vis);
     // At a glancing angle more walls overlap along the line of sight.
     float opacity=mix(screen.x,1.,overlap*survive);
     // A thin sunward rim catches direct light. In deeper aerated water
     // the surrounding walls shade the transparent window between them.
     float side=dot(domeSlope(cell),sun.xz);
     float sunRim=walls*side;
     float hollow=height*(1.-walls);
     vec2 crown=vec2(.52+.27*walls+.27*height-.23*hollow,
                     .12+1.28*light.x*(1.-.35*hollow)+.46*max(0.,sunRim)+1.84*light.y);
     // The largest caps on a packed film have a clear centre. Light
     // reaches the far inner wall, while the near wall shades the pit.
     // Use the moving dome height so pits and glints travel together.
     vec2 section=bubbleSection(cell,cellPixel);
     float cavity=webWeight*section.x*(1.-backing)*survive;
     // A thin wall transmits the bed. A packed crest keeps a cool
     // hollow and a bright far rim. Leave the sun reflection in place.
     windowCover=cavity*nearFilm*(1.-.57*density)*screen.y;
     // At noon the horizontal sun direction is small. Even then the
     // near wall screens the hollow and we see sky in the far wall.
     // A depleted wall has less depth to shade its own hollow.
     float rimDepth=mix(.38,1.,smoothstep(.08,.48,max(packingAir,density)));
     float innerWall=section.y*webWeight*nearFilm*(1.-.9*backing)*rimDepth;
     float nearSide=dot(domeSlope(cell),view.xz);
     crown.x*=1.-.35*innerWall*sat(.12+1.04*nearSide);
     crown.y*=1.-innerWall*sat(.12+1.04*nearSide+.48*side);
     crown.y+=innerWall*(.08+max(0.,-.86*side-.65*nearSide));
     vec2 inside=vec2(.22,.024+.64*max(.0,-side)+.94*light.y);
     crown=mix(crown,inside,cavity);
     // Preserve the broad shading of the mound beneath a thin sheen
     // of surface bubbles. A transparent window returns as it drains.
     float detailWeight=nearFilm*(1.-.87*backing);
     float capDetail=detailWeight*surfaceAir;
     // Wall coverage blends to the mean before the last highlights fade.
     vec2 wallCover=min(vec2(1.,1.33),vec2(1.25,1.41)*opacity);
     opacityScale=mix(wallCover,opacityScale,smoothstep(.0006,.004,cellPixel));
     float diffuseCap=.63*smoothstep(.002,.014,frothHeight)*(1.-max(cavity,lip));
     wallLight=mix(wallLight,crown,capDetail*(1.-diffuseCap));
     rimLight=mix(rimLight,crown,detailWeight);
     // The baked patch contains a few large domes among the small
     // cells. Reveal their curved shoulders in groups on a thick roll.
     // A pit here shades the foam beneath it, never the sand.
     float core=bubbleGroup(backing,max(foam,fringe),.64*group+.36*mass);
     float arc=capShoulder(cell.b,side,nearSide,light.y,capPixel,backing,core);
     vec2 filmLight=mix(vec2(1.),vec2(1.-.21*core*section.x,arc),nearFilm*survive);
     wallLight*=filmLight;
     rimLight*=filmLight;
   }
   #endif
   // A stack of overlapping films on the fresh roll scatters through
   // more than one bubble wall. The draining web is a single layer.
   opacityScale=mix(opacityScale,vec2(1.),.94*backing);
   float stack=smoothstep(.14,.8,packingAir)*(.25+.75*tuft);
   foam*=mix(1.,mix(opacityScale.x,1.,.73*stack),surfaceAir);
   // Turn the shaded side of the advancing face down into the sand.
   fringe*=mix(opacityScale.y,1.,.84*density);
   // The crown screens the sun at the foot of the roll. The exposed
   // side still receives diffuse light bouncing off the nearby bed.
   float foot=max(toe.z,toe.w)*density*(1.-smoothstep(.001,.012,toeColumn));
   // At the last mesh interval the interpolated lift can be almost
   // zero. Turn the light around the actual wet crossing instead.
   // Use the same rise and packing that support the curved mesh.
   float roll=webWeight*max(density,max(layers,inflow*smoothstep(.025,.19,solved.x)));
   roll*=1.-smoothstep(.012,.029,waterDepth);
   float lipFace=roll*(1.-smoothstep(.0005,.013,toeColumn));
   facet=lipLight(facet,foot,lipFace,roll*toe.z,-dot(toe.xy,sun.xz));
   bounce=.18*min(bottom,fill+ivory)*foot;
 }
 // The stream tracer and the wake are real air sources, not masks
 // painted onto every fast slope. The plunge tracer is resolved separately.
 if(headwater>0. && foamAmount>0.){
   float carriedAir=stream.a*(1.-upstream);
   if(max(entrained,carriedAir)>.003){
     float turn=sat(3.*length(rebound)+.46*length(shear));
     float bubblesHere=streamAir(entrained,churn,carriedAir,column,f.r,microFilm.r,turn);
     float wakeFilm=headwater*sat(foamAmount)*bubblesHere;
     float share=max(0.,wakeFilm-foam)/max(.001,wakeFilm);
     wallLight=mix(wallLight,vec2(.89+.14*turn,.78+.18*turn),share);
     foam=max(foam,wakeFilm);
   }
 }
 // Composite the plume after the beach film. It has its own moving
 // surface bubbles, so neither the tiling cell walls nor their height
 // and opacity belong in this layer. Let the disturbed slopes break
 // up a soft bed of fine air as it leaves the jets.
 if(plunge>0.){
   // A ripple alone cannot release bubbles. Light the shoulders where
   // the pressure has actually let the air lift the surface. A descending
   // jet can still be full of bubbles under a comparatively open throat.
   float rise=smoothstep(.015,.30,poolAir.y+.24*upwelling);
   float boil=smoothstep(.023,.24,length(localGradient+rebound));
   float fold=smoothstep(.31,.68,.46*f.r+.54*microFilm.r+.06*boil);
   float pack=smoothstep(.12,.84,plunge);
   float film=plunge*mix(.012+.18*fold,.05+.32*fold+rise*(.23+.18*boil),pack);
   // Dense pockets emerge in broken shoulders beside the jet. Use the
   // actual lift and short-lived gas together: neither a ripple nor an
   // old drifting patch can keep a bright ring around the landing.
   float liftedAir=rise*smoothstep(.045,.44,cloud);
   float vented=liftedAir*plunge*(.60+.40*fold);
   film+=(1.-film)*.64*vented;
   // Pressure lifts a broken patch, not a repeating wall network.
   float capsHere=smoothstep(.34,.69,.77*microFilm.r+.23*f.r+.08*boil);
   film+=(1.-film)*vented*(.16+.46*capsHere);
   // Pull openings through the bubbly layer on the backs of the
   // folds. The submerged haze is still visible through each gap.
   float facetTurn=dot(n.xz,view.xz);
   float clump=smoothstep(.19,.79,.61*fold+.39*capsHere+.34*facetTurn);
   film*=1.-pack*(1.-clump)*(.23+.32*boil);
   float share=max(0.,film-foam)/max(.001,film);
   wallLight=mix(wallLight,vec2(.88+.22*rise,.72+.21*rise),share);
   // Keep the troughs between the white, lifted lobes. The short
   // pressure fronts disturb the film only while a jet supplies air.
   wallLight.x+=.42*cloud*pack+entry*(.65+.67*fold+.37*rippleFront);
   // Light the exposed crown while keeping the sheltered flank blue.
   float relief=.63*capRelief.x+.46*capRelief.y+.47*facetTurn+.47*(clump-.5);
   wallLight*=1.+pack*(.24*upwelling+clamp(relief,-.52,.84));
   foam=max(foam,film);
 }
 // Keep detail in the sunlit top and give the lee side a cool fill.
 vec3 albedo=mix(vec3(1.),vec3(.69,.73,.78),webWeight);
 vec3 skyFill=fill*facet.x,sunFill=ivory*facet.y;
 vec3 white=(wallLight.x*skyFill+wallLight.y*sunFill+bounce)*albedo;
 vec3 caps=(rimLight.x*skyFill+rimLight.y*sunFill+bounce)*albedo;
 // Tiny pockets of air can stay pinned after the main raft drains.
 float pocketAlpha=0.,pocketLight=0.;
 float reach=live*(1.-fresh)*min(1.,foamAmount)*(1.-smoothstep(.004,.011,pixelWidth));
 if(reach>.001 && (waterDepth<.027 || thickness<.12)){
   vec3 axis=cross(bedX,bedY);
   float grade=length(axis.xy)/max(.000000000001,abs(axis.z));
   float stir=sat(.52*speedMask+.58*collision+.55*solved.y+.63*trail.w+.35*cap);
   float margin=poolMargin(waterDepth,grade,thickness,swirl,stir);
   // A wet edge can hold a bubble, but cannot generate fresh air.
   // Exposed history and the retained lip drain independently of light.
   float source=max(max(history.g,lip),max(raft.r,max(entrained,bow)));
   float pocket=margin*reach*(1.-.8*toe.z);
   float remaining=smoothstep(.002,.052,source);
   if(pocket*remaining>.002){
     // Match the arrested groups on wet grains. Only unresolved
     // pockets use the average coverage of the passing strands.
     float fine=1.-smoothstep(.0013,.0051,pixelWidth);
     vec2 pin=vec2(0.);
     if(fine>0.){
       float lod=bubbleLod(pixelWidth);
       pin=heldPocket(bubbleAt(bubbleUV(p),lod),source,eddy,lod);
     }
     float trapped=smoothstep(.31,.61,.41*f.r+.36*microFilm.r+.23*f.b+.12*history.g+.08*swirl);
     float lace=trapped*max(.19*cellular,(.12+.39*stir)*strands);
     pocketAlpha=pocket*mix(lace*remaining,pin.x,fine);
     pocketLight=pin.y*fine;
   }
 }
 // Seat the water against the bed before laying the floating film over it.
 float sheet=bankCoverage(bankProfile,pos.xz-cameraPosition.xz,depthSlope,thickness,submerged,threads);
 sheet=max(sheet,min(1.,toe.z+toe.w));
 // Burial already removed submerged air before filmPacking. Keep the
 // remaining walls independent of the incoming rim until capOpacity.
 float rim=min(1.,fringe)*min(1.,foamAmount);
 float seat=waterDepth<.036?smoothstep(.0001,.0018,toeColumn):1.;
 vec2 opacity=seatedFoam(foam,rim,thickness,webWeight,sheet,seat,windowCover);
 float wallAlpha=opacity.x,rimAlpha=opacity.y;
 // Reuse the actual visible coverage and slope across the whole sea,
 // including wakes and pool foam. Leave reflections and glints intact.
 float cover=max(pocketAlpha,mix(max(wallAlpha,rimAlpha),rimAlpha+(1.-rimAlpha)*wallAlpha,webWeight));
 float projected=beachFlow*(1.-channel)*(1.-smoothstep(.14,.42,column));
 float shade=filmShade(cover,webHeight,ridgeSlope,sun,vis,projected);
 // The toe is already in the projected lip and the seated rim. A
 // separate contact stripe would survive even in the shade of a rock.
 water-=transmitted*shade;
 water=wallOverSheet(bottom,water,white,sheet,wallAlpha);
 water=mix(water,caps,rimAlpha);
 water=mix(water,white+ivory*pocketLight,pocketAlpha);
 if(excitation>.001){
   vec3 light=radiate(excitation,p,velocity,warp,pixel,foam,fragments);
   water+=light*(1.-reflectance*(.77-.54*foam));
 }
 gl_FragColor=finishWater(water,here);
 // Only a stable, wet column can carry history. The old film and the new
 // swash front can travel in opposite directions over the very same bed.
 if(trackWater && foam<.025 && bridge<.02 && cover<.02 && sheet>.98)
   gl_FragColor.a=waterByte(trackBed,pos,velocity,pulse.y,gradient);
 else if(sunPeak && foam<.025 && bridge<.02 && cover<.02 && sheet>.98)
   gl_FragColor.a=254./255.;
 // Only an exposed, transported beach film has a known surface velocity.
 // Require its actual visible wall, away from advancing stacks, folding
 // seams, pinned bubbles and spray. A newly uncovered window uses the
 // original bed or water class even when its neighbours still carry foam.
 else if(trackFilm && sheet>.98 && cap<.02 && bow<.02 &&
         rimAlpha<.02 && pocketAlpha<.02 &&
         ((trackWater && wallAlpha>.18 && bridge<.02) ||
          (wallAlpha>.55 && webWeight>.85 && toe.z+toe.w<.02)))
   gl_FragColor.a=foamByte(pos,velocity,pulse.y,gradient,waterDepth);
 gl_FragColor.rgb=meshTint(gl_FragColor.rgb,ink);
 #endif
}`
// About seven cells across on the dense grid. Adjacent rows can reuse
// transformed wave vertices, and a portrait view clips narrower strips.
// Split whole tiles only, keeping the sparse horizon's depth ties in order.
export function seaColumn(x, z, size) {
  const col = Math.floor(x / size)
  const row = Math.floor(z / size)
  // The 2.2 m tiles covering the central 34 m, between the coarse end grids.
  const dense = col >= -8 && col < 8 && row >= -20 && row < 35
  return dense ? Math.floor((4 * x) / size) : 4 * col
}

export function seaAxes(compact) {
  const x = compact ? 176 : 428,
    z = compact ? 142 : 336
  const xs = [
    ...series(-480, -54, 42).slice(0, -1),
    ...series(-54, -17, 105).slice(0, -1),
    ...series(-17, 17, x),
    ...series(17, 54, 105).slice(1),
    ...series(54, 480, 42).slice(1),
    ...series(480, 1560, 108).slice(1),
  ]
  const zs = [
    ...series(-675, -495, 10).slice(0, -1),
    ...series(-495, -45, 14).slice(0, -1),
    ...series(-45, -25, 54).slice(0, -1),
    ...series(-25, -18, 58).slice(0, -1),
    ...series(-18, 5, z),
    ...series(5, 19, compact ? 87 : 155).slice(1),
    ...series(19, 78, 175).slice(1),
    ...series(78, 495, 46).slice(1),
    ...series(495, 825, 16).slice(1),
  ]
  // Match the stream's longitudinal resolution across the pool. Keep
  // the exact old rows outside it, including the far side of the island.
  for (let j = zs.length - 1; j > 0; j--) {
    if (zs[j-1] < 19 || zs[j] > 26) continue
    const z = zs[j-1], dz = (zs[j] - z) * .25
    zs.splice(j, 0, z + dz, z + 2 * dz, z + 3 * dz)
  }
  // Terminate the two levels separately at the brink. The moving
  // sheet starts just upstream of the last high column.
  xs.push(falls.x - .035, falls.x, falls.x + .032, falls.x + .079,
    falls.x + .14, falls.x + .23, falls.x + .365, falls.x + 1.6)
  xs.sort((a, b) => a - b)
  return { xs, zs }
}

// The ocean has no normal attribute: it needs the surveyed bed gradient
// and integer corner labels instead. Construct those final buffers directly.
// The original flat mesh allocated JS arrays, converted them, computed
// normals across every triangle, then overwrote all those normals.
export function waterTile(x, z) {
  // The indexer supplies the high-X corner. Connecting the two levels
  // here exposes a vertical pane above the surveyed notch.
  if (x === falls.x && Math.abs(z - falls.z) < 1) return false
  if (z <= 5 || (z <= 19 && x > 1.8 && x < 12.9) || inset(x, z) < 8) return true
  if (z <= 19) return false
  if (x > 17.1) return false
  const section = creekAt(x, z)
  return section && section.bank < .8
}

export function seaGrid(xs, zs) {
  const n = xs.length, m = zs.length
  const position = new Float32Array(3 * n * m)
  const bed = new Float32Array(position.length)
  const indices = new Uint32Array(6 * (n - 1) * (m - 1))
  let end = 0
  for (let j = 0; j < m; j++) {
    const z = zs[j]
    for (let i = 0; i < n; i++) {
      const x = xs[i], k = j * n + i, a = 3 * k
      position[a] = x
      position[a + 1] = (i + 3 - j % 3) % 3
      position[a + 2] = z
      // Survey the stored float32 coordinates, as the original mesh did.
      bed[a + 1] = land(position[a], position[a + 2])
      // Keep the shared creek/headland edge and the original trim in
      // double precision. Do not remove any additional beach triangles.
      if (i * j && waterTile(x, z)) {
        indices[end++] = k - n - 1
        indices[end++] = k - 1
        indices[end++] = k - n
        indices[end++] = k - 1
        indices[end++] = k
        indices[end++] = k - n
      }
    }
  }
  // Preserve central differences in the original non-uniform grid and
  // zero slopes at the edge, including vertices outside the trimmed area.
  for (let j = 1; j < m - 1; j++) {
    for (let i = 1; i < n - 1; i++) {
      const a = 3 * (j * n + i)
      bed[a] = (bed[a + 4] - bed[a - 2]) / (xs[i + 1] - xs[i - 1])
      bed[a + 2] = (bed[a + 3 * n + 1] - bed[a - 3 * n + 1]) / (zs[j + 1] - zs[j - 1])
    }
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.BufferAttribute(position, 3))
  geometry.setAttribute('bedProfile', new T.BufferAttribute(bed, 3))
  // Preserve Three's original index type for small test grids as well.
  geometry.setIndex(new T.BufferAttribute(indices[end - 2] >= 65535 ? indices.slice(0, end) : new Uint16Array(indices.subarray(0, end)), 1))
  return geometry
}

// A confirmed freshwater return can overshoot the actual ring by several
// centimetres at 30 Hz. Intersect only the descending part since the last
// sample, with the same ballistic crossing used by the falling curtain.
// Leave uncertain, obstructed or marginal returns at the original receiver.
export function freshPoolImpact(swash, d, age, x, y, z, vy, surface) {
  const creek = swash.creek
  const start = Math.max(d.lastAge ?? 0, d.vy / 9.81)
  if (!(age > start) || !creek.inPool(x, z)) return
  const a = { x: d.x + start * d.vx, y: d.y + start * (d.vy - 4.905 * start), z: d.z + start * d.vz }
  if (!creek.inPool(a.x, a.z)) return
  const hit = { x, y, z, vy }
  // Reuse the exact endpoint. Only the start and tentative contact need
  // an extra sample, both on this draw’s solved surface.
  const level = (u, v, base) => u === x && v === z ? surface : creek.level(u, v, base)
  const f = poolContact(a, hit, level, 1 / (age - start))
  if (!(f > 0 && f < 1) || !creek.inPool(hit.x, hit.z) || sprayBedCeiling(hit.x, hit.z) >= hit.y) return
  if (swash.rocks.at(hit.x, hit.z) || sprayHitsRock(hit.x, hit.y, hit.z)) return
  if (creek.cascade.obstacles.some(b => insideBody(b, hit.x, hit.y, hit.z))) return
  return hit
}

// An unresolved splash covers more than its main drop. Split the highlight
// across the two sides of a fast, rising launch, only in spare draw slots.
// These samples never enter the simulation or generate a second impact.
export function sprayGlints(t, drops, obstacles, spray, radii, flight, n) {
  const limit = Math.min(radii.length, n + 128)
  for (let i = drops.length - 1; i >= 0 && n < limit; i--) {
    const d = drops[i]
    if (!d.fresh || d.hidden || d.stone || d.vy < .65 || d.r < .0023) continue
    const age = t - d.t
    if (age <= 0 || age >= .24) continue
    // A stable spread across the horizontal momentum of this particular
    // launch. The smaller drops peak sooner and fade before falling back.
    const seed = (d.r * 4157) % 1
    for (let side = -1; side <= 1 && n < limit; side += 2) {
      const u = side < 0 ? seed : 1 - seed
      const lift = d.vy * (.74 + .23 * u)
      const life = age / Math.min(.14 + .10 * u, .185 * lift)
      if (life >= 1) continue
      const spread = side * (.09 + .22 * u), along = .91 - .14 * u
      const vx = d.vx * along - spread * d.vz, vz = d.vz * along + spread * d.vx
      const x = d.x + age * vx, y = d.y + age * (lift - 4.905 * age), z = d.z + age * vz
      if (sprayHitsRock(x, y, z, d.x, d.y, d.z)) continue
      if (obstacles.length && obstacles.some(b => insideBody(b, x, y, z))) continue
      spray[3 * n] = x
      spray[3 * n + 1] = y
      spray[3 * n + 2] = z
      flight[4 * n] = vx
      flight[4 * n + 1] = lift - 9.81 * age
      flight[4 * n + 2] = vz
      // [-2,-1] is reserved for the original jet and its marine flash.
      const fade = Math.min(1, life * 6, (1 - life) * 1.8)
      flight[4 * n + 3] = -3 - fade * fade * (3 - 2 * fade)
      radii[n++] = d.r * (.16 + .13 * u)
    }
  }
  return n
}

export function ocean(u, compact, world, projection, deposit, swash, renderer, dew, seaProfile = null) {
  const flashes = flashField(swash)
  const surf = surfContact(swash)
  u.flashUV.value.fromArray(flashes.uv)
  const adaptive = !seaProfile && new URLSearchParams(globalThis.location?.search).get('adaptiveWater') === '1'
  const wavelets = waveletField(renderer, swash, u, adaptive)
  const { xs, zs } = seaAxes(compact)
  const events = u.events.value
  const params = {
    ...u,
    ...projection,
    adaptiveWater: uniform(adaptive),
    showMesh: uniform(defaultLayers.mesh),
    currentMap: uniform(swash.currentMap),
    currentBlend: uniform(1),
    creekScale: u.creekScale ?? uniform(1),
    surfUV: uniform(new T.Vector4(...surf.uv)),
    surfShift: uniform(new T.Vector2()),
  }
  const geometry = seaGrid(xs, zs)
  const plane = new T.Mesh(
    geometry,
    new T.ShaderMaterial({
      uniforms: params,
      defines: { ...seaDefines(params), ...seaProfileDefines(seaProfile), ...(compact ? { MOBILE: 1 } : {}) },
      vertexShader: waveVert,
      fragmentShader: waveFrag,
      depthTest: true,
      depthWrite: true,
      side: T.DoubleSide,
    }),
  )
  plane.renderOrder = 0
  plane.frustumCulled = false
  const detail = shoreMesh(geometry, plane.material, xs.length)
  const lastView = new T.Frustum(), lastEye = new T.Vector3()
  let bank, revision
  // The signed water atlas spans +/-1 m. Reserve additional room for
  // wakes before testing bounds, including when looking up from below.
  const tiles = tileIndex(
    geometry,
    2.2,
    (b, indices, start, count) => {
      b.min.y = -1.1
      b.max.y = b.max.z > 16 && b.min.z < 28 && b.max.x > 3 && b.min.x < 21 ? falls.y + falls.drop + .4 : 1.1
      detail.register(b, indices, start, count)
      return b
    },
    supportsTileBatches(renderer) ? plane : null,
    192,
    seaColumn,
    // Reject a union of nearby static tile bounds first. The detail
    // selector still checks every surviving tile's refined flag; a
    // rejected enclosing box cannot contain a visible child.
    true,
  )
  const waterScene = new T.Scene()
  const upperMaterial = upperWater(waterScene, params)
  const cascade = waterfall(waterScene, params, swash.creek.cascade)
  const jetFoam = cascadeFoam(world, waterScene, params, swash.creek)
  const rafts = raftSurface(waterScene, params, swash.creek)
  const copy = new T.Mesh(
    new T.PlaneGeometry(2, 2),
    new T.ShaderMaterial({
      uniforms: params,
      // Draw at the clear depth after the sea. Rejected water fragments
      // leave holes for land and sky. Keep depth intact for spray and haze.
      depthTest: true,
      depthWrite: false,
      vertexShader: 'varying vec2 coord;void main(){coord=uv;gl_Position=vec4(position.xy,1.,1.);}',
      fragmentShader:
        first +
        'uniform sampler2D poolMap;\n' +
        'vec4 foamAt(vec2 p,float level){return textureLod(grit,p,level);}\n' +
        creekPlungeGLSL +
        volumeGLSL +
        resolveLight +
        `
  varying vec2 coord;
  uniform sampler2D under,depth;
  uniform vec3 sunlight;
  uniform bool showSurface;
  uniform float foamAmount;
  uniform vec2 size,clip;
  void main(){
   vec4 centerPixel=texture2D(under,coord);
   vec3 c=centerPixel.rgb;
   vec2 px=1./size;
   vec3 l=texture2D(under,coord-vec2(px.x,0.)).rgb,r=texture2D(under,coord+vec2(px.x,0.)).rgb;
   vec3 a=texture2D(under,coord-vec2(0.,px.y)).rgb,b=texture2D(under,coord+vec2(0.,px.y)).rgb;
   vec3 avg=(a+b+l+r)*.25;
   float contrast=length(r-l)+length(a-b);
   float d=texture2D(depth,coord).x;
   float z=clip.x*clip.y/(clip.y+d*(clip.x-clip.y));
   vec3 lit=localLight(vec4(mix(c,avg,.29*smoothstep(.28,1.1,contrast)),centerPixel.a),coord,z,sunlight);
   vec3 scene=showSurface?submergedScene(lit,coord,z):lit;
   if(showSurface && eyeDepth>0. && foamAmount>0.){
     vec4 farPoint=eyeToWorld*vec4(2.*coord-1.,1.,1.);
     vec3 ray=normalize(farPoint.xyz/farPoint.w-cameraPosition);
     float path=z/max(.1,-(mat3(viewMatrix)*ray).z);
     scene=throughPlunge(scene,ray,path,cameraPosition.y+eyeDepth,sat(foamAmount));
   }
   gl_FragColor=vec4(storeLight(scene),1.);
  }`,
    }),
  )
  copy.renderOrder = 1
  copy.frustumCulled = false
  waterScene.add(copy, plane)
  swash.spring?.study?.shade(plane.material, copy.material)
  let random = rng(1234)
  const wash = rockSpray(swash, compact, u.ridgeCover?.value)
  const sheets = rockSheets(swash, deposit)
  const films = impactSheets(waterScene, params, sheets)
  const front = breakingFront(waterScene, swash, params, sheets)
  const rain = swash.creek && poolReturns(swash, wavelets, d => { if (simulate) emitEntry(d) }, deposit)
  const entry = stoneEntry(waterScene, params, swash, rain)
  const air = diveBubbles(world, params, swash)
  const impacts = seaImpacts(events, air.plumes)
  params.events = uniform(impacts.active)
  params.clouds = uniform(impacts.clouds)
  const drifting = streamLife(world, params, swash.spring, swash.creek)
  const count = compact ? 576 : 1024
  const haze = seaHaze(waterScene, params, compact)
  const spray = new Float32Array(count * 3),
    drops = [],
    radii = new Float32Array(count),
    flight = new Float32Array(4 * count)
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.BufferAttribute(spray, 3))
  g.setAttribute('radius', new T.BufferAttribute(radii, 1))
  g.setAttribute('flight', new T.BufferAttribute(flight, 4))
  const particles = new T.Points(
    g,
    new T.ShaderMaterial({
      uniforms: params,
      transparent: true,
      depthWrite: false,
      vertexShader: waterShelterGLSL + climateGLSL + splashFootprintGLSL + `
      attribute float radius;
      attribute vec4 flight;
      varying vec3 stretch,shelter;
      varying float sparkle;
      uniform vec2 size;
      varying float coverage;
      varying vec3 point;
      void main(){
        vec4 eye=viewMatrix*vec4(position,1.);
        vec4 p=projectionMatrix*eye;
        gl_Position=p;
        point=position;
        bool jet=flight.w<0.;
        bool fine=flight.w<=-3.;
        sparkle=fine?-1.:jet?-1.-flight.w:flight.w;
        shelter=jet?waterShelter(point):vec3(0.);
        if(fine && point.x>17.1) shelter.x=max(shelter.x,forestClimate(point.xz).r*.92);
        float projected=size.y*radius*projectionMatrix[1][1]/max(.02,p.w);
        if(!jet && projected<=.21){
          gl_PointSize=0.;
          gl_Position=vec4(2.,2.,2.,1.);
          return;
        }
        // Short exposure along the projected trajectory. Drops round
        // out at the apex and stretch again on the way down.
        vec3 v=mat3(viewMatrix)*flight.xyz;
        vec2 motion=v.xy+eye.xy*(v.z/max(.02,p.w));
        float speed=length(motion);
        // Use a 5 ms shutter for thrown stones and footsteps. Keep
        // the old size ceiling and minimum radius for subpixel drops.
        float shutter=mix(.0018,.0025,smoothstep(.55,1.8,speed));
        stretch=vec3(motion/max(.001,speed),min(1.35,shutter*speed/max(radius,.002)));
        if(fine){
          // Integrate a small, short-lived glint over the pixel. Its
          // shutter follows the same changing tangent as the main drop.
          stretch.z=min(1.9,.0014*speed/max(radius,.001));
          gl_PointSize=min(11.,max(1.55,projected)*(1.+stretch.z));
          coverage=(-3.-flight.w)*smoothstep(.05,.56,projected);
        }else if(jet){
          vec3 footprint=splashFootprint(radius,projected,stretch.z,p.w);
          gl_PointSize=footprint.x;
          stretch.z=footprint.y;
          coverage=footprint.z;
        }else{
          gl_PointSize=clamp(projected*(1.+stretch.z),1.65,23.);
          coverage=smoothstep(.21,1.32,projected);
        }
      }`,
      fragmentShader:
        first + sprayLightGLSL +
        `
       uniform sampler2D depth;
       uniform vec2 size;
       varying float coverage,sparkle;
       varying vec3 stretch,shelter;
       varying vec3 point;
       void main(){
         vec2 q=(gl_PointCoord*2.-1.)*vec2(1.,-1.);
         float along=dot(q,stretch.xy);
         q+=stretch.z*(q-along*stretch.xy);
         float r=dot(q,q);
         if(r>1.||gl_FragCoord.z>texture2D(depth,gl_FragCoord.xy/size).r)discard;
         // Taper along the flight axis only. Preserve the round,
         // sharp highlight on slow drops near the top of their arcs.
         float blur=min(1.,stretch.z);
         float taper=1.-.72*blur*blur*along*along;
         vec3 norm=transpose(mat3(viewMatrix))*vec3(q,sqrt(1.-r));
         vec3 ray=reflect(normalize(point-cameraPosition),norm);
         vec3 up=vec3(0.,1.,0.);
         float shade=visibility(point,up,skyAccess(shelter,vec2(0.)));
         vec3 color=ambient*sprayFill(shelter,up)*(.63+.34*r+.31*max(0.,norm.y));
         color+=direct*shade*(.17+.23*r+.46*max(0.,dot(norm,sun))+(3.1-1.2*blur)*pow(max(.0,dot(ray,sun)),15.));
         if(sparkle<0.){
           // A narrow reflected opening remains visible in the shade.
           // Direct glints still disappear behind the overhanging rock.
           float opening=skyAccess(shelter,ray.xz)*smoothstep(-.12,.6,ray.y);
           color+=ambient*(.45+1.83*opening)+direct*shade*.46;
           taper*=1.-smoothstep(.18,.94,r);
         }else color+=vec3(.009,.38,.73)*sparkle*(1.-r*.56);
         gl_FragColor=vec4(storeLight(color),coverage*taper*(.62+.21*r)/(1.+.32*stretch.z)*(1.-smoothstep(.74,1.,r)));
       }`,
    }),
  )
  particles.name = 'Water spray'
  particles.frustumCulled = false
  // Draw spray over the composed water. The composite depth rejects
  // submerged fragments, while the base depth rejects scenery in front.
  particles.renderOrder = 2
  waterScene.add(particles)
  // The build-time material catalogue has no device. The patch draw
  // shares its material with the rock and crossing sheets.
  const breakers = renderer.breakers
    ? breakerPatches(renderer, waterScene, swash, films.material)
    : null
  const markers = particleMarkers(waterScene, params, {
    spray: particles,
    caps: front.mesh,
    jetFoam,
    air: air.particles,
    stream: drifting.points,
    haze: haze.mesh,
    dew: dew.points,
    sheet: breakers?.sheet ?? films.mesh,
    breakers,
  })
  const natural = [
    jetFoam.surface, jetFoam.suds, jetFoam.bubbles, jetFoam.fine, jetFoam.immersed,
    particles, front.mesh, haze.mesh, air.particles, drifting.points, dew.points,
  ]
  let showMarkers = false
  let simulate = true
  function setLayers({ surface, mesh, particles, particleEffects = true }) {
    params.showSurface.value = surface
    params.showMesh.value = mesh
    params.particleEffects.value = particleEffects
    showMarkers = particles && particleEffects
    for (const draw of natural) draw.material.visible = surface && particleEffects
    rafts.mesh.material.visible = surface
    upperMaterial.visible = plane.material.visible = entry.mesh.material.visible = cascade.mesh.material.visible = surface || mesh
    // Rock rims and GPU breaker sheets share a particle-driven material.
    films.material.visible = (surface || mesh) && particleEffects
    if (simulate === params.particleEffects.value) return
    simulate = params.particleEffects.value
    swash.setParticles(simulate)
    front.setEnabled(simulate)
    if (!simulate) {
      clearParticles()
      dew.reset()
      drifting.points.geometry.setDrawRange(0, 0)
    }
  }
  let index = 0,
    total = 0
  function impact(x, z, t, amplitude, body) {
    swash.basins?.flush()
    const stone = body?.kind === 'stone'
    let profile
    if (stone) {
      profile = entryProfile(body.vx, body.vy, body.vz, body.depth, body)
      amplitude = profile.power
      entry.start(x, z, t, profile)
    } else if (body?.kind === 'foot') {
      amplitude *=
        (Math.min(1.39, Math.hypot(body.vx, body.vz) * 0.48) * Math.min(1, 0.28 + body.depth * 7)) /
        (1 + 0.92 * body.depth)
    }
    const y = swash.level(x, z, t)
    swash.spring?.study?.fish.disturb(x, z, amplitude)
    swash.local(x, z).splash(x, z, amplitude)
    swash.creek?.splash(x, z, amplitude, profile)
    rafts.splash(x, z, amplitude)
    wavelets.disturb(x, z, amplitude)
    const slot = index++ % 7
    events[slot].set(x, z, t, amplitude)
    total++
    const energy = stone ? profile.energy * (.34 + .66 * profile.closure) : amplitude
    const dx = profile?.tx ?? body?.vx ?? 0, dz = profile?.tz ?? body?.vz ?? 0
    if (body?.kind !== 'foot') wavelets.wake.aerate(x, z, t, energy, dx, dz)
    if (!simulate) return
    air.burst(x, y, z, t, energy, dx, dz, slot, body?.kind === 'foot')
    if (body?.kind !== 'foot' && (!stone || energy > 1)) haze.burst(x, y, z, t, 0.81 * energy)
    if (!stone) {
      const foot = body?.kind === 'foot'
      const lift = Math.sqrt(amplitude)
      for (let i = 0; i < (foot ? 46 : 63) * amplitude; i++) {
        const a = random() * Math.PI * 2,
          speed = (0.16 + random() * 0.95) * amplitude
        drops.push({
          x,
          y,
          z,
          t,
          vx: Math.sin(a) * speed + 0.31 * (body?.vx ?? 0),
          vy: (1.12 + random() * 1.94) * lift,
          vz: Math.cos(a) * speed + 0.31 * (body?.vz ?? 0),
          r: (0.0026 + 0.0081 * random()) * (foot ? amplitude : lift),
        })
      }
    }
    if (drops.length > count) drops.splice(0, drops.length - count)
  }
  // Reserve the last hundred slots for local throws. Keep the newest
  // beads when heavy surf and a second impact fill the shared pool.
  const emitEntry = (d) => drops.push(d)
  const emit = (d) => {
    if (drops.length < count - 100) drops.push(d)
  }
  function onBreak(hit) {
    const { x, y, z, t, power, nx, nz, wall } = hit
    // Keep the foam on the solved front and the actual climbing sheets.
    // A rejected pressure patch still contributes air to the local wake.
    if (simulate) {
      breakers?.collide(hit)
      if (power > 0.47) air.burst(x, y, z, t, power * 0.72, nx, nz)
    }
    if (!wall) wavelets.wake.collide(x, z, t, power, nx, nz)
    wavelets.wake.aerate(x, z, t, power, wall ? nx : 0, wall ? nz : 0)
  }
  function step(t, p, contacts, eye = p) {
    // Local detail follows the camera; keep physical contacts and wakes on the body.
    const crossing = surf.advance(eye, wavelets.crest)
    params.currentBlend.value = swash.currentBlend(t)
    params.creekScale.value = flowFraction(t)
    upperMaterial.userData.rollers.advance(t)
    surf.present(params.currentBlend.value)
    params.surfShift.value.set(surf.shift.x, surf.shift.z)
    u.flashBlend.value = flashes.advance(t, u.plankton.value, p)
    u.flashShift.value.set(flashes.shift.x, flashes.shift.z)
    entry.step(t, wavelets.wake, simulate ? emitEntry : null)
    if (drops.length > count) drops.splice(0, drops.length - count)
    if (simulate) breakers?.begin(t, eye)
    wash.step(t, eye, simulate ? emit : null, onBreak, crossing)
    if (simulate) {
      sheets.step(t, eye, emit)
      films.step()
      front.step(t, eye)
    }
    swash.spring?.study?.step(t, p, impact, wavelets.wake)
    cascade.step(t, eye, simulate ? emit : null, haze, air, true)
    jetFoam.step(t, eye, simulate)
    rafts.step(t, eye)
    if (simulate) {
      haze.step(t)
      air.step(t, p, wavelets.wake)
    }
    drifting.step(t, simulate, p)
    contacts?.step(t, p, wavelets.wake, simulate ? emit : null)
    if (simulate) stepSpray(t, eye)
    wavelets.advance(t, p, eye)
  }
  const bead = {}
  function received(d, X, y, Z, vy, age, t) {
    // Returning spray goes to one receiver. Large drops that re-enter
    // moving water add momentum and bubbles, without spawning more spray.
    if ((d.fresh || d.stone) && swash.creek.cascade.obstacles.some(b => insideBody(b, X, y, Z))) return true
    if (d.fresh || d.stone) {
      if ((vy < 0 || age > 0) && sprayHitsRock(X, y, Z, d.lastX ?? d.x, d.lastY ?? d.y, d.lastZ ?? d.z)) return true
      d.lastX = X
      d.lastZ = Z
    }
    const stone = swash.rocks.at(X, Z)
    // A falling bead can cross a thin crown in one frame. Test the
    // vertical interval and put the dose on the exposed surface.
    if (stone && age > 0.026 && y <= stone[1] && Math.max(y, d.lastY ?? d.y) >= stone[0]) {
      const hitY = Math.min(stone[1], Math.max(y, d.lastY ?? d.y))
      if (hitY > swash.level(X, Z, t)) {
        swash.contact.splash(X, hitY, Z, d.r)
        return true
      }
    }
    d.lastY = y
    if (vy < 0) {
      const bound = d.fresh ? sprayBedCeiling(X, Z) : Infinity
      // A bead above both the gravel and the current crest needs no
      // outside tide lookup. Keep the exact sample at holes, blends,
      // a possible zero level (tide fallback) and any uncertain crossing.
      const range = y > bound && swash.creek.sectionRange
      if (range) {
        const rest = swash.creek.sectionRest?.(X, Z)
        if (rest + range.min > 0 && y > rest + range.max) return false
      }
      const surface = swash.level(X, Z, t)
      // Near a bank or exposed gravel the exact bed can still win.
      const floor = Math.max(y, surface) > bound ? bound : land(X, Z)
      if (y <= Math.max(floor, surface)) {
        if (floor > surface) deposit(X, Z, d.r, t)
        else if (d.r > 0.0034 && (!stone || surface > stone[1] || surface < stone[0])) {
          const speed = Math.min(1.55, -vy * 0.53)
          const strength = Math.min(1.23, d.r * 93 * speed)
          if (strength > 0.115) {
            // Keep the count and strength of the confirmed impulse. Move
            // the ring and its bubbles together, never a throw or surf drop.
            if (d.fresh && !d.stone && !stone && bound < surface) {
              const hit = freshPoolImpact(swash, d, age, X, y, Z, vy, surface)
              if (hit) {
                X = hit.x
                Z = hit.z
              }
            }
            wavelets.disturb(X, Z, strength, true)
            swash.bubbles(X, Z, strength)
          }
        }
        return true
      }
    }
    return false
  }
  function stepSpray(t, p) {
    let n = 0, fresh = false
    // Pack survivors backwards so impacts still land newest first and
    // overflow still discards the oldest. Avoid a splice per returning drop.
    let first = drops.length
    for (let i = drops.length - 1; i >= 0; i--) {
      const d = drops[i],
        age = t - d.t
      if (age < 0) {
        drops[--first] = d
        continue
      }
      if (d.landed) continue
      if (d.stone) flightAt(d, age, bead)
      const y = d.stone ? bead.y : d.y + d.vy * age - 4.905 * age * age
      const X = d.stone ? bead.x : d.x + d.vx * age
      const Z = d.stone ? bead.z : d.z + d.vz * age
      const vy = d.stone ? bead.vy : d.vy - 9.81 * age
      // Pool beads already test their receivers at the fixed water tick.
      if (!d.pool && received(d, X, y, Z, vy, age, t)) continue
      if (d.fresh) d.lastAge = age
      drops[--first] = d
      // Unresolved waterfall spray still lands, wets rock and excites
      // the pool. Only omit it from the visible point buffer.
      if (d.hidden) continue
      spray[n * 3] = X
      spray[n * 3 + 1] = y
      spray[n * 3 + 2] = Z
      // Splashes can carry a still-flashing population out of the water.
      // Use the launch site, so crossing the mouth in flight cannot relight it.
      flight[n * 4] = d.stone ? bead.vx : d.vx
      flight[n * 4 + 1] = vy
      flight[n * 4 + 2] = d.stone ? bead.vz : d.vz
      // Negative values select subpixel coverage and canopy shelter.
      // Preserve any marine flash carried by a thrown stone's spray.
      const light = d.fresh ? 0 : sprayLight(d, age, u.plankton.value, swash.spring)
      flight[n * 4 + 3] = d.fresh || d.stone ? -1 - light : light
      if (d.fresh) fresh = true
      radii[n++] = d.fresh ? .63 * d.r : d.r
    }
    if (first) {
      for (let j = first; j < drops.length; j++) drops[j - first] = drops[j]
      drops.length -= first
    }
    if (fresh) n = sprayGlints(t, drops, swash.creek.cascade.obstacles, spray, radii, flight, n)
    n = rapidSpray(t, p, spray, radii, flight, n)
    particles.visible = n > 0
    g.setDrawRange(0, n)
    changedItems(g.attributes.position, n)
    changedItems(g.attributes.radius, n)
    changedItems(g.attributes.flight, n)
  }
  function reset() {
    total = index = 0
    flashes.reset()
    surf.reset()
    wavelets.reset()
    upperMaterial.userData.rollers.reset()
    wash.reset()
    front.reset()
    entry.reset()
    drifting.reset()
    rafts.reset()
    clearParticles()
    events.forEach((e) => e.set(0, 0, -10, 0))
  }
  function clearParticles() {
    sheets.reset()
    films.reset()
    breakers?.reset()
    cascade.reset()
    jetFoam.reset()
    haze.reset()
    air.reset()
    random = rng(1234)
    drops.length = 0
    particles.visible = false
    g.setDrawRange(0, 0)
  }
  return {
    waterScene,
    rafts,
    jetFoam,
    enableFallsWorker(factory) {
      swash.startFalls = cascade.enableWorker(factory)
    },
    stopFallsWorker: cascade.stopWorker,
    inspectFalls(t, lens, player) {
      cascade.inspect(t, lens, simulate, jetFoam, player)
    },
    adaptive,
    backgroundCopy: copy,
    surfaceMaterial: plane.material,
    setLayers,
    drawBreakers(view, camera, height) {
      if (params.particleEffects.value) breakers?.draw(view, camera, height)
      markers(showMarkers, view)
    },
    cull(view, camera, waterView = view, job) {
      jetFoam.setUnderwater(u.eyeDepth.value > 0)
      if (plane.material.visible) {
        cascade.prepare(view, job)
        impacts.select(u.t.value, u.plankton.value, params.particleEffects.value)
        // Only the regular, resident ocean grid has a camera-only index
        // selection here. A moving shore window still rebuilds its seam.
        const fixed = !swash.windowActive && plane.isBatchedMesh && waterView.bank
        if (!fixed || fixed !== bank || revision !== fixed.version || !lastEye.equals(camera) ||
            !lastView.planes.every((p, i) => p.equals(view.planes[i]))) {
          tiles.select(detail.select(waterView, swash.windowActive && swash.surfOrigin, camera, params.showMesh.value))
          bank = fixed
          if (fixed) {
            revision = bank.version
            lastEye.copy(camera)
            lastView.copy(view)
          }
        }
        if (detail.mesh.visible && !detail.mesh.parent) waterScene.add(detail.mesh)
      }
      if (front.mesh.material.visible || showMarkers) front.cull(view)
    },
    wavelets,
    entry,
    air,
    drifting,
    wash,
    sheets,
    films,
    breakers,
    haze,
    impact,
    step,
    reset,
    get sprayCount() {
      return particles.visible ? g.drawRange.count : 0
    },
    get total() {
      return total
    },
  }
}
