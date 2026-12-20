import { seaDefines, seaMapsGLSL } from './material-arrays.js'
import { flashField, planktonGLSL, sprayLight } from './bioluminescence.js'
import { tileIndex, supportsTileBatches } from './visibility.js'
import { streamLife } from './stream-life.js'
import { diveBubbles } from './air-bubbles.js'
import { immersionGLSL, volumeGLSL, undersideGLSL } from './immersion.js'
import { waveletGLSL, waveletField } from './wavelets.js'
import { facetsGLSL } from './caustics.js'
import { seaHaze } from './sea-haze.js'
import * as T from 'three'
import { changedItems } from './dynamic-attributes.js'
import { resolveLight } from './light-field.js'
import { refractionGLSL } from './refraction.js'
import { reflectionGLSL } from './reflection.js'
import { grid, series } from './geometry.js'
import { shoreMesh } from './shore-mesh.js'
import { wavesGLSL } from './surf.js'
import { first, uniform } from './atmosphere.js'
import { entryProfile, stoneEntry, throwSpray } from './stone-entry.js'
import { spillingCrests } from './spilling.js'
import { breakerPatches } from './breaker-patches.js'
import { breakingFront } from './breaking-front.js'
import { driftPeriod } from './foam-drift.js'
import { faceScale } from './swash-roller.js'
import { swashFrontGLSL } from './swash-front.js'
import { bubblePatchGLSL, filmBlendGLSL } from './foam-relief.js'
import { surfContact } from './surf-contact.js'
import { rockSpray } from './spray.js'
import { impactFroth } from './impact-froth.js'
import { impactSpray } from './impact-spray.js'
import { rockSheets } from './rock-sheets.js'
import { rng, land, inset } from './coast.js'
const waveVert =
  wavesGLSL +
  waveletGLSL +
  `
attribute vec3 bedProfile;
uniform float t,foamAmount;
varying vec3 pos;
varying vec2 gradient,depthSlope;
varying float crest,waterDepth,arrival,frothHeight,faceOffset;
varying vec2 pulse;
float faceShift(vec2 p){
 vec2 dims=vec2(textureSize(poolMap,0));
 float ppm=(dims.x-springWidth)/(3.*(poolSize.x+sandSize.x));
 vec2 at=dims-vec2(springWidth,sandSize.y*ppm);
 at+=inWindow(p)?(p-surfOrigin-vec2(0.,windowSize.y))*8.:(p+sandOffset)*ppm;
 vec2 q=textureLod(poolMap,at/dims,0.).rg;
 return (q.g-q.r)*${255 * faceScale};
}
void main(){
 pos=position;
 vec3 foam;
 vec3 wave=waveSample(pos.xz,t,arrival,true,foam);
 float fade=1.-smoothstep(107.,230.,length(pos.xz));
 vec4 perturbation=rippleAt(pos.xz);
 float wetDepth=wave.x-bedProfile.y;
 float lift=perturbation.w*smoothstep(.001,.013,perturbation.z);
 pos.y=wave.x*fade+perturbation.z*smoothstep(.006,mix(.084,.031,lift),wetDepth);
 waterDepth=max(.0,pos.y-bedProfile.y);
 gradient=seaGradient(pos.xz,t);
 depthSlope=gradient-bedProfile.xz;
 pulse=wave.yz;
 crest=wave.x;
 // A clear toe can receive a spill from the next cell. Move the drawn
 // face only, leaving the depth, wet edge and buoyancy at solved height.
 frothHeight=0.;
 faceOffset=0.;
 if(waterDepth>.004 && waterDepth<.28 && foamAmount>0.){
   float distance2=dot(pos.xz-cameraPosition.xz,pos.xz-cameraPosition.xz);
   float near=1.-smoothstep(25.,100.,distance2);
   float wet=smoothstep(.004,.024,waterDepth)*(1.-smoothstep(.14,.28,waterDepth));
   float shift=0.;
   if(near>0. && foam.z>0.)shift=faceShift(pos.xz)*foam.z;
   if(near>0. && (foam.y>.008 || foam.x>.025)){
     vec2 clump=raftField(pos.xz).rg;
     float mantle=min(.006,.45*waterDepth*foam.x)*clump.r;
     float roll=smoothstep(.008,.84,foam.y)*(.009+.006*foam.x+.014*clump.y);
     // The rolling air and the advancing water share a leading edge.
     frothHeight=min(.36*waterDepth,max(mantle,roll-.5*max(0.,shift)));
     frothHeight*=near*wet*min(1.,foamAmount);
   }
   faceOffset=near*wet*shift*min(1.,foamAmount);
   pos.y+=frothHeight+faceOffset;
 }
 gl_Position=projectionMatrix*viewMatrix*vec4(pos,1.);
}`
const waveFrag =
  first +
  reflectionGLSL +
  wavesGLSL +
  facetsGLSL +
  resolveLight +
  immersionGLSL +
  seaMapsGLSL +
  planktonGLSL +
  `
uniform int mirrorDetail;
uniform float foamAmount,currentBlend;
uniform vec4 surfUV;
uniform vec2 surfShift;
uniform vec4 clouds[7];
uniform mat4 projectionMatrix;
uniform highp sampler2DArray currentMap,rockFlow;
// A simple crossfade halves the variance of two independent samples
// halfway through. The strand threshold turns that into a visible pulse.
// Preserve the channel means of foam.png and normalize the two weights.
${filmBlendGLSL}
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
uniform mat4 reflectionVP,worldToBoat;
uniform sampler2D mirror,under,depth;
varying vec3 pos;
varying vec2 gradient,depthSlope;
varying float crest,waterDepth,arrival,frothHeight,faceOffset;
varying vec2 pulse;
${refractionGLSL}
float distanceToEye(vec2 uv){
 return eyeDistance(textureLod(depth,uv,0.).r);
}
${undersideGLSL}
${swashFrontGLSL}
// The solved beach packs two displacements and the instantaneous velocity
// alongside the water height. Linear texture filtering works on both bytes.
vec2 flowPair(vec2 uv){
 vec4 q=textureLod(poolMap,uv,0.);
 return q.rb*65280.+q.ga*255.-32768.;
}
vec4 beachPaths(vec2 p){
 vec2 dims=vec2(textureSize(poolMap,0));
 float ppm=(dims.x-springWidth)/(3.*(poolSize.x+sandSize.x));
 // Match Swash.writeBasins and writeWindow. The second spring
 // rectangle carries real sediment, including the clear river mouth.
 vec2 at=vec2(dims.x-springWidth,2.*springHeight)+(p+sandOffset)*ppm;
 vec2 stride=vec2(0.,sandSize.y*ppm);
 if(inWindow(p)){
   at=vec2(3.*poolSize.x*ppm,dims.y-windowSize.y*8.)+(p-surfOrigin)*8.;
   stride=vec2(windowSize.x*8.,0.);
 }
 return vec4(flowPair(at/dims),flowPair((at+stride)/dims))/16384.;
}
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
vec2 filmBeads(vec2 p,vec2 travel,float rate,float clock,float pixel,vec4 paths,float phase,float beach){
 if(beach<=0.)return driftingBeads(p,travel,rate,clock,pixel);
 vec2 bubbles=mix(swashBead(p-paths.xy,clock,pixel),
                  swashBead(p-paths.zw,clock,pixel),phase);
 if(beach<1.)bubbles=mix(driftingBeads(p,travel,rate,clock,pixel),bubbles,beach);
 return bubbles;
}
${bubblePatchGLSL}
// Only foamy pixels near the player read this sparse pair of rotations.
// Their shorter radius measures how much of the original pattern is
// still coherent after stretching, overlap and drainage.
vec3 carriedCells(vec2 p){
 vec2 dims=vec2(textureSize(poolMap,0));
 float ppm=(dims.x-springWidth)/(3.*(poolSize.x+sandSize.x));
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
vec4 finishWater(vec3 water,float here){
 water=mix(water,horizon*.62,.78*(1.-exp(-here*.0033)));
 return vec4(storeLight(water),1.);
}
void main(){
 ivec2 pixelCoord=ivec2(gl_FragCoord.xy);
 float baseDepth=bedDepth(pixelCoord);
 float here=1./gl_FragCoord.w;
 float thickness=baseDepth-here;
 vec2 dx=dFdx(pos.xz),dy=dFdy(pos.xz);
 vec2 bend=vec2(dFdx(faceOffset),dFdy(faceOffset));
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
 vec3 view=normalize(cameraPosition-pos);
 vec2 p=pos.xz;
 vec4 scatter=rippleAt(p);
 vec4 trail=wakeMotion(p);
 float column=min(waterDepth,thickness*max(view.y,.025));
 float shore=smoothstep(0.,.38,column);
 vec4 history=beach(p);
 // A clamped contour at the edge of this tile must never seed an
 // unbounded streak of foam across the horizon.
 vec3 flowUV=shoreUV(p);
 float validFlow=shoreMask(flowUV);
 // Keep moving breakers in the distance. Only local foam history and
 // advection fade before the sector stops ticking.
 float live=1.-smoothstep(10.,16.,length(p-cameraPosition.xz));
 history.g*=live;
 vec3 flow=mix(vec3(.502,.502,1.),shoreRead(rockFlow,p,0.).rgb,validFlow);
 float edge=flow.b*2.;
 vec2 away=(flow.rg-vec2(.502))*2.;
 float eddy=1.-smoothstep(.03,1.08,edge);
 float swirl=max(.36*history.a,eddy);
 validFlow*=live;
 vec4 transported=vec4(0.);
 if(validFlow>0.){
   transported=shoreRead(currentMap,p,0.);
   if(currentBlend<1.)transported=mix(shoreRead(currentMap,p,2.),transported,currentBlend);
 }
 vec2 velocity=(transported.rg*255.-128.)/80.*validFlow;
 float collision=transported.a*validFlow;
 float liveBreak=breakerStrength(vec3(crest,pulse),waterDepth,crest-waterDepth);
 float breaking=max(transported.b*validFlow,liveBreak);
 float channel=channelMix(p);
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
 float pool=poolMix(p);
 float beachFlow=sandy(p)?pool:0.;
 float rolling=1.-pool+beachFlow;
 // The travelling sea resolves a new front every frame. Using the last
 // packed break here also leaves a stationary copy until the next tick.
 float face=rolling*(1.-channel)*smoothstep(.014,.062,waterDepth)*
            (1.-smoothstep(.84,1.38,waterDepth))*smoothstep(.019,.081,length(gradient))*
            max(smoothstep(.02,.16,pulse.y),smoothstep(.026,.092,pulse.x)*smoothstep(-.18,.0,pulse.y));
 breaking=mix(breaking,liveBreak,face);
 vec4 raft=vec4(0.);
 vec2 solved=vec2(0.);
 vec4 paths=vec4(0.);

 if(pool>0.){
   solved=basin(p).ba;
   float undisturbed=beachFlow*(1.-smoothstep(.068,.12,column));
   raft=raftField(p+scatter.xy*(.037*(1.-undisturbed)));
   history.g=mix(history.g,solved.x,pool);
   float bore=0.;
   if(beachFlow>0.){
     velocity=mix(velocity,flowPair(beachUV(p,2.))/12800.,beachFlow);
     paths=beachPaths(p);
     bore=surfMotion(p).z;
   }
   breaking=mix(breaking,max(.69*solved.y,bore),pool);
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
 // Small spilling waves keep a transparent crest out in deeper water.
 // Only the steep, advancing face entrains a thin bright line of air.
 float rising=smoothstep(.015,.35,pulse.y);
 float ridge=rolling*smoothstep(.017,.101,pulse.x)*(.28+.72*rising);
 float wash=smoothstep(-.10,.14,crest);
 vec2 turn=vec2(-away.y,away.x);
 // Glancing flow wraps the face. Only the component directed into
 // stone can replenish a collar. The returning sheet carries it away.
 float normalSpeed=dot(velocity,away);
 vec2 slide=(turn*dot(velocity,turn)+away*max(0.,normalSpeed))*eddy;
 vec2 drift=vec2(-.05,.24)*t;
 vec2 a=chopAt(p*vec2(.26,.205)-drift*.27).rg-.5;
 vec2 b=chopAt(p.yx*vec2(.58,.49)+drift*.19).gr-.5;
 vec2 c=chopAt(p*1.47-drift*.71+a*.06).rg-.5;
 vec2 sparkle=chopAt(mat2(.72,-.69,.69,.72)*p*2.41-drift*.44+b*.086).gr-.5;
 vec2 localGradient=gradient;
 #ifndef MOBILE
 // Evaluate continuous slopes close to the eye. Reflected sun and the
 // lensing of the bottom stay smooth across triangle boundaries.
 if(here<7.)localGradient=mix(seaGradient(p,t),gradient,smoothstep(3.,7.,here));
 #endif
 // Only the transition needs both slope fields. Keep the same blend
 // and sample positions, including the full wind spectrum up close.
 float offshore=smoothstep(5.,21.,here);
 vec2 slope=vec2(0.);
 if(offshore<1.)slope=lensSlope(p,localGradient,waterDepth,t)+(.083+.12*shore)*(a+.76*b+.53*c+.36*sparkle);
 if(offshore>0.){
   // A grazing pixel covers more wavelets than a downward one.
   float texels=.173*foamWidth();
   float area=abs(dx.x*dy.y-dx.y*dy.x)*texels*texels;
   float lod=clamp(.5*log2(max(1.,area)),.0,5.75);
   vec2 seaA=chopAt(p*vec2(.154,.194)-drift*.37,lod).rg-.5;
   vec2 seaB=chopAt(mat2(.73,.68,-.68,.73)*p*.061+drift*.122,max(.0,lod-1.5)).rg-.5;
   slope=mix(slope,seaA*.48+seaB*.36+gradient*.45,offshore);
 }
 // The resolved pressure waves turn the same facets that bend sunlight.
 float local=smoothstep(.007,.095,waterDepth)*(1.-smoothstep(7.,17.,here));
 vec2 rebound=scatter.xy*local;
 float cap=scatter.w*local;
 // Rocks screen the short wind chop within a few decimetres of the wall.
 float sheltered=eddy*(1.-smoothstep(.02,.19,breaking));
 float speedMask=smoothstep(.09,.95,length(velocity));
 float calm=pool*(1.-speedMask);
 // A narrow jet carries the fine film nearly at current speed. Keep
 // wind chop and the slower, trapped water in the lee independent.
 float jet=max(pool,eddy)*speedMask*(1.-channel)*live;
 slope=mix(slope,localGradient,.58*calm);
 slope=mix(slope,localGradient*.84,.41*sheltered);
 slope+=rebound+.048*eddy*b;
 // Give the traveling face more relief than the quieter water behind it.
 slope=mix(slope,localGradient*1.19+rebound+.045*(a+.82*b),.60*ridge*(1.-offshore));
 slope+=(.153*collision+.28*breaking)*(a+.77*c);
 vec2 across=vec2(-velocity.y,velocity.x);
 slope+=.092*jet*across*dot(across,c+.61*sparkle)/(.45+dot(across,across));
 if(channel>.0){
   vec2 flow=velocity;
   float speed=length(flow);
   vec2 dir=flow/max(.045,speed);
   vec2 along=vec2(-dir.y,dir.x);
   vec2 textureFlow=advect(p+.037*b,flow,.93,.71,.26).gb-.5;
   vec2 small=advect(p+.014*a,flow,1.42,1.78,.48).rg-.5;
   float seam=4.*fresh*(1.-fresh);
   vec2 roughWater=dir*dot(textureFlow,dir)+.53*along*dot(textureFlow,along);
   vec2 ripples=roughWater*.123+small*.067;
   // A slowly varying train of fine riffles over sand. The same current
   // that carries leaves stretches the moving glints into the bend.
   vec2 bubbleUV=vec2(.43,.64)*p+a*.094+b*.07;
   vec2 windlet=advect(bubbleUV,flow*vec2(.43,.64),.53,4.02,.15).gb-.5;
   ripples+=.041*windlet;
   float turbulence=clamp(1.13*speed+.84*breaking+.26*collision,0.,1.);
   vec2 riverSlope=localGradient*.92+rebound+
     (.39+.27*turbulence)*(slope-localGradient-rebound)+ripples*(.23+1.19*turbulence);
   slope=mix(slope,riverSlope,fresh);
   slope+=seam*channel*(.082*textureFlow+.047*small);
   vec2 vent=p-vec2(7.05,14.47)+.037*a;
   float ventR=length(vent);
   float swell=sin(28.*ventR-7.3*t+.72*sin(t*2.41)+1.72*textureFlow.g);
   slope+=(.044*vent/(.06+ventR)*swell+.146*small+.096*windlet)*exp(-2.17*ventR*ventR);
 }
 float rings=0.,sediment=0.,strike=0.;
 vec2 cloudPoint=p+b*.24+a*.16;
 vec2 cloudAxis=velocity*inversesqrt(.12+dot(velocity,velocity));
 for(int i=0;i<7;i++){
  vec4 e=events[i];float age=t-e.z;
  if(age<0.||age>2.65)continue;
  vec2 offset=p-e.xy;
  float ring=0.;
  if(age<.34)slope+=wakeSlope(offset,age,e.w,ring);
  rings+=ring;
  if(plankton>0. && age<.78){
   // Light originates in the turbulent impact pocket. Only the first
   // short, steep part of a pressure ring can trigger more flashes.
   vec2 d=offset-velocity*age*.65+.029*b+.021*a;
   float radius=.091+.069*e.w+.24*age;
   float impulse=exp(-dot(d,d)/(radius*radius));
   strike+=e.w*smoothstep(.0,.027,age)*exp(-5.9*age)*(1.89*impulse+.44*ring);
  }
  // Local silty water spreads and clears as suspended fines settle.
  vec4 finesCloud=clouds[i];
  if(finesCloud.z>0. && age<2.52){
    vec2 delta=cloudPoint-finesCloud.xy;
    float radius=.086+.133*age;
    // Stretch can shrink the distance to .53 of its original value.
    // At eight radii even that worst case contributes less than 2e-8.
    if(dot(delta,delta)>64.*radius*radius)continue;
    delta-=.47*cloudAxis*dot(delta,cloudAxis);
    sediment+=exp(-dot(delta,delta)/(radius*radius))*finesCloud.z*
      smoothstep(.01,.18,age)*(1.-smoothstep(.19,2.52,age));
  }
 }
 // Surface turbulence and fine entrained air share the moving field.
 // Air collects in the shed vortices. Refraction and foam move together.
 float churn=trail.w*local;
 float entrained=trail.z*local;
 float stirred=min(1.6,.72*churn+.43*entrained);
 vec2 shear=trail.xy*local;
 slope+=(.16*churn+.082*entrained)*(c+.68*sparkle)+.083*shear;
 slope+=rebound*(.24+.34*churn);
 float sheetEdge=1.-smoothstep(.008,.064,column);
 float threads=.5;
 if(sheetEdge*live>.001 && channel<.5)threads=sandRill(p);
 float sand=(1.-channel)*(1.-swirl)*live*smoothstep(.0,.12,view.y);
 float grain=sat(threads+.51*b.x+.33*c.y);
 float heldTip=0.,pull=0.;
 if(gl_FrontFacing && sand>.01 && waterDepth<.025 && column>.0005){
   heldTip=smoothstep(.12,.49,tidalFront(p).a)*(1.-smoothstep(.0,.06,history.a));
   pull=returnPull(velocity,depthSlope,pulse.y,column,solved.x)*onSand*sand;
 }
 float pinnedTip=heldTip*(1.-pull);
 float inflow;
 vec4 toe=swashFront(bedX,bedY,waterDepth,column,velocity,pulse.y,gl_FrontFacing?sand:0.,grain,pinnedTip,inflow);
 slope+=toe.xy;
 // Follow the reconstructed face with the light. The bed and wet-edge
 // gradients above still describe the undisturbed solver samples.
 if(faceOffset!=0.){
   float det=dx.x*dy.y-dx.y*dy.x;
   slope+=(dy.yx*bend.x-dx.yx*bend.y)*vec2(1.,-1.)*sign(det)/max(abs(det),1.e-10);
 }
 // Short reflected ripples along the timber, broken up by the same chop.
 if(plankGap<.35){
   float ripple=sin(51.*plankGap+4.*a.x-7.6*t);
   slope+=(.065*ripple+.13*c)*(1.-smoothstep(0.,.35,plankGap))*
      vec2(worldToBoat[0].z,worldToBoat[2].z)*sign(hull.z);
 }
 // A pixel can cover several short wind waves along a grazing ray.
 // Move their unresolved tilt into the reflected cone and sun lobe.
 float span2=dot(bedX.xy,bedX.xy)+dot(bedY.xy,bedY.xy);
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
    vec3 below=towardAir(n,-view,pos,length(cameraPosition-pos),sat(history.g*.7+.35*breaking));
    if(excitation>.001){
      vec3 lit=radiate(excitation,p,velocity,warp,pixel,history.g,cap);
      below+=lit*exp(-length(cameraPosition-pos)*vec3(.311,.116,.084))*.8;
    }
    gl_FragColor=vec4(storeLight(below),1.);
    return;
 }
 float ndv=sat(dot(n,view)),ct;
 float reflectance=waterFresnel(ndv,ct);
 float vis=mix(.66,visibility(pos,vec3(0.,1.,0.)),smoothstep(.0,.058,sun.y));
 // Refraction changes the light path through water, never the scene lookup.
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
 vec3 bottom=vec3(.41,.385,.292)*air;
 if(haze<1.)bottom=mix(bedLight(pixelCoord,baseDepth,direct),bottom,haze);
 vec3 trans=exp(-min(optical,45.)*mix(vec3(.96,.479,.441),vec3(.72,.215,.167),fresh));
 vec3 lagoon=mix(vec3(.008,.229,.239),vec3(.004,.066,.128),smoothstep(.89,4.7,waterDepth));
 lagoon=mix(lagoon,vec3(.023,.313,.291),fresh);
 lagoon*=air*(.39+.61*vis)*vec3(1.+.08*warm,1.-.35*warm,1.-.45*warm);
 vec3 water=bottom*trans+lagoon*(1.-trans);
 // A short path through a sunlit crest scatters green-blue light toward
 // the eye. Gate it by the advancing face, sun direction and shadow.
 float backlight=smoothstep(.06,.89,-dot(view.xz,sun.xz))*(1.-darkness);
 float thin=ridge*smoothstep(.022,.19,length(localGradient))*smoothstep(.032,.21,column);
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
 // Green-blue light through a clear rolling shoulder. Retain the
 // refracted bed in the shallows and the natural shade under the lip.
 float glass=intact*thin*(.6+.34*smoothstep(-.4,.55,a.x+b.y));
 water*=1.-glass*vec3(.36,.065,.04);
 lipLight+=vec3(.009,.107,.124)*glass*(.44+.56*incidence);
 water+=direct*vis*veil*(incidence*inscatter+lipLight);
 // Entrained air beneath the skin stays translucent after a spilling
 // lip has passed. Use the same travelling cells for the film above it.
 vec2 transport=mix(velocity,slide,.65*eddy)*(1.+.46*jet);
 // The fine web, clumps and broad patches exchange at different times
 // across the wave. The skew vanishes at both endpoints so even a path
 // reset on a still beach is invisible. Both paths share a world origin.
 float cycle=t/${driftPeriod};
 float q=abs(2.*fract(cycle)-1.);
 vec3 skew=clamp(3.*vec3(a.x+b.y,a.y-b.x,b.x-a.x)+vec3(0.,.43,-.43),-1.,1.);
 vec3 blend=smoothstep(vec3(0.),vec3(1.),q+q*(1.-q)*skew);
 float exchange=blend.x;
 float filmMotion=1.-beachFlow*(1.-max(speedMask,solved.y));
 vec3 microFilm=filmAt(p+a*(.064*filmMotion),transport,.81,1.65,.13,paths,exchange,beachFlow);
 // In the moving wave frame the white roller feeds a film that slips
 // down the front. Different drift speeds shear the large clumps apart.
 vec2 faceUV=vec2(p.x+.12*p.y,1.18*(arrival-t)-.56*crest);
 vec2 filmUV=faceUV;
 vec3 clots=vec3(0.);
 if(face>.001 && beachFlow<1.){
   clots=foamAt(.57*faceUV+vec2(.038,-.13)*t+.042*b).rgb;
   filmUV+=vec2(-.036,-.36)*t+.067*(clots.rb-.5)+.041*a;
   microFilm=mix(microFilm,foamAt(filmUV*vec2(1.72,1.32)).rgb,face*(1.-beachFlow));
 }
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
 float aerated=sat(.49*breaking+.53*collision+.32*history.g+.27*raft.g+.17*ridge*rising);
 aerated*=smoothstep(.024,.32,column)*(1.-headwater);
 // The steep face below a pitching lip is still mostly clear. Leave
 // the white cap, the broken bore and the impact at the toe intact.
 float faceWindow=smoothstep(.038,.14,pulse.x)*smoothstep(-.12,.13,pulse.y)*rolling
                  *smoothstep(.08,.22,column);
 aerated*=1.-.64*faceWindow;
 vec3 froth=(ambient*.76+vis*direct*.31)*vec3(.29,.62,.57);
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
 if(mirrorDetail>0)coast=coastReflection(mirror,reflectionVP,pos,ray,reflectionLod);
 vec3 refl=coast.rgb;
 if(coast.a<1.)refl=mix(skyColor(ray,0.),refl,coast.a);
 // Resolved facets use exact Fresnel. For many slopes per pixel use
 // a broad, masking-limited mean about the level surface. Keep the
 // local sky and headland colours even at grazing angles.
 float mean=.0204+.42*square(square(1.-sat(view.y)));
 reflectance=mix(reflectance*escape,mean,.74*unresolved);
 float brokenLight=sat(.63*aerated+.64*churn+.48*entrained);
 reflectance*=1.-.39*brokenLight;
 water=mix(water,refl,reflectance);
 // Carry the fine glints with the same moving cells along the rock.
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
 water+=direct*vis*(.48*glint+.64*pin)*(1.-.62*breaking)*(1.-.67*brokenLight);
 // Skip the drifting films only outside the widest rim, contact, collar
 // and roller when no current, wake or impact can supply surface air.
 // A clear swell still shades the water directly below its face.
 bool beyondRoller=waterDepth>=1.38 || (waterDepth>=.68 && pulse.x<=.035);
 if(beyondRoller && column>=.13 && thickness>=.30 && edge>=.28 &&
    pool==0. && channel==0. && history.g==0. && breaking==0. && collision==0. &&
    cap==0. && stirred==0. && rings==0. && (live==0. || scatter.z<=.001) && excitation<=.001){
   gl_FragColor=finishWater(water*(1.-.42*faceWindow),here);
   return;
 }
 // Foam filaments break up and are carried inland, while a second field
 // records backwash. Depth differences also catch irregular vertical rock faces.
 // A thin patch of foam compresses on the leading side of a ripple,
 // then thins and stretches as the surface flattens.
 // Near rocks the calculated paths already include deflection. Applying
 // instantaneous speed again would pull the entire web on each impact.
 vec2 slip=slide*(1.-beachFlow);
 vec2 current=p+filmMotion*(-.17*shear+.14*a+.044*b)-.19*slip+.215*rebound;
 // Resolve foam clumps in the narrow inlet where they are pushed
 // around the sides of small ledges. Fine bubbles break up their edges.
 if(pool>0.)raft=mix(raft,raftField(p+.032*a+.015*b+scatter.xy*.03),.44);
 // Submerged air still scatters light above. Only exposed history can
 // draw a surface film. Keep the freshly breaking lip and spray separate.
 history.g*=exposure;
 raft*=exposure;
 float drained=max(0.,raft.r-raft.g);
 vec3 f=filmAt(current,transport+shear,.64,.58,.0,.92*paths,blend.y,beachFlow);
 vec3 g=filmAt(current+.09*filmMotion*b,transport,.42,.237,.38,.8*paths,blend.z,beachFlow);
 if(face>.001 && beachFlow<1.){
   f=mix(f,clots,face*(1.-beachFlow));
   g=mix(g,foamAt(.34*faceUV+vec2(-.026,-.048)*t+.026*a).rgb,face*(1.-beachFlow));
 }
 float rim=(1.-smoothstep(.003,.052+(g.r-.28)*.096,column))*(1.-smoothstep(14.,30.,here));
 float impactAir=sat(.6*speedMask+.78*collision+.46*breaking+.29*history.g);
 float contact=swirl*(1.-smoothstep(.009,.064+.22*impactAir,thickness))*(.28+.72*impactAir);
 float collar=(1.-smoothstep(.008,.067+.21*impactAir,edge))*(.08+.73*impactAir);
 float replenished=sat(collision+.74*cap+.41*history.g+smoothstep(.04,.38,-normalSpeed));
 collar*=.14+.86*replenished;
 contact*=mix(1.,.22+.78*replenished,eddy);
 float streaks=foamAt(p*vec2(.71,.34)+slip*.23-drift*.26).g;
 float activeSurf=max(breaking,collision);
 float crestSheet=breaking*(.69+.30*wash);
 float lip=breaking*rolling*smoothstep(.045,.29,pulse.y)*smoothstep(.017,.11,column);
 float fragments=smoothstep(.26,.77,.44*g.g+.34*f.b+.45*streaks);
 float lather=foamAt(p*vec2(.24,.12)-drift*.37+.054*b).g;
 float spill=smoothstep(.18,.83,.57*lather+.26*g.r+.30*fragments);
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
 agitation=mix(agitation,history.g*(.64+.08*rippleEdge)+.43*raft.r+.19*raft.g+.22*solved.y+.043*collision+.064*rippleEdge,pool);
 agitation+=.29*min(1.64,stirred)*(.54+.65*f.g);
 float coverage=clamp(agitation+rim*.38+contact*.44+rings*.83,0.,1.34);
 float island=clamp((f.r-.47)*1.13+(g.r-.53)*1.44+.11*streaks,-.6,.52);
 float network=.69*f.g+.32*g.g+.22*bubbles;
 float cluster=smoothstep(.23,.99,coverage+island);
 // A bright part of the drifting texture cannot create foam on its own.
 float film=smoothstep(.28,.86,coverage*.74+island+.38*network-.12)*smoothstep(.0,.18,coverage);
 float lace=smoothstep(.29,.79,network+.18*island)*smoothstep(.09,.46,coverage);
 float foam=sat(foamAmount*(film*(.61+f.b*.196+bubbles*.21)*cluster+.36*lace+
                   rim*.095+contact*.11+activeSurf*.112));
 // A newly folded seam is continuous for an instant, then drains
 // into moving thin walls around transparent holes as the rafts age.
 float cellular=smoothstep(.21,.73,microFilm.g+.19*(f.g-.5));
 float web=smoothstep(.26,.62,.57*microFilm.g+.32*f.g+.22*bubbles);
 // Surface tension leaves air along shared walls as the film drains.
 // Two scales travel with the water. Keep transparent windows open
 // between them, fading to average coverage below pixel resolution.
 float resolved=1.-smoothstep(.000013,.00025,span2);
 float strands=mix(web,smoothstep(.38,.71,.74*microFilm.g+.36*f.g+.17*g.g),resolved);
 // Fresh air is dense at the advancing fold. Once the raft drains,
 // carry its outline on the two flow paths and open up the cell centres.
 float walls=smoothstep(.32,.68,.62*microFilm.g+.28*f.g+.26*g.g);
 float thinning=smoothstep(.03,.44,drained)*resolved;
 float networkAir=mix(strands,walls*(.41+.59*web),thinning);
 // The two broad advected fields tear a raft into unequal islands.
 // Young foam packs the spaces between cells, old foam survives on
 // their walls. Fade to the original coverage at grazing distances.
 float broad=1.-smoothstep(.00031,.0036,span2);
 float mass=smoothstep(.38,.64,.44*f.r+.39*g.r+.17*microFilm.r);
 float packing=mix(1.,.49+.79*mass+.21*web,broad);
 float etched=raft.g*(.76+.24*cellular)*packing+drained*(.032+1.16*networkAir*packing);
 float foldLine=solved.y*(.15+.42*fragments+.48*cellular)*packing;
 float baseAir=1.-intact*(1.-smoothstep(.025,.31,history.g));
 float patches=max(foam*(.41+.41*cellular)*baseAir,foamAmount*max(etched,foldLine));
 foam=mix(foam,sat(patches),pool);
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
 float relief=pool*dot(2.*raft.ba-raft.rr,sun.xz);
 float shade=sat(.51*drained+.26*coverage*(1.-web)-.75*relief);
 vec3 fill=vec3(.82,.89,.91)*ambient*(.85-.17*shade);
 vec3 ivory=vec3(.92,.91,.84)*direct*vis*max(.0,diffuse+.31*relief)*(.91-.41*shade);
 vec3 white=fill+ivory;
 // A thin sheet turns translucent as air drains between the lamellae.
 float pinholes=smoothstep(.26,.72,f.b*.53+.63*bubbles);
 foam*=.71+.29*pinholes;
 foam=max(foam,sat(foamAmount*lip*(.18+.87*fragments)*(.84+.16*bubbles)));
 foam*=1.-(1.-pool)*(.60-.64*spill)*smoothstep(.035,.59,breaking);
 foam*=1.-faceWindow*(.96-.19*spill);
 white*=.74+.21*bubbles+.098*f.g+.061*g.r;
 // Close to the eye, reveal the transparent cores of draining cells.
 // The mip-filtered web closes to smooth coverage at a distance.
 float detail=(1.-smoothstep(2.,6.,here))*(1.-channel);
 float openCell=smoothstep(.45,.73,microFilm.r)*(1.-web);
 foam*=1.-detail*openCell*(.38+.31*drained);
 white*=1.+.113*rippleEdge+.26*detail*(cellular-.37);
 // Leave clear, draining gaps across the width of each spent roller.
 float torn=(1.-channel)*(1.-collision)*smoothstep(.01,.10,activeSurf+history.g);
 foam*=1.-torn*(.13+.42*(1.-spill))*(1.-.62*fragments);
 foam*=1.-.985*headwater;
 // Clear spring water suppresses sea foam, but newly entrained air
 // still scatters the light for a few moments behind a passing body.
 vec2 trace=p-.16*shear+.021*a+.036*rebound;
 float pixelWidth=max(length(bedX.xy),length(bedY.xy));
 float texelSpan=pixelWidth*foamWidth();
 if(entrained>.003){
   // Filter the smallest air pockets to their screen footprint. Broader
   // folds follow the advected field and the measured current on the bed.
   vec3 beads=foamAt(trace*1.16,clamp(log2(max(1.,texelSpan)),.0,5.)).rgb;
   float fold=smoothstep(.34,.67,.47*f.g+.25*g.r+.28*beads.r);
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
     white+=visible*cell.x*(.19*fill+ivory*(.19+.51*beads.b));
   }
 }
 // Renew whitewater at a loaded face faster than the travelling lip.
 // Behind the obstacle the original transported foam can drift and drain.
 float loaded=max(scatter.w*max(eddy,history.a),trail.w);
 float bow=smoothstep(.001,.012,scatter.z)*smoothstep(.08,.65,loaded)*live*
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
 white+=surge*frayed*(.09*fill+.18*ivory);
 foam=max(foam,min(1.,foamAmount)*sat(edging));
 bow=max(bow,min(1.,foamAmount)*smoothstep(.33,.96,churning)*(.42+.5*web));
 if(bow>.003){
   vec2 along=velocity+shear+.27*turn*dot(velocity,turn);
   vec2 cell=filmBeads(.74*(p+.024*rebound),.095*along,8.*t,4.4*t,.74*pixelWidth,.6*paths,exchange,beachFlow);
   float fine=1.-smoothstep(.004,.013,pixelWidth);
   float clusters=smoothstep(.21,.68,.45*microFilm.g+.4*microFilm.b+.15*f.g);
   float froth=mix((.48+.52*clusters)*(1.-.65*cell.y*fine),1.,cell.x*fine);
   foam=max(foam,bow*froth);
   white+=bow*(.22*fill+(.21+.58*cell.x*fine)*ivory);
 }
 // Foam collects at the high point. As the roller overturns, leave
 // irregular, open cells across the rising face underneath it.
 float spilling=1.-intact;
 if(pulse.x>.035 && waterDepth<1.38 && channel<1. && rolling*spilling>.003){
   float clump=smoothstep(.39,.68,.54*f.r+.28*g.r+.18*microFilm.r+.21*(spill-.5));
   float beads=smoothstep(.18,.69,.36*microFilm.g+.29*f.b+.35*bubbles);
   float crown=crestAir(pulse,waterDepth,clump,beads)*(1.-channel)*rolling*sat(foamAmount);
   float entrain=smoothstep(.035,.105,pulse.x)*smoothstep(.16,.38,pulse.x/max(.04,waterDepth));
   // Fast folds spill in separated tongues. Let neighbouring water
   // stay clear even at the same height and angle to the camera.
   float plunge=smoothstep(.12,.42,pulse.x)*face;
   float tongue=smoothstep(.26,.72,.51*g.r+.33*f.r+.16*fragments);
   float spillDown=face*entrain*smoothstep(.038,.26,pulse.y);
   float fray=smoothstep(.24,.69,.54*clump+.32*g.g+.28*f.g);
   float net=smoothstep(.29,.77,.71*microFilm.g+.35*f.g+.18*bubbles);
   float frothing=spillDown*(.2+.8*fray)*(.07+.23*beads+.86*net)*sat(foamAmount);
   // Keep a broken aerated rim just ahead of the crown. It tracks
   // the travelling face, including where fragments separate laterally.
   float rimAir=entrain*face*smoothstep(.11,.32,pulse.y)*(1.-smoothstep(.34,.76,pulse.y));
   frothing=max(frothing,rimAir*fray*(.24+.76*net)*sat(foamAmount));
   frothing*=mix(1.,.23+.84*tongue,plunge);
   float airFilm=max(frothing,crown*(.84+.16*sat(history.g+activeSurf+.5*speedMask)))*spilling;
   float near=1.-smoothstep(.003,.012,pixelWidth);
   if(near*airFilm>.003){
     // On the solved beach use the same current as the transported foam.
     vec2 offset=.015*microFilm.rg;
     vec2 cell=vec2(0.);
     if(beachFlow<1.)cell=swashBead(.8*(filmUV+offset),1.25*t,.8*pixelWidth);
     if(beachFlow>0.)cell=mix(cell,filmBeads(.8*(p+offset),vec2(0.),0.,1.25*t,.8*pixelWidth,.8*paths,exchange,1.),beachFlow);
     airFilm=mix(airFilm*(1.-.48*near*cell.y),1.,near*cell.x*airFilm);
   }
   foam=max(foam,airFilm);
   white+=airFilm*(.21*fill+.34*ivory);
 }
 // Thin walls outlast the denser clumps in the backwash. Use the
 // transported paths here too, so gaps open along the retreating flow.
 if(beachFlow>0.){
   // Only the impact fills the spaces between the bubbles. Transport
   // the rest with the solved current, parting the film at its thinnest
   // points first. Both patterns use the existing backtraced paths.
   float burst=smoothstep(.14,.83,impact+(.15*mass+.12*web-.135)*broad);
   float filmLoad=history.g*(.83+.34*mass+.21*raft.r);
   float sheetAir=smoothstep(.15,.72,filmLoad);
   float ropes=mix(.68,.04+.96*networkAir,broad);
   float packedAir=max(burst*(.52+.28*cellular+.2*web),sheetAir*(.17+.83*ropes));
   float froth=onSand*sat(foamAmount)*packedAir*smoothstep(.001,.009,waterDepth);
   foam=max(foam,froth);
   white+=froth*(.14*fill+.22*ivory)*(.47+.53*cellular);
   float open=beachFlow*broad*(1.-sat(.63*churning+.63*churn+.68*collision+burst));
   float holes=(1.-mass)*(.89-.57*strands);
   // Keep a transparent window between strands after the initial roll.
   // Broad, saturated tracer concentrations otherwise hide the moving bed.
   float clearFilm=(1.-smoothstep(.036,.136,waterDepth))*sheetAir;
   holes=max(holes,clearFilm*(1.-strands)*(.87-.43*raft.g));
   foam*=1.-open*holes;
   // Measure run-up and return flow in the local bed frame, even on a
   // curved shore. Use the same advected samples as the roller. A new impact
   // takes over as the two sheets meet, without seeding a second rim.
   float returning=open*(1.-channel)*(1.-eddy)*live*sat(foamAmount)*exposure;
   if(returning>.001 && solved.x>.012 && waterDepth<.26){
     float downhill=-dot(velocity,gradient-depthSlope);
     vec2 filmWeb=backwashWeb(solved.x,downhill,pulse.y,waterDepth,vec3(g.g,f.g,microFilm.g));
     float keep=returning*filmWeb.x*smoothstep(.001,.009,column);
     // Perforate wide junctions with the smaller drifting network.
     // Below its resolution retain average coverage to avoid flicker.
     float pores=smoothstep(.09,.54,.62*web+.24*cellular+.14*pinholes);
     float links=filmWeb.y*mix(.78,.19+.81*pores,resolved);
     // Retain the actual stretched rafts between the wider cells. Their
     // premultiplied coverage already follows stretching and rupture.
     float thread=smoothstep(.026,.35,drained)*(.35+.65*networkAir);
     links=max(links,thread);
     foam=mix(foam,max(.16*foam,links*(.84+.16*bubbles)),keep);
     white=mix(white,fill+ivory*1.19+.13*fill*web,keep*links);
   }
   // The collapsing face briefly shades the dense foam at its foot.
   // The elevated skin and the loose beads still receive direct light.
   float foot=onSand*burst*broad*smoothstep(.12,.51,length(localGradient));
   white*=1.+open*(.24*mass-.14)-foot*(.32-.14*cellular);
   // Resolve the same lifted band into opaque bubble walls and thin
   // windows. The lowest links open first as the surface layer drains.
   float turning=smoothstep(.0002,.008,frothHeight)*beachFlow*smoothstep(.008,.24,solved.y);
   float fillAir=sat(.32*cellular+.23*mass+.26*microFilm.r+.19*microFilm.b+.28*raft.g);
   float mound=turning*smoothstep(.12,.72,fillAir+.13*networkAir);
   foam=max(foam,mound*sat(foamAmount)*smoothstep(.002,.012,column));
   foam*=1.-turning*resolved*(1.-mound)*(.81-.71*networkAir);
   // Convert the changing film thickness to a world-space normal. A
   // sheltered cavity shades the froth only, never the transmitted bed.
   float skin=frothHeight*(.54+resolved*(fillAir+.34*web-.37));
   vec3 filmNormal=cross(vec3(dx,dFdx(skin)),vec3(dy,dFdy(skin)));
   filmNormal=normalize(filmNormal.xzy*sign(filmNormal.z)+vec3(0.,1.e-10,0.));
   float sunlight=max(0.,dot(filmNormal,sun));
   float shelter=1.-.39*(1.-fillAir)*(1.-.73*web);
   // The aerated layer intercepts direct light at a fresh jump.
   // Leave the old drifting webs and the transmitted bed alone.
   float cover=smoothstep(.005,.021,frothHeight)*burst*onSand;
   vec3 topLight=ambient*vec3(.74,.82,.85)+direct*vis*(.19+.71*sunlight+.09*web)*(1.-.55*cover);
   white=mix(white,topLight*shelter,turning);
 }
 // Evaluate one set of cells where the rolling lip overlaps the web.
 // The underlying sheet must open through the same holes as the tuft.
 float fringe=0.,density=0.;
 vec3 carried=vec3(0.);
 float afloat=0.;
 // At a low angle the long axis alone blurs even cells that still span
 // many pixels along the crest. Filter by area, limiting anisotropy.
 float area=dx.x*dy.y-dx.y*dy.x;
 float cellPixel=max(.46*pixelWidth,sqrt(abs(area)));
 float nearFilm=1.-smoothstep(.0025,.009,cellPixel);
 if(raft.r>.006 && intact>.01 && nearFilm>0. && column>.0008 && column<.12){
   carried=carriedCells(p);
   float wet=smoothstep(.0008,.004,column)*(1.-smoothstep(.068,.12,column));
   afloat=wet*intact*exposure*smoothstep(.016,.32,carried.z)*nearFilm;
 }
 vec3 caps=white;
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
   // Leave gaps between lobes even under strong inflow. The local
   // discharge supports a thick lip only where the moving film gathers.
   float lobe=smoothstep(.25,.64,.54*clumps+.23*flecks+.23*air);
   fringe=mix(fringe,.24+.64*lobe,density)*(.35+.65*max(lobe,networkAir));
   caps+=(.12+.16*flecks)*fill+.14*ivory;
 }
 // Raise every exposed web, wherever air was actually entrained. The
 // scalar height follows the transported strands even outside a basin.
 // Take derivatives before branching on coverage or pixel footprint.
 float surfaceAir=smoothstep(.025,.22,foam)*smoothstep(.001,.011,thickness);
 // On a spent sheet the air carried per unit area limits the relief
 // above a single film. Leave the rolling fringe and fresh folds raised.
 float airColumn=max(solved.x,history.g)*min(.047,column);
 float tuftHeight=.0012+.0034*web+.0021*mass+.0027*raft.r;
 // Expansion redirects packed coverage into strands. Lower the exposed
 // layer between strands while fresh air can still support the lip.
 float opened=intact*thinning*(1.-networkAir);
 float filmHeight=mix(tuftHeight,min(tuftHeight,.0012+airColumn),intact)*(1.-.65*opened);
 // The returning film sits at the surface. A thinning column reveals the
 // bed through individual windows, without dimming all their walls.
 float bridge=afloat*sat(foamAmount);
 float webHeight=max(max(foam*surfaceAir*filmHeight,fringe*tuftHeight),bridge*(.001+.003*carried.z));
 vec2 dh=vec2(dFdx(webHeight),dFdy(webHeight));
 // Keep centimetre-scale relief after individual caps become subpixel.
 // The directional change in height shades only the white material.
 float shape=broad*max(fringe,surfaceAir);
 vec2 ridgeSlope=vec2(0.);
 if(shape>.002 || bridge>.002){
   ridgeSlope=(dy.yx*dh.x-dx.yx*dh.y)*vec2(1.,-1.)*sign(area)/max(abs(area),1.e-10);
   ridgeSlope*=inversesqrt(1.+2.5*dot(ridgeSlope,ridgeSlope));
   vec3 crestNormal=normalize(vec3(-ridgeSlope.x,1.,-ridgeSlope.y));
   float facing=dot(crestNormal,sun)-sun.y;
   float shade=1.+shape*(.84*facing-.21*dot(ridgeSlope,ridgeSlope));
   white*=shade;
   caps*=shade;
 }
 if(max(bridge,max(fringe,surfaceAir))>.002){
   float supply=smoothstep(.0006,.009,airColumn);
   float tuft=smoothstep(.21,.76,.47*microFilm.r+.31*f.r+.22*bubbles);
   float height=sat(.55*supply+.35*tuft+.35*toe.z+.42*density+.52*bridge);
   float support=.21*tuft+.18*height+(.08*foam-.31*opened)*(1.-bridge);
   float overlap=.14*height+.19*(1.-max(0.,view.y));
   vec2 opacityScale=meanFilm(support,overlap);
   if(nearFilm>.002){
     float stopped=pinnedTip*(1.-smoothstep(.0,.69,inflow))*(1.-smoothstep(.004,.012,column));
     vec4 cell;
     if(bridge>.015){
       cell=bubbleAt(carried.xy,bubbleLod(cellPixel));
       // Retain bright junctions until that group of bubbles ruptures.
       // The baked cap persistence varies per bubble, even on a still frame.
       // Cut openings in the transported coordinates too. Otherwise every
       // separated strand exposes the round footprint of the solver kernel.
       vec2 lace=foamAt(carried.xy,log2(max(1.,5.*cellPixel*foamWidth()))).rg;
       float film=.48*min(.59,carried.z)+.73*(lace.x-.51)+.24*(lace.y-.34);
       float joined=smoothstep(.34,.61,cell.a+film);
       float walls=bridge*smoothstep(-.065,.16,film)*(.10+.90*joined);
       // Fade back to the travelling field when two films lose coherence.
       // Changing material coordinates abruptly at the perimeter pops cells.
       if(bridge<.45){
         vec4 flowCell=surfaceCells(p,paths,exchange,beachFlow,transport,stopped,cellPixel,support);
         cell=mix(flowCell,cell,smoothstep(.015,.45,bridge));
       }
       foam*=1.-bridge;
       fringe=max(fringe,walls);
     }else cell=surfaceCells(p,paths,exchange,beachFlow,transport,stopped,cellPixel,support);
     cell=viewedBubble(cell,view,nearFilm*(.48+.52*height));
     float survive=smoothstep(.14,.54,cell.a+support);
     float walls=bubbleWall(cell);
     vec2 light=cellLight(cell,slope+ridgeSlope,view,.68+.61*height);
     float cover=survive*max(.055+.945*walls,.78*light.y);
     // At a glancing angle more walls overlap along the line of sight.
     float opacity=mix(cover,1.,overlap*survive);
     // A thin sunward rim catches direct light. In deeper aerated water
     // the surrounding walls shade the transparent window between them.
     float sunRim=walls*dot(domeSlope(cell),sun.xz);
     float hollow=height*(1.-walls);
     vec3 crown=fill*(.52+.27*walls+.27*height-.23*hollow)
               +ivory*(.12+1.28*light.x*(1.-.35*hollow)+.46*max(0.,sunRim)+1.84*light.y);
     float capDetail=nearFilm*surfaceAir;
     // Wall coverage blends to the mean before the last highlights fade.
     vec2 wallCover=min(vec2(1.,1.33),vec2(1.25,1.41)*opacity);
     opacityScale=mix(wallCover,opacityScale,smoothstep(.0006,.004,cellPixel));
     white=mix(white,crown,capDetail*(1.-.63*smoothstep(.002,.014,frothHeight)));
     caps=mix(caps,crown,nearFilm);
   }
   foam*=mix(1.,opacityScale.x,surfaceAir);
   fringe*=opacityScale.y;
 }
 water=mix(water,white,foam*smoothstep(.001,.025,thickness));
 water*=1.-(.42-.21*intact)*faceWindow*(1.-.7*foam);
 water*=1.-.38*toe.w*sat(fringe+density);
 // Fade the specular return into the actual wet bed instead of exposing
 // the triangles at the intersection of the two meshes.
 float sheet=smoothstep(.0005,.007+.016*(1.-threads),column);
 sheet=max(sheet,min(1.,toe.z+toe.w));
 water=mix(water,bottom,(1.-sheet)*live*(1.-channel)*(1.-swirl));
 // Let the roller spill in patches where the face actually breaks.
 if((pulse.y>.065 || pool>.0) && column>.005 && waterDepth<.68 && here<21. && foamAmount>0.){
   vec2 foot=breakerFoot(pulse,localGradient,velocity,pool-beachFlow,waterDepth);
   float drive=foot.y*(1.-intact)*(1.-channel)*(1.-smoothstep(11.,21.,here))*smoothstep(.005,.02,column);
   if(drive>.003 && foot.x>-.2 && foot.x<.39){
     float clump=smoothstep(.32,.69,.42*microFilm.r+.36*f.r+.22*g.g);
     float beads=smoothstep(.19,.68,.46*microFilm.g+.4*bubbles+.14*f.g);
     float d=foot.x+.085*(microFilm.r-.51)+.053*(f.r-.51)+.014*(beads-.5);
     float air=rollerAir(d,activeSurf+.15*history.g,clump,beads,pixelWidth);
     float fizz=air*(.36+.39*beads);
     float detail=1.-smoothstep(.004,.013,pixelWidth);
     float shine=0.;
     if(detail>.005 && air>.002){
       float grade=max(.055,length(localGradient));
       vec2 speed=mix(-localGradient*clamp(pulse.y/grade,.0,1.8)/grade,velocity,pool);
       vec2 pos=.72*(p+.012*vec2(microFilm.r,f.r));
       vec2 cell=filmBeads(pos,speed*.144,t*5.,t*2.8,pixelWidth*.72,.65*paths,exchange,beachFlow);
       shine=detail*cell.x;
       fizz=mix(fizz*(1.-.76*detail*cell.y),min(1.,1.7*air),shine);
     }
     drive*=min(1.,foamAmount);
     vec3 froth=fill*(.94+.14*beads)+ivory*(.95+.18*beads+.46*shine);
     water=mix(water,froth,drive*fizz);
   }
 }
 // The fresh bubbles sit on top of the dark contact with the sand.
 water=mix(water,caps,min(1.,fringe)*min(1.,foamAmount));
 // Tiny pockets of air can stay pinned after the main raft drains.
 float reach=live*(1.-fresh)*min(1.,foamAmount)*(1.-smoothstep(.004,.011,pixelWidth));
 if(reach>.001 && (waterDepth<.027 || thickness<.12)){
   vec3 axis=cross(bedX,bedY);
   float grade=length(axis.xy)/max(.000000000001,abs(axis.z));
   float stir=sat(.52*speedMask+.58*collision+.55*solved.y+.63*trail.w+.35*cap);
   float margin=poolMargin(waterDepth,grade,thickness,swirl,stir);
   float trapped=smoothstep(.31,.61,.41*g.r+.36*microFilm.r+.23*f.b+.12*history.g+.08*swirl);
   float pocket=margin*trapped*reach*(1.-.8*toe.z)*mix(1.,.21+.79*replenished,eddy);
   if(pocket>.002){
     // A gentle back-and-forth drift while pinned. On a hit carry the
     // loose strands with the local wake and around the face.
     vec2 flow=velocity+shear;
     flow=mix(flow,turn*dot(flow,turn)+.18*flow,eddy);
     vec2 pinned=p+.004*(microFilm.rg-.5)+.013*stir*rebound;
     float fine=1.-smoothstep(.0013,.0051,pixelWidth);
     vec2 bead=vec2(0.);
     if(fine>.002)bead=filmBeads(1.92*pinned,(.026+.18*stir)*flow,.47*t,.18*t,1.92*pixelWidth,.12*paths,exchange,beachFlow);
     float lace=(.12+.39*stir)*strands*(.46+.54*cellular);
     float specks=mix(.19*cellular,.94*bead.x,fine);
     float froth=pocket*max(specks,lace*(1.-fine*bead.y));
     water=mix(water,white+.37*ivory*bead.x,froth);
   }
 }
 if(excitation>.001){
   vec3 light=radiate(excitation,p,velocity,warp,pixel,foam,fragments);
   water+=light*(1.-reflectance*(.77-.54*foam));
 }
 gl_FragColor=finishWater(water,here);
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

export function ocean(u, compact, world, projection, deposit, swash, renderer) {
  const flashes = flashField(swash)
  const surf = surfContact(swash)
  u.flashUV.value.fromArray(flashes.uv)
  const wavelets = waveletField(renderer, swash, u)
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
  const events = u.events.value
  const params = {
    ...u,
    ...projection,
    currentMap: uniform(swash.currentMap),
    currentBlend: uniform(1),
    surfUV: uniform(new T.Vector4(...surf.uv)),
    surfShift: uniform(new T.Vector2()),
  }
  // A shared edge at the creek and headlands avoids cracks between grids.
  // Skip the dry interior without dropping the far side of any beach.
  const geometry = grid(
    xs,
    zs,
    () => 0,
    (x, z) => z <= 5 || (z <= 19 && x > 1.8 && x < 12.9) || inset(x, z) < 8,
  )
  const vertices = geometry.attributes.position
  // Reuse the flat grid's unused normals for bed slope and elevation.
  // Differentiating clamped depth per triangle produced sawtooth edges
  // where a thin sheet turned on the sand. The offshore spacing varies.
  const bed = geometry.attributes.normal
  geometry.deleteAttribute('normal')
  for (let k = 0; k < vertices.count; k++) bed.setXYZ(k, 0, land(vertices.getX(k), vertices.getZ(k)), 0)
  for (let j = 1; j < zs.length - 1; j++) {
    for (let i = 1; i < xs.length - 1; i++) {
      const k = j * xs.length + i
      bed.setX(k, (bed.getY(k + 1) - bed.getY(k - 1)) / (xs[i + 1] - xs[i - 1]))
      bed.setZ(k, (bed.getY(k + xs.length) - bed.getY(k - xs.length)) / (zs[j + 1] - zs[j - 1]))
    }
  }
  geometry.setAttribute('bedProfile', bed)
  const plane = new T.Mesh(
    geometry,
    new T.ShaderMaterial({
      uniforms: params,
      defines: { ...seaDefines(params), ...(compact ? { MOBILE: 1 } : {}) },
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
  // The signed water atlas spans +/-1 m. Reserve additional room for
  // wakes before testing bounds, including when looking up from below.
  const tiles = tileIndex(
    geometry,
    2.2,
    (b, indices, start, count) => {
      b.min.y = -1.1
      b.max.y = 1.1
      detail.register(b, indices, start, count)
      return b
    },
    supportsTileBatches(renderer) ? plane : null,
    192,
    seaColumn,
  )
  const waterScene = new T.Scene()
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
        volumeGLSL +
        resolveLight +
        `
  varying vec2 coord;
  uniform sampler2D under,depth;
  uniform vec3 sunlight;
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
   gl_FragColor=vec4(storeLight(submergedScene(lit,coord,z)),1.);
  }`,
    }),
  )
  copy.renderOrder = 1
  copy.frustumCulled = false
  waterScene.add(copy, plane)
  swash.spring?.study?.shade(plane.material, copy.material)
  let random = rng(1234)
  const wash = rockSpray(swash, compact)
  const mistDrops = impactSpray(waterScene, params)
  const froth = impactFroth(waterScene, params, swash)
  function rockHit(fan) {
    mistDrops.rock(fan)
    froth.rock(fan)
  }
  const sprayEye = { x: 0, z: 0 }
  const sheets = rockSheets(swash)
  const lips = spillingCrests(waterScene, params, swash, sheets)
  const front = breakingFront(waterScene, swash, params)
  const entry = stoneEntry(waterScene, params, swash)
  const air = diveBubbles(world, params, swash)
  params.clouds = uniform(air.plumes)
  const drifting = streamLife(world, params, swash.spring)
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
      vertexShader: `
      attribute float radius;
      attribute vec4 flight;
      varying vec3 stretch;
      varying float sparkle;
      uniform vec2 size;
      varying float coverage;
      varying vec3 point;
      void main(){
        vec4 eye=viewMatrix*vec4(position,1.);
        vec4 p=projectionMatrix*eye;
        gl_Position=p;
        point=position;
        sparkle=flight.w;
        float projected=size.y*radius*projectionMatrix[1][1]/max(.02,p.w);
        if(projected<=.21){
          gl_PointSize=0.;
          gl_Position=vec4(2.,2.,2.,1.);
          return;
        }
        // Short exposure along the projected trajectory. Drops round
        // out at the apex and stretch again on the way down.
        vec3 v=mat3(viewMatrix)*flight.xyz;
        vec2 motion=v.xy+eye.xy*(v.z/max(.02,p.w));
        float speed=length(motion);
        // Match the fine spray's 5 ms shutter on hard impacts. Keep
        // the old size ceiling and minimum radius for subpixel drops.
        float shutter=mix(.0018,.0025,smoothstep(.55,1.8,speed));
        stretch=vec3(motion/max(.001,speed),min(1.35,shutter*speed/max(radius,.002)));
        gl_PointSize=clamp(projected*(1.+stretch.z),1.65,23.);
        coverage=smoothstep(.21,1.32,projected);
      }`,
      fragmentShader:
        first +
        `
       uniform sampler2D depth;
       uniform vec2 size;
       varying float coverage,sparkle;
       varying vec3 stretch;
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
         float shade=visibility(point,vec3(0.,1.,0.));
         vec3 color=ambient*(.63+.34*r+.31*max(0.,norm.y));
         color+=direct*shade*(.17+.23*r+.46*max(0.,dot(norm,sun))+(3.1-1.2*blur)*pow(max(.0,dot(ray,sun)),15.));
         color+=vec3(.009,.38,.73)*sparkle*(1.-r*.56);
         gl_FragColor=vec4(storeLight(color),coverage*taper*(.62+.21*r)/(1.+.32*stretch.z)*(1.-smoothstep(.74,1.,r)));
       }`,
    }),
  )
  particles.frustumCulled = false
  // Draw spray over the composed water. The composite depth rejects
  // submerged fragments, while the base depth rejects scenery in front.
  particles.renderOrder = 2
  waterScene.add(particles)
  // The build-time material catalogue has no device. Both patch draws
  // reuse materials already in the catalogue.
  const breakers = renderer.breakers
    ? breakerPatches(renderer, waterScene, swash, lips.material, particles.material)
    : null
  let index = 0,
    total = 0
  function impact(x, z, t, amplitude, body) {
    const stone = body?.kind === 'stone'
    let profile
    if (stone) {
      profile = entryProfile(body.vx, body.vy, body.vz, body.depth)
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
    wavelets.disturb(x, z, amplitude)
    const slot = index++ % 7
    events[slot].set(x, z, t, amplitude)
    total++
    const energy = stone ? profile.energy : amplitude
    air.burst(x, y, z, t, energy, body?.vx ?? 0, body?.vz ?? 0, slot, body?.kind === 'foot')
    if (body?.kind !== 'foot') {
      wavelets.wake.aerate(x, z, t, energy, body?.vx ?? 0, body?.vz ?? 0)
      haze.burst(x, y, z, t, 0.81 * energy)
    }
    if (stone) {
      throwSpray(drops, random, x, y, z, t, profile)
    } else {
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
  const emit = (d) => {
    if (drops.length < count - 100) drops.push(d)
  }
  function collapse(x, z, t, power, vx, vz, rise, y) {
    if (y <= land(x, z) + 0.006) return
    const stone = swash.rocks.at(x, z)
    if (stone && stone[0] < y && stone[1] >= y) return
    // A plunging lip throws a forward fringe where the sheet lands.
    // Reuse the impact pool and the same spatial de-duplication as rocks.
    const speed = Math.hypot(vx, vz)
    if (power > 0.56 && speed > 0.18) {
      mistDrops.spill(x, y, z, t, vx, vz, speed, power, rise)
      if (rise > 0.35) haze.burst(x, y, z, t, power)
    }
    swash.bubbles(x, z, 0.5 * power)
    air.burst(x, y, z, t, power, vx, vz)
    wavelets.wake.aerate(x, z, t, power, vx, vz)
    emit({
      x,
      y,
      z,
      t,
      vx,
      vy: 1.38 * power,
      vz,
      r: 0.005,
      natural: true,
    })
  }
  function onBreak(hit) {
    const { x, y, z, t, power, nx, nz, wall } = hit
    mistDrops.burst(hit)
    // The two colliding sheets share the breaking-lip compute budget.
    // Keep the analytic mist and use the lighter folds outside that budget.
    if (!breakers?.collide(hit)) froth.burst(hit)
    sheets.crossing(hit)
    if (power > 0.47) air.burst(x, y, z, t, power * 0.72, nx, nz)
    if (wall) haze.burst(x, y, z, t, power)
    else wavelets.wake.collide(x, z, t, power, nx, nz)
    wavelets.wake.aerate(x, z, t, power, wall ? nx : 0, wall ? nz : 0)
  }
  function step(t, p) {
    const crossing = surf.advance(p, wavelets.crest)
    params.currentBlend.value = swash.currentBlend(t)
    surf.present(params.currentBlend.value)
    params.surfShift.value.set(surf.shift.x, surf.shift.z)
    u.flashBlend.value = flashes.advance(t, u.plankton.value, p)
    u.flashShift.value.set(flashes.shift.x, flashes.shift.z)
    entry.step(t, wavelets.wake)
    mistDrops.begin(t)
    froth.begin(t, p)
    breakers?.begin(t, p)
    wash.step(t, p, emit, onBreak, crossing)
    sheets.step(t, p, emit, rockHit)
    sprayEye.x = p.x
    sprayEye.z = p.z
    lips.step(t, p, collapse, breakers?.release)
    front.step(t, p, emit)
    swash.spring?.study?.step(t, p, impact, emit, wavelets.wake)
    haze.step(t)
    air.step(t, p, wavelets.wake)
    drifting.step(t)
    let n = 0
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
      const y = d.y + d.vy * age - 4.905 * age * age
      const X = d.x + d.vx * age,
        Z = d.z + d.vz * age
      // Returning spray goes to one receiver. Large drops that re-enter
      // moving water add momentum and bubbles, without spawning more spray.
      const stone = swash.rocks.at(X, Z)
      // A falling bead can cross a thin crown in one frame. Test the
      // vertical interval and put the dose on the exposed surface.
      if (stone && age > 0.026 && y <= stone[1] && Math.max(y, d.lastY ?? d.y) >= stone[0]) {
        const hitY = Math.min(stone[1], Math.max(y, d.lastY ?? d.y))
        if (hitY > swash.level(X, Z, t)) {
          swash.contact.splash(X, hitY, Z, d.r)
          continue
        }
      }
      d.lastY = y
      if (age > d.vy / 9.81) {
        const floor = land(X, Z),
          surface = swash.level(X, Z, t)
        if (y <= Math.max(floor, surface)) {
          if (floor > surface) deposit(X, Z, d.r, t)
          else if (d.r > 0.0034 && (!stone || surface > stone[1] || surface < stone[0])) {
            const speed = Math.min(1.55, (9.81 * age - d.vy) * 0.53)
            const strength = Math.min(1.23, (d.impulse ?? d.r) * 93 * speed)
            if (strength > 0.115) {
              wavelets.disturb(X, Z, strength, true)
              swash.bubbles(X, Z, strength)
            }
          }
          continue
        }
      }
      drops[--first] = d
      spray[n * 3] = X
      spray[n * 3 + 1] = y
      spray[n * 3 + 2] = Z
      // A few drops carry a still-flashing population out of the lip.
      // Use the launch site, so crossing the mouth in flight cannot relight it.
      flight[n * 4] = d.vx
      flight[n * 4 + 1] = d.vy - 9.81 * age
      flight[n * 4 + 2] = d.vz
      flight[n * 4 + 3] = sprayLight(d, age, u.plankton.value, swash.spring)
      radii[n++] = d.r
    }
    if (first) {
      for (let j = first; j < drops.length; j++) drops[j - first] = drops[j]
      drops.length -= first
    }
    wavelets.advance(t, p)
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
    wash.reset()
    mistDrops.reset()
    froth.reset()
    sheets.reset()
    lips.reset()
    front.reset()
    breakers?.reset()
    entry.reset()
    haze.reset()
    air.reset()
    drifting.reset()
    random = rng(1234)
    drops.length = 0
    events.forEach((e) => e.set(0, 0, -10, 0))
  }
  return {
    waterScene,
    cull(view) {
      tiles.select(detail.select(view, swash.windowActive && swash.surfOrigin))
      if (detail.mesh.visible && !detail.mesh.parent) waterScene.add(detail.mesh)
      mistDrops.draw(sprayEye, view)
      froth.draw(sprayEye, view)
      front.cull(view)
    },
    wavelets,
    entry,
    air,
    drifting,
    wash,
    sheets,
    lips,
    breakers,
    haze,
    impact,
    step,
    reset,
    get total() {
      return total
    },
  }
}
