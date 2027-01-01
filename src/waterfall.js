import * as T from 'three'
import { brinkFoldGLSL, brinkGLSL, brinkLightGLSL } from './brink.js'
import { reflectionGLSL, waterShelterGLSL } from './reflection.js'
import { sprayLightGLSL } from './spray-light.js'
import { fallsLightGLSL } from './falls-light.js'
import { first } from './atmosphere.js'
import { sheetReliefGLSL } from './foam-relief.js'
import { sheetAirGLSL } from './cascade-froth.js'
import { fallsObstacles } from './cascade-contact.js'
import { cascadeWorker, copyCascade } from './cascade-worker.js'
import { showDrop } from './cascade-packet.js'
import { activeCascade, cascadeFlow, rate, rimLaunch, startRange } from './cascade.js'
import { pool, falls } from './jungle-creek.js'
import { fieldDepthGLSL } from './view-distance.js'
import { columns, cascadeSkin } from './cascade-skin.js'
import { seaDefines, seaMapsGLSL } from './material-arrays.js'
import { cornerGLSL, meshGLSL } from './water-layers.js'

const { min } = Math

const vertex = cornerGLSL + waterShelterGLSL + `
${brinkGLSL}
${brinkFoldGLSL}
uniform float t;
attribute vec4 path;
attribute vec3 flux;
attribute vec3 surfaceAxis;
varying vec3 point,shelter;
varying vec4 sheet;
varying vec4 load;
varying vec3 radial;
varying float fringe;
void main(){
 // Packed curtain indices retain the chart's three corner labels.
 int label=path.y< -2.5?int(-path.y)-3:int(-2.*path.y)-2;
 if(path.y>=0.)label=gl_VertexIndex%3;
 corner=path.y<2.?vec3(equal(ivec3(label),ivec3(0,1,2))):cornerLabel(gl_VertexIndex,${columns});
 point=position;
 // The solver releases at the surveyed datum. Continue the rolling
 // free surface through the unsupported arc, easing back onto the
 // actual trajectory before the first contact. Apply the same head to
 // the rounded cores, so they cannot poke through a low-flow sheet.
 if(path.y>=0. && path.y<2. && path.w<.44){
   // Extend only the backed inlet vertices. The next row still
   // follows the free parcels. Clear the small approaching ripples
   // throughout the blend, then meet the ballistic head.
   if(path.y==0. && path.w<0.){
     point.x=${falls.x}+.128;
     point.y+=.008;
   }
   float run=point.x-${falls.x};
   float blend=1.-smoothstep(.045,.44,path.w);
   point.y+=blend*(brinkLift(run)+.058*run+brinkFold(point.xz,t).x);
 }
 shelter=waterShelter(point);
 sheet=path;
 if(path.y==0. && path.w<0.)sheet.w=${falls.x}-point.x;
 // Decode before interpolation. Thin runoff can now share vertices
 // directly with the curtain, including both ends of a tear.
 bool thin=path.y<0. && path.y>= -2.5;
 if(thin)sheet.y=1.-.78*flux.x;
 load=vec4(flux,thin?1.:0.);
 fringe=step(1.5,flux.y);
 load.y-=2.*fringe;
 radial=surfaceAxis;
 // At fixed chart distance X + Y is constant. The cross-stream
 // tangent (dX/dZ, -dX/dZ, 1) must be perpendicular to the normal
 // even halfway around the bend where the X and Y slopes cancel.
 if(thin || (path.y>=0. && path.y<=1.))radial.z*=radial.y-radial.x;
 gl_Position=projectionMatrix*viewMatrix*vec4(point,1.);
 // The creek has already written its depth. At the overlap its
 // finer ripples can cross this first strip, punching holes in the
 // reflection. Give just the strip precedence over that surface.
 // Keep xy, w and the actual opaque-scene depth test unchanged.
 if(path.y>=0. && path.y<=1. && path.w<.15 && cameraPosition.y>point.y){
   float bias=.09*(1.-smoothstep(.04,.15,path.w));
   float w=gl_Position.w;
   if(w>.15)gl_Position.z+=projectionMatrix[3][2]*bias/(w-bias);
 }
}`

// The curtain is not horizontal. The pool mirror cannot represent a ray
// reflected by this interface. Re-use the current opaque pass instead,
// accepting only a short, coherent on-screen intersection.
const sheetScreenGLSL = fieldDepthGLSL + `
uniform sampler2D under, lightField, extraLight;
uniform vec2 lightPixel,clip;
uniform vec3 sunlight;
const float abovePool=${(falls.y+.12).toFixed(2)};
float fallDepth(float d){return clip.x*clip.y/(clip.y+(clip.x-clip.y)*d);}
vec2 fallScreen(vec3 p){
 vec4 h=projectionMatrix*vec4(p,1.);
 return .5+.5*h.xy/max(.01,h.w);
}
float fallScreenEdge(vec2 st){
 vec2 edge=min(st,1.-st)*size;
 return smoothstep(1.5,4.,min(edge.x,edge.y));
}
// Match all texels that the bilinear radiance fetch can touch. Do not
// smear a nearer leaf, body, or a silhouette through the waterfall.
vec4 fallScene(vec2 st,float expected,float here){
 float edge=fallScreenEdge(st);
 if(edge<=0.)return vec4(0.);
 vec4 d=textureGather(depth,st,0);
 float lo=fallDepth(min(min(d.x,d.y),min(d.z,d.w)));
 float hi=fallDepth(max(max(d.x,d.y),max(d.z,d.w)));
 float tol=.023+.022*expected;
 float error=max(abs(lo-expected),abs(hi-expected));
 float certainty=edge*(1.-smoothstep(.38*tol,tol,error));
 certainty*=smoothstep(.016,.055,lo-here)*(1.-smoothstep(.42*tol,tol,hi-lo));
 if(certainty<=0.)return vec4(0.);
 // Use just the coincident low-resolution lighting texel, never filter
 // it across a depth edge. This applies the same contact/air response as
 // the opaque composite, without another 4- or 9-tap lighting solve.
 vec2 p=(floor(st/lightPixel)+.5)*lightPixel;
 vec4 field=textureLod(lightField,p,0.);
 certainty*=1.-smoothstep(.0022,.010,abs(field.b-fieldDepth(.5*(lo+hi))));
 if(certainty<=0.)return vec4(0.);
 vec4 surface=textureLod(under,st,0.);
 vec3 color=readLight(surface.rgb);
 float lum=dot(color,vec3(.2126,.7152,.0722));
 float share=surface.a>.84?mix(.84,.19,smoothstep(.014,.19,lum)):min(1.,surface.a*1.25);
 float ao=field.r;
 if(surface.a>.84)ao+=.29*ao*(1.-ao)*share;
 vec3 albedo=clamp(color*(.59+2.66*share),vec3(0.),vec3(.88));
 float shadow=textureLod(extraLight,p,0.).r;
 vec3 loss=vec3(ao)*(1.-albedo*.46)*share;
 color*=max(vec3(.065),1.-loss-(1.-share)*shadow*.86);
 vec3 diffuse=mix(vec3(.074,.107,.132),vec3(.109,.086,.066),sat((sunlight.r-sunlight.b)*.89-.26));
 vec3 scatter=diffuse*(1.-.938*darkness)*field.a+sunlight*field.g*field.g*.218;
 return vec4(color*(1.-field.a)+scatter,certainty);
}
// A smooth film offsets the image. A folded one has a second, tilted
// interface, so the light leaving the film also changes direction.
// Apply that additional bend only across the gap to the nearby wall.
vec4 fallTransmission(vec3 point,vec3 eye,vec3 n,vec3 p,float mass,
                      float cosine,float ct,float bed,float here,float air,float focus,vec3 wedge){
 float clear=(1.-smoothstep(.12,.50,air))*smoothstep(.19,.43,cosine);
 clear*=smoothstep(.055,.25,mass);
 if(clear<=0. || bed>=clip.y*.98 || bed-here<.025)return vec4(0.);
 vec3 inside=refract(-eye,n,.75);
 float thickness=min(.006+.027*mass,(bed-here)*ct);
 vec3 offset=thickness*(inside/max(.5,ct)+eye/max(.19,cosine));
 float gap=max(0.,bed-here-thickness/ct);
 if(dot(wedge,wedge)>.000001 && gap<1.){
   vec3 through=refract(inside,normalize(n+wedge),1./.75);
   // Suppress internal reflection and rays diverging from the visible
   // receiver. Retain the ordinary surface reflection on those folds.
   float onward=dot(through,-eye);
   float reach=gap*(1.-smoothstep(.28,1.,gap))*smoothstep(.61,.97,onward);
   offset+=reach*(through/max(.6,onward)+eye);
 }
 // The projected endpoint is at the actual opaque receiver depth,
 // not an arbitrary screen offset increasing with camera distance.
 vec3 target=p*(bed/here)+(viewMatrix*vec4(offset,0.)).xyz;
 if(cameraPosition.y+(point.y-cameraPosition.y)*(bed/here)+offset.y<=abovePool)return vec4(0.);
 vec2 origin=gl_FragCoord.xy/size;
 vec2 pixels=(fallScreen(target)-origin)*size;
 float span=length(pixels);
 clear*=max(smoothstep(.36,1.45,span),smoothstep(.03,.33,abs(focus)));
 if(clear<=0.)return vec4(0.);
 // Softly limit the footprint as a fraction of the field of view.
 // Use the depth at the displaced point for one correction on sloped
 // receivers. A depth discontinuity must still fail the gather below.
 float limit=.017*min(size.x,size.y);
 vec2 shift=pixels*inversesqrt(1.+span*span/(limit*limit))/size;
 vec2 st=origin+shift;
 if(span>1. && fallScreenEdge(st)>0.){
   float observed=fallDepth(textureLod(depth,st,0.).r);
   float dz=clamp(observed+target.z,-.036,.036);
   st-=shift*(dz/bed);
   target.z-=dz;
 }
 vec4 result=fallScene(st,-target.z,here);
 // Only modulate the nearby receiver seen through this fold.
 result.rgb*=1.+focus;
 result.a*=.84*clear;
 return result;
}
// A bounded local ray trace only for reflected directions moving away
// from the eye. Cross the observed opaque depth, refine once and accept
// only a consistent hit above the pool. No hit means the existing sky
// and directional canopy remain the physically plausible fallback.
vec4 fallReflection(vec3 point,vec3 ray,vec3 p,float here,float bed){
 vec3 dir=(viewMatrix*vec4(ray,0.)).xyz;
 if(dir.z>=-.035)return vec4(0.);
 float previous=0.,gap=bed-here;
 if(gap<.018)return vec4(0.);
 for(int i=0;i<4;i++){
   float travel=(i==0?.10:i==1?.25:i==2?.52:1.02);
   vec3 q=p+dir*travel;
   vec2 st=fallScreen(q);
   if(-q.z<=.01 || fallScreenEdge(st)<=0.)return vec4(0.);
   float z=fallDepth(textureLod(depth,st,0.).r);
   float next=z+q.z;
   if(next<=0.){
     float hit=mix(previous,travel,gap/max(.00001,gap-next));
     q=p+dir*hit;
     if(point.y+ray.y*hit<=abovePool || hit<.045)return vec4(0.);
     vec4 sampleColor=fallScene(fallScreen(q),-q.z,here);
     sampleColor.a*=1.-smoothstep(.63,1.02,hit);
     return sampleColor;
   }
   previous=travel;
   gap=next;
 }
 return vec4(0.);
}
`

const fragment = meshGLSL + first + reflectionGLSL + sprayLightGLSL + seaMapsGLSL + sheetReliefGLSL + sheetAirGLSL + `
${brinkGLSL}
${brinkFoldGLSL}
${brinkLightGLSL}
uniform sampler2D depth;
uniform vec2 size;
uniform float foamAmount;
uniform bool particleEffects;
uniform vec4 fallSpray[3];
varying vec3 point,shelter;
varying vec4 sheet;
varying vec4 load;
varying vec3 radial;
varying float fringe;
${sheetScreenGLSL}
${fallsLightGLSL}
void main(){
 float ink=meshLine();
 bool attached=sheet.y< -2.5;
 bool drop=sheet.y>3.5;
 bool splash=sheet.y>=2.;
 bool jet=sheet.y>1.25 && !splash;
 float opaqueDepth=textureLod(depth,gl_FragCoord.xy/size,0.).r;
 bool visible=(!splash || particleEffects) && gl_FragCoord.z<=opaqueDepth;
 if(sheet.y>=0. && sheet.y<=1. && sheet.w<.20)
   visible=visible && 1./gl_FragCoord.w<=fallDepth(opaqueDepth);
 if(!showSurface){
   if(!visible)discard;
   gl_FragColor=wireOnly(ink);
   return;
 }
 bool curtain=!splash && !attached;
 // Both sides of a weld use the same downstream distance. Translate
 // after interpolation so the size of a bubble survives a confluence.
 // A detached ligament or drop travels with its own launch identity.
 vec2 st=vec2(sheet.z,splash?-1.35*sheet.w:sheet.w-(attached?.72:2.42)*t);
 vec4 slopes=chopAt(st*(curtain?vec2(1.28,.59):attached?vec2(1.36,.67):vec2(1.87,.55)))-.5;
 vec2 fold=slopes.rg;
 vec2 poresUV=splash?st*vec2(2.74,.89)+.069*fold:mat2(1.42,.86,-.86,1.42)*st;
 vec4 pores=foamAt(poresUV);
 // Stretch ripples along the fall. Two independent, filtered scales
 // resolve the broken highlights between the slower, heavier folds.
 vec4 riffle=chopAt(vec2(3.68*st.x,1.03*st.y)-vec2(0.,.36*t))-.5;
 float crest=smoothstep(-.09,.29,slopes.b+.54*fold.y+.64*riffle.r);
 float lace=smoothstep(.41,.69,pores.a+.32*riffle.g+.24*slopes.a);
 // In free fall the thin film stretches along the flow. Resolve long
 // moving ridges with clear intervals between them. Keep the rounded
 // impact pockets on their own, unstretched chart below.
 // Corrugations travel down the water. The larger folds steer several
 // millimetre-scale threads together. Filter in the undistorted chart
 // before a steep bend or foreshortening can turn them into dashes.
 vec2 ribs=vec2(5.6*st.x+.055*fold.x,.53*st.y+.029*fold.y);
 vec4 fine=foamAt(curtain?ribs:st*vec2(5.6,2.17)+vec2(.13,.81*t));
 float meander=.0053*sin(38.*st.x+16.1*st.y)+.0042*sin(65.*st.x-28.7*st.y);
 float offsetZ=st.x+meander+.009*fold.x+.006*riffle.g;
 vec2 phase=vec2(222.,483.)*offsetZ+vec2(1.7,-2.5)*sin(16.3*st.y+33.*st.x)+3.3*slopes.ba;
 vec2 rippleFilter=1.-smoothstep(vec2(1.1),vec2(4.4),fwidth(phase));
 vec2 rolls=sin(phase)*rippleFilter;
 float flute=rolls.x+.58*rolls.y;
 float fleck=smoothstep(.38,.74,fine.a+.27*riffle.b);
 float vein=smoothstep(.095,.36,.78*riffle.b+.52*slopes.r+.26*(fine.r-.5));
 float rim=smoothstep(.57,1.,abs(sheet.x));
 float stretch=smoothstep(.12,1.,sheet.y);
 float rib=smoothstep(.48,.94,fine.g+.47*(fine.r-.5)+.25*fold.x);
 float draw=curtain?stretch*(1.-smoothstep(.08,.47,load.z)):0.;
 float thread=smoothstep(.18,.84,pores.g+.28*pores.b+.24*fold.x);
 float ridge=splash?smoothstep(-.14,.14,slopes.b+.68*(pores.r-.5)):smoothstep(-.27,.27,slopes.b+.34*fold.x);
 // The interpolated volume controls transmission across the sheet.
 // Free spray carries the thickness of its own cross-section.
 float mass=sat(load.x*(splash?.63+.54*ridge+.19*thread:1.));
 float fray=smoothstep(.06,.45,mass+.36*thread-.31*rim);
 float cover=1.;
 float airFill=0.;
 vec3 dx=dFdx(point),dy=dFdy(point);
 vec3 face=cross(dx,dy);
 vec3 normal=face/max(length(face),1.e-10);
 vec3 axis=radial/max(1.e-7,length(radial));
 vec3 eye=normalize(cameraPosition-point);
 // The low ranks of the drainage field are rounded hollows. Invert
 // them for billows. Let slower shelf water roll under the falling
 // sheet, weighting the two sizes by the actual supporting slope.
 vec2 shelf=vec2(sheet.z,sheet.w-(attached?.51:1.28)*t);
 vec2 patchUV=mat2(2.63,-1.17,1.17,2.63)*shelf;
 vec2 px=dFdx(patchUV),py=dFdy(patchUV);
 float mound=.5;
 if(!splash && visible && load.z*foamAmount>.001){
   float lod=log2(max(1.,foamWidth()*max(length(px),length(py))));
   float tuft=foamAt(patchUV,lod).a;
   mound=1.-smoothstep(.25,.76,mix(pores.a,tuft,.31+.35*abs(axis.y)));
   thread=mound;
 }
 vec2 side=vec2(dFdx(sheet.x),dFdy(sheet.x));
 vec3 ax=dFdx(axis),ay=dFdy(axis);
 vec3 n=normal;
 vec3 wedge=vec3(0.);
 if(jet){
   // The far side of the same cross-section must not blend a second
   // time. Leave clear gaps when a thin tongue starts to neck down.
   visible=visible && dot(axis,eye)>0.;
   vec3 ripple=vec3(.57*riffle.r,.64*slopes.a+.15*rolls.y,.45*fold.x+.25*flute);
   n=normalize(axis+ripple-axis*dot(ripple,axis));
   // Approximate a rounded cross section. The two sides bend toward
   // the centre instead of translating the same image across a tube.
   wedge=.56*(eye-n*dot(eye,n))+.25*ripple;
   float facing=sat(dot(axis,eye));
   cover=smoothstep(.025,.44,mass)*(.74+.26*fleck)*smoothstep(.02,.43,facing);
   if(sheet.y>1.625){
     // Integrate the loose volume's chord. The wide support of a
     // subpixel tip should never reveal the ring that contains it.
     cover*=.74*smoothstep(.04,.72,facing*facing-sheet.x*sheet.x);
   }
   airFill=sheetAir(mass,load.z,thread,foamAmount).y;
 }else if(!splash){
   // Keep one continuous reflection across the sheet. The lateral
   // and downstream coordinates are shared through every confluence.
   n=dot(axis,axis)>.5?axis:normal;
   vec3 across=vec3(0.,0.,1.);
   across-=n*dot(across,n);
   across/=max(1.e-10,length(across));
   vec3 along=cross(n,across);
   if(attached){
     // The shared normal already contains the film's broad crest.
     // Soften the last wet sample without lighting each groove's rim.
     n=normalize(n+across*(.19*fold.x)+along*(.16*fold.y));
     airFill=sheetAir(sat(load.x),load.z,thread,foamAmount).y*smoothstep(.02,.27,load.x);
     cover=smoothstep(0.,.30,load.x)*(.94-.81*rim);
   }else{
     // Bend the margins only at a real tear. Dampen the fine normal
     // perturbation where aerated water obscures the interface.
     float shear=sat(.36*load.y+stretch*(.36+.32*load.y)+.28*rim);
     float curl=sheet.x*rim*(.04+.11*ridge)*stretch;
     vec2 slope=(slopes.ba+.68*fold+.59*riffle.ba)*vec2(1.46,1.13)*(.69+.83*shear)*(1.-.45*load.z);
     // A transverse fold turns its reflection along a narrow strand.
     float fluting=(.26+.74*draw)*(1.-.72*load.z);
     slope.x+=fluting*(.65*flute+.25*(fine.r-.5)+.18*(rib-.5));
     slope.y+=fluting*.11*rolls.y;
     n=normalize(n+across*(slope.x+curl)+along*slope.y);
     // Water rolls past the rock before it stretches into narrow jets.
     // Continue the upstream facets into the first falling folds.
     if(sheet.w<.24 && load.w<.5){
       float run=point.x-${falls.x};
       float grade=.058+.002268/square(.108+abs(run));
       vec2 foldSlope=brinkFold(point.xz,t).yz;
       vec3 crestAxis=normalize(axis-vec3(grade+foldSlope.x,0.,foldSlope.y));
       n=normalize(mix(n,crestAxis,.84*(1.-smoothstep(.0,.24,sheet.w))));
     }
     wedge=fluting*(across*(.18*flute+.13*riffle.x)+along*.11*fold.y);
     // Several layers of entrained air scatter together at an impact.
     // The last, isolated bubbles drain with the parcel's own tracer.
     vec2 air=sheetAir(mass,load.z,thread,foamAmount);
     airFill=air.y;
     // A continuous core survives texture variation. Taper only the
     // sparse necks and open banks as their volume falls away.
     cover=mix(1.,fray,max(stretch*(1.-mass),rim)*(1.-air.x));
     // Coverage also attenuates reflections and trapped air. A receding
     // tip should transmit the background before its last quad disappears.
     cover*=mix(smoothstep(.035,.58,mass),smoothstep(.01,.32,load.x)*(1.-.53*rim),load.w);
     // A real cut can run across the middle of an otherwise full
     // bank. Thin its last cell from the inside, including the ends.
     cover*=1.-smoothstep(.14+.30*lace,.93,fringe);
     // When two paths diverge the last few triangles can turn
     // edge-on or run straight into a receiver. Fade the stretched
     // connection and let the free, rounded volumes carry the flow.
     float aligned=abs(dot(normal,axis));
     cover*=.24+.76*smoothstep(.05,.53,aligned);
     cover*=smoothstep(.0,.019,fallDepth(opaqueDepth)-1./gl_FragCoord.w);
     // Thin areas between moving ribs open first. The same load in
     // a compressed, aerated impact stays connected.
     float neck=draw*(1.-smoothstep(.19,.86,mass));
     cover*=1.-neck*(.83-.62*rib-.18*fleck);
     if(sheet.w<.21 && load.w<.5){
       float issue=(1.-smoothstep(.025,.21,sheet.w))*(1.-.74*rim);
       cover=mix(cover,1.,issue*smoothstep(.04,.36,mass));
       cover*=inletWeight(point.x-${falls.x});
     }
   }
 }else{
   // Resolve a closed neck or bead once. Lighting with the swept
   // normals keeps a narrow reflection turning around its axis.
   visible=visible && dot(axis,eye)>0.;
   n=axis;
   // Integrate a fading chord across the silhouette. Angular spread
   // widens the edge filter as a bead shrinks to a few pixels.
   float chord=sat(dot(axis,eye));
   float footprint=min(1.,length(ax)+length(ay));
   cover=drop?sat(load.x*5.):smoothstep(.015,.38,load.x);
   cover*=smoothstep(.01,.32+.43*footprint,chord);
   airFill=sheetAir(mass,load.z,drop?.5:thread,foamAmount).y*chord;
 }
 if(dot(n,eye)<0.){n=-n;wedge=-wedge;}
 // An isolated trace of air in a moving runnel still transmits
 // the stone behind it. Dense collisions build a scattering bank.
 if(!splash)airFill*=smoothstep(.038,.31,load.z)*mix(.42,1.,smoothstep(.06,.44,mass));
 visible=visible && cover>=.025 && dot(face,face)>1.e-20;
 vec2 impact=impactFoam(airFill,mass,load.z,mound);
 float bankDepth=splash?0.:impact.y;
 if(!splash)airFill=impact.x;
 if(curtain){
   // The projecting folds gather a longer path through the entrained
   // bubbles. Only a real tracer can turn one white.
   float overlap=mass*(jet?.68:.42)*(.42+.58*mound)*smoothstep(.17,.43,load.z);
   airFill+=airFill*(1.-airFill)*overlap;
 }
 // Lift the light-facing side of each centimetre-scale mound, including
 // in canopy shade. Limit the slope at silhouettes and thin contacts.
 float rise=.014*mound;
 vec3 gradient=cross(dy,normal)*dFdx(rise)+cross(normal,dx)*dFdy(rise);
 gradient/=max(1.e-10,length(face));
 vec3 crown=normalize(n-bankDepth*gradient*inversesqrt(1.+dot(gradient,gradient)));
 float openSky=skyAccess(shelter,vec2(0.));
 float lit=visible?visibility(point,n,openSky):0.;
 // Project sunlight through the actual animated facets onto a nearby
 // film receiver. The ratio of differential areas is unity for parallel
 // rays. Only the bright, clear part of a close fold can focus light.
 vec3 sunRay=refract(-sun,dot(n,sun)>0.?n:-n,.75);
 // Estimate the supporting plane from the local depth gap. Track ray
 // separation on that plane, cancelling motion parallel to the beam.
 // A distant background is not a target for this short-range focus.
 float gapToWall=max(0.,fallDepth(opaqueDepth)-1./gl_FragCoord.w);
 float acrossSun=max(.66,abs(dot(n,sunRay)));
 float travel=min(.082,gapToWall*abs(dot(normal,eye)))/acrossSun;
 vec3 landingX=dx+travel*dFdx(sunRay);
 vec3 landingY=dy+travel*dFdy(sunRay);
 float beamSlope=dot(normal,sunRay);
 float projectBeam=beamSlope/max(.16,beamSlope*beamSlope);
 landingX-=sunRay*(dot(landingX,normal)*projectBeam);
 landingY-=sunRay*(dot(landingY,normal)*projectBeam);
 float area=length(face);
 float gain=area/max(1.e-11,length(cross(landingX,landingY)));
 float concentration=clamp(gain-1.,-.60,1.65)*lit*sat(direct.g)*abs(dot(n,sun))*(1.-airFill);
 concentration*=smoothstep(.4,.7,abs(beamSlope))*(1.-smoothstep(.24,.84,length(ax)+length(ay)));
 // Blend fixed bubble sizes, never varying the UV scale across a bank.
 // Each tap filters its own footprint before the fragment can discard.
 float group=bubbleGroup(bankDepth,airFill,mound);
 vec3 caps=sheetRelief(point,splash?st:1.18*st,airFill,visible,lit);
 vec3 broad=sheetRelief(point,.54*st,airFill,visible && group>.002,lit);
 caps=mix(caps,broad,group);
 if(!visible)discard;
 vec3 ray=reflect(-eye,n);
 // Both sides of a free sheet reflect. The thin film against stone
 // has only one air interface. Use the transmitted angle for path length.
 float ct,cosine=sat(dot(n,eye));
 float fres=waterFresnel(cosine,ct);
 if(!attached)fres=2.*fres/(1.+fres);
 // Integrate narrow glints across a pixel as the neck turns or a bead
 // shrinks. A wider lobe returns less light at its centre.
 float spread=dot(ax,ax)+dot(ay,ay)+(curtain?.12*dot(side,side):0.);
 // At grazing angles waves conceal each other's crests. Account for
 // this loss before the sky or sunlight can trace a solid silhouette.
 float rough=.048+.11*load.y+.16*airFill+.34*min(.5,sqrt(spread));
 float masking=2.*cosine/(cosine+sqrt(mix(rough*rough,1.,cosine*cosine)));
 fres*=masking;
 // A completely occluded direct beam carries no glint. Preserve
 // the same lobe for every partially lit sample.
 float glint=0.;
 if(lit>0.){
   float power=mix(drop?390.:attached?310.:228.,72.,airFill);
   float sharp=1./(1.+power*.14*min(.24,spread));
   glint=lit*masking*(drop?sharp:sqrt(sharp))*pow(sat(dot(ray,sun)),power*sharp);
 }
 vec3 beam=direct*lit;
 vec3 fill=ambient*sprayFill(shelter,vec3(0.,1.,0.));
 // The same directional sky probe bounds diffuse light reflected
 // from the surroundings. Look down to subdued wet rock, up to the
 // foliage; neither horizon nor canopy is a constant bright colour.
 float reflectedOpening=skyAccess(shelter,ray.xz);
 float canopy=smoothstep(-.65,.40,ray.y);
 vec3 bank=fill*mix(vec3(.22,.23,.205),vec3(.17,.23,.145),canopy)*(.68+.32*reflectedOpening);
 float window=reflectedOpening*smoothstep(.0,.46,ray.y);
 // A downward ray or closed canopy has exactly zero sky weight.
 // skyColor samples explicit LODs, so the conditional needs no
 // implicit screen-space derivatives across the reflection boundary.
 vec3 reflected=bank;
 if(window>0.)reflected=mix(bank,skyColor(ray,0.),window);
 vec3 skyFill=mix(fill,ambient,.6)*vec3(3.35,3.44,3.52);
 // Resolve a single moving highlight across the turning shoulder.
 // A rounded stream sweeps both a high and a low angle within a
 // pixel. Keep the centre clear, even in front of a bright source.
 float roll=jet?1.:curtain?.32+.68*stretch:0.;
 float silhouette=1.-smoothstep(.32,.89,cosine);
 float sideLight=smoothstep(-.38,.63,ray.y)*(.41+.59*reflectedOpening);
 float shoulder=1.-smoothstep(.025,.17+.13*rough,abs(cosine-.53-.11*rolls.y));
 float ridgeLight=smoothstep(.42,1.15,abs(flute)+.29*vein);
 float gather=.38+.39*crest+.24*lace+.39*fleck;
 float facet=roll*(.074+.13*crest+.11*lace+.50*shoulder+.51*ridgeLight);
 float shine=sat(facet*gather*(.10+.72*sideLight+.24*silhouette))*(1.-airFill);
 vec3 source=mix(fill*.67,skyFill,.27+.73*sideLight);
 // The opaque scene lacks the moving water reflected in a clear
 // strand. Use the same finite, strike-driven sources as the wet rock.
 // A downward facet can see the bright pool through a dark canopy.
 if(!splash && airFill<.67 && foamAmount>0.){
   float width=rough*rough;
   float upper=reflectedFall(point,ray,width,fallSpray[0],fallSpray[1]);
   float lower=reflectedFall(point,ray,width,fallSpray[1],fallSpray[2]);
   float reflectedFoam=max(upper,lower)*sat(foamAmount)*(1.-airFill);
   vec3 whitewater=ambient*(1.31+.77*openSky)+beam*.36;
   reflected=mix(reflected,whitewater,reflectedFoam);
   source=mix(source,whitewater,reflectedFoam);
   shine+=reflectedFoam*(1.-shine)*roll*(.11+.25*fleck);
   // Beside the plunge the whole underside of a thread sees foam.
   // Let it brighten through the final few centimetres, where a
   // narrow reflected ray would otherwise draw a dark tip on white.
   vec3 poolGap=point-fallSpray[2].xyz;
   float foot=jet?fallSpray[2].w*sat(foamAmount)*(1.-smoothstep(.01,.12,poolGap.y)):0.;
   foot*=1.-smoothstep(.16,.53,dot(poolGap.xz,poolGap.xz));
   source=mix(source,whitewater*1.38,foot);
   reflected=mix(reflected,whitewater,foot);
   shine+=foot*(1.-shine)*(.33+.39*fleck);
 }
 float added=shine*(1.-fres);
 reflected=mix(reflected,source,added/max(.001,fres+added));
 fres+=added;
 // Trace the actual surroundings on coherent sloping rock films
 // as well as the clear sheet. Thin spray keeps the sky probe.
 float here=1./gl_FragCoord.w,bed=here;
 bool local=(curtain || attached) && point.y>abovePool &&
            airFill<.5 && mass>.055 && cover>.13 && here<12.;
 vec3 viewPoint=vec3(0.);
 if(local){
   viewPoint=(viewMatrix*vec4(point,1.)).xyz;
   bed=fallDepth(opaqueDepth);
   float confidence=(1.-smoothstep(.16,.32,rough))*(1.-smoothstep(.12,.5,airFill));
   if(confidence*fres*cover>.028 && cosine>.12 && (!jet || rough<.16)){
     vec4 real=fallReflection(point,ray,viewPoint,here,bed);
     reflected=mix(reflected,real.rgb,confidence*real.a*(1.-.72*shine));
   }
 }
 float back=pow(sat(dot(-eye,sun)),4.);
 // Centimetres of clear water have little intrinsic colour. A thick
 // fold gathers diffuse light from both sides and catches backlighting.
 vec3 film=mix(ambient*sprayFill(shelter,n),fill,.33)*vec3(.68,.76,.69);
 film+=beam*back*(1.-.64*mass)*.19;
 float density=(.026+mass*(.046+.098*ridge))/ct;
 // The clear, thin sheets have weak extinction. Concentrate the
 // body scattering in the thicker folds, not in low-volume tails.
 // Rational Beer-Lambert approximation retains the far-side rock.
 if(curtain){
   float tau=(.002+mass*(.008+.011*ridge))/ct;
   density=tau/(1.+tau);
 }
 if(attached){
   float tau=(.001+.008*load.x)/ct;
   density=tau/(1.+tau);
 }else if(splash){
   // Approximate the path through the curved bead with its local sphere.
   // A low, inverted sliver of canopy light comes through the far side.
   vec3 inside=refract(-eye,n,.75);
   vec3 exitAxis=n-2.*dot(n,inside)*inside;
   vec3 through=refract(inside,-exitAxis,1./.75);
   float gap=skyAccess(shelter,through.xz)*smoothstep(.0,.39,through.y);
   // The unlit part transmits the actual background, especially
   // over a bright plunge. The lower lens gathers the inverted sky.
   float focus=gap*smoothstep(.08,.54,cosine);
   film=mix(fill,skyFill,.38+.62*focus);
   film+=beam*pow(sat(dot(through,sun)),30.);
   density=.014+.47*focus;
   // An unresolved glint spans both shoulders. Retain its energy
   // without a dark, opaque polygon over the pool.
   float flash=smoothstep(.12,.66,ray.y)*(.24+.76*reflectedOpening);
   reflected=mix(reflected,skyFill,flash);
   fres*=.23+.77*flash;
 }
 // Multiple scattering gives the frothy portions a softly lit core.
 // Distinguish the broad sky opening from a direct patch of sunlight.
 float incident=abs(dot(crown,sun));
 float shadow=1.-.24*mass*stretch*(1.-bankDepth);
 vec2 backing=sheetBacking(airFill,caps.x,mass);
 float cushion=bankDepth*(.065+.43*mound+.29*(crown.y-n.y));
 vec3 skylight=mix(fill,vec3(dot(fill,vec3(.21,.72,.07))),.26*backing.x+.44*bankDepth);
 skylight*=1.+cushion;
 vec3 white=(skylight*(.88+.18*backing.x)+beam*(.065+.58*incident+.14*back))*caps.y*shadow+beam*caps.z;
 // Deep froth receives light through neighbouring bubbles as well
 // as the local surface. Hung drops keep their own tighter lighting.
 if(curtain){
   float foldLight=.12+.23*crest+.18*lace+.29*fleck+.18*ridgeLight;
   white*=1.14+.32*fleck+(.39+.79*foldLight)*airFill;
   white+=skyFill*bankDepth*(.025+.24*foldLight+.17*vein);
 }else if(splash){
   // Narrow, aerated necks are lit from all sides.
   white=mix(white,skyFill,.46+.21*airFill);
 }
 float bubbles=mix(backing.y,airFill,.74*bankDepth);
 // Fine windows across a tumbling lip, with a continuous white
 // backing only where several depths of bubbles overlap.
 if(curtain){
   // A sheet turning over a rock stretches the pockets into tails.
   // Leave clean slots between the fast strands even in whitewater.
   float braid=.39*fleck+.23*ridgeLight+.38*lace;
   bubbles*=mix(.39+.61*braid,1.,.82*bankDepth*(1.-.62*stretch));
 }
 // Composite each contribution once. The uncovered fraction transmits
 // the actual lit rock or pool behind the sheet at this exact pixel.
 float sunCover=(1.-bubbles)*glint;
 float specular=(1.-bubbles-sunCover)*fres;
 float body=(1.-bubbles-sunCover-specular)*density;
 float alpha=bubbles+sunCover+specular+body;
 vec3 color=(white*bubbles+film*body+reflected*specular+direct*sunCover)/max(.001,alpha);
 vec3 encoded=storeLight(mist(color,point));
 // Alpha remains the physical interface plus the chosen fraction of
 // transmitted light. Blend the captured colour in the same encoding
 // as the compositor, never draw the background as an opaque rectangle.
 if(local && alpha<.90){
   float nearRock=1.-smoothstep(.075,.24,bed-here);
   vec4 behind=fallTransmission(point,eye,n,viewPoint,mass,cosine,ct,bed,here,airFill,concentration*nearRock,wedge);
   float w=(1.-alpha)*behind.a;
   if(w>0.){
     encoded=(alpha*encoded+w*storeLight(behind.rgb))/max(.001,alpha+w);
     alpha+=w;
   }
 }
 if(curtain && !jet && load.w<.5 && sheet.w<.21){
   vec4 joint=brinkLight(point,eye,shelter);
   float k=(1.-smoothstep(.038,.18,sheet.w))*(1.-.68*rim);
   float opacity=mix(alpha,joint.a,k);
   encoded=mix(alpha*encoded,joint.a*storeLight(mist(joint.rgb,point)),k)/max(opacity,.0001);
   alpha=opacity;
 }
 gl_FragColor=vec4(meshTint(encoded,ink),cover*alpha);
}`

export function waterfall(scene, params, flow) {
  const { geometry, update } = cascadeSkin()
  const material = new T.ShaderMaterial({
    defines: seaDefines(params),
    uniforms: params,
    vertexShader: vertex,
    fragmentShader: fragment,
    side: T.DoubleSide,
    transparent: true,
    depthWrite: false,
  })
  material.forceSinglePass = true
  const mesh = new T.Mesh(geometry, material)
  mesh.name = 'Spring waterfall'
  mesh.renderOrder = 1
  scene.add(mesh)

  // Delay only the draw mesh until the current shoulder camera is known.
  // Most frames fit the original curtain. Only extend the draw bound
  // when a rim knot flies clear. Keep the per-view cull tight on the
  // other side, where one distant knot must not wake the entire fall.
  const bounds = geometry.boundingSphere.clone()
  const { center, radius } = bounds
  const jitter = .15, bead = .02 // full rim radius at maximum stretch
  bounds.radius += jitter
  const rim = {}, extra = []
  let count = 0
  function fit(t, sample, enabled) {
    count = 0
    let far = 0
    // The fixed tick's mask includes every possible fractional draw.
    // No second collision pass or scan of the generated mesh is needed.
    if (enabled) for (const c of sample.crowns) {
      const age = t - c.t
      if (!c.knots || age <= 0 || age * 4.905 >= c.lift) continue
      for (let bit = 1; bit <= c.knots; bit *= 2) if (c.knots & bit) {
        rimLaunch(c, bit, rim)
        const x = c.x + age * rim.vx, y = c.y + age * (rim.vy - 4.905 * age), z = c.z + age * rim.vz
        if (y <= c.y) continue
        const d2 = (x - center.x) ** 2 + (y - center.y) ** 2 + (z - center.z) ** 2
        if (d2 <= (radius - bead) ** 2) continue
        const tip = extra[count++] ??= new T.Sphere(new T.Vector3(), bead + jitter)
        tip.center.set(x, y, z)
        far = Math.max(far, d2)
      }
    }
    geometry.boundingSphere.radius = count ? Math.sqrt(far) + bead : radius
  }
  function visible(view) {
    if (view.intersectsSphere(bounds)) return true
    for (let i = 0; i < count; i++) if (view.intersectsSphere(extra[i])) return true
    return false
  }
  let last, pendingTime, spray, builder
  function enableWorker(factory) {
    builder = cascadeWorker(factory)
    return (t, player) => {
      // Prior visibility is only a scheduling hint. Newly exposed water
      // is reconstructed locally in prepare() using the exact current view.
      if (!spray || !material.visible || !geometry.drawRange.count || !player ||
          !activeCascade(flow, player)) return
      return builder.start(t, flow, spray)
    }
  }
  function stopWorker() {
    builder?.stop()
  }
  function prepare(view, job) {
    if (pendingTime === undefined || (view && !visible(view))) return
    if (job?.result && job.t === pendingTime && job.spray === spray) copyCascade(geometry, job.result)
    else update(pendingTime, flow, spray)
    pendingTime = undefined
  }
  function hide() {
    pendingTime = undefined
    geometry.setDrawRange(0, 0)
  }
  function reset() {
    last = undefined
    hide()
  }
  function step(t, player, emit, haze, air, defer = false) {
    if (params.fallSpray) params.fallSpray.value = flow.drips.sources
    // Returning right after the creek parks can seed several ticks that
    // already emitted spray. Keep the cursor until a reset or time rewind.
    if (!activeCascade(flow, player)) return hide()
    pendingTime = t
    spray = !!emit
    fit(t, flow, spray)
    geometry.setDrawRange(0, 0)
    if (!defer) prepare()
    // Simulation owns collision timing. Rendering may see several
    // arrivals in a frame or the same tick twice on a fast display.
    // On entry the simulation has already primed the landing. Include
    // the bounded tail at its original ages, once, on the first draw.
    if (last === undefined || last > flow.tick) last = -Infinity
    if (emit) for (const e of flow.events) {
      if (e.i <= last) continue
      const { x, y, z, t, vx, vy, vz, r } = e
      emit({ x, y, z, t, vx, vy, vz, r, fresh: true, hidden: !showDrop(t, r) })
      if (e.plume) air?.waterfallBurst(x, y - .014, z, t, .26 + .12 * vy, vx, vz)
      // Only a rough impact that ejected fast beads qualified in the
      // solver. Pass its momentum to the mist without a second surf gate.
      if (e.mist) haze.burst(x, y, z, t, min(1, vy / 3.1), e)
    }
    last = flow.tick
  }
  // The paused camera can reach a dormant creek while the player stays
  // on the beach. Build one frozen sample without advancing the live flow
  // or injecting any impacts into the player's water, spray or audio.
  function inspect(t, lens, enabled, foam, player) {
    if (pendingTime !== undefined || geometry.drawRange.count ||
        (lens.x - pool.x) ** 2 + (lens.z - pool.z) ** 2 > startRange ** 2) return
    const sample = cascadeFlow(flow.seed)
    const end = Math.floor(t * rate)
    const rest = (x, z, y) => y
    const ignore = () => {}
    const bodies = player ? fallsObstacles(player) : []
    for (let i = end - 8; i <= end; i++) sample.advance(i, rest, ignore, bodies)
    if (params.fallSpray) params.fallSpray.value = sample.drips.sources
    fit(t, sample, enabled)
    update(t, sample, enabled)
    foam.step(t, lens, enabled, sample)
  }
  return { mesh, step, prepare, reset, inspect, enableWorker, stopWorker }
}
