import { pool } from './jungle-creek.js'

// The projector also bounds the volume samples using these distances.
export const shaftRange = 13
export const shaftDepth = 2.25

// Light reaching a submerged observer. Distances are in metres. Direct
// illumination has already crossed the surface at the receiver.
export const immersionGLSL = `
uniform float eyeDepth;
vec3 liquidPath(vec3 radiance,vec3 ray,float metres,float below){
 float path=clamp(metres,0.,64.);
 vec3 transmission=exp(-path*vec3(.311,.116,.084));
 vec3 refracted=-refract(-sun,vec3(0.,1.,0.),1./1.333);
 // The lit part of a short path is near its midpoint. In very long
 // views extinction weights nearby water more than the distant bed.
 float litDepth=max(.0,below-ray.y*path/(2.+.14*path));
 float daylight=air*exp(-.101*litDepth/max(.65,refracted.y));
 float scatter=pow(max(.0,dot(ray,refracted)),9.);
 vec3 haze=mix(vec3(.012,.147,.169),vec3(.026,.274,.284),smoothstep(-.72,.91,ray.y));
 haze*=daylight*(.81+.27*sun.y+.38*scatter*smoothstep(.0,.11,sun.y));
 return transmission*radiance+(1.-transmission)*haze;
}
`
export const volumeGLSL =
  immersionGLSL +
  `
uniform mat4 eyeToWorld;
uniform sampler2D causticMap;
uniform vec2 causticCenter;
uniform float causticBias;
#ifdef STUDY_VOLUME
uniform bool studyOn;
#else
const bool studyOn=false;
#endif
vec3 submergedScene(vec3 c,vec2 uv,float z){
 if(eyeDepth<-.028)return c;
 vec4 farPoint=eyeToWorld*vec4(2.*uv-1.,1.,1.);
 vec3 ray=normalize(farPoint.xyz/farPoint.w-cameraPosition);
 float path=min(64.,z/max(.1,-(mat3(viewMatrix)*ray).z));
 vec3 submerged=liquidPath(c,ray,path,eyeDepth);
 // The same moving irradiance field illuminates suspended particles.
 // Integrate along the sight line, projecting along the refracted sun.
 vec3 beam=refract(-sun,vec3(0.,1.,0.),1./1.333);
 float facing=pow(max(0.,dot(ray,-beam)),3.);
 float dist=min(${shaftRange}.,path);
 // The enhanced mode resolves coloured shafts at twice the sample
 // density. Absorption is constant along each segment of the ray.
 int steps=studyOn?10:5;
 float spacing=dist/float(steps);
 vec3 extinction=studyOn?vec3(.32,.15,.11):vec3(.22);
 vec3 transmission=exp(-.5*extinction*spacing);
 vec3 stepTrans=transmission*transmission;
 vec3 shafts=vec3(0.);
 vec2 beamSlope=beam.xz/max(.32,-beam.y);
 // Anchor the pool's shaft projection to its own surface.
 float level=cameraPosition.y+eyeDepth;
 bool poolView=abs(cameraPosition.x-${pool.x})<5. && abs(cameraPosition.z-${pool.z}.)<3.6;
 float datum=poolView && level>.3?level:0.;
 for(int j=0;j<steps;j++){
    float travel=spacing*(.5+float(j));
    vec3 pt=cameraPosition+ray*travel;
    vec2 focus=pt.xz+beamSlope*max(0.,${shaftDepth}+pt.y-datum);
    vec2 st=(focus-causticCenter+vec2(16.,21.))/vec2(32.,40.);
    float edge=max(abs(st.x-.5),abs(st.y-.5));
    // The square footprint has zero weight beyond the projector.
    if(edge>=.5){
      transmission*=stepTrans;
      continue;
    }
    float f=textureLod(causticMap,st,2.+causticBias).r*6.;
    float depth=max(.0,eyeDepth-ray.y*travel);
    float focusLight=max(0.,f-(studyOn?.79:.56))*(1.-smoothstep(.37,.50,edge));
    shafts+=focusLight*exp(-(studyOn?.19:.17)*depth)*transmission;
    transmission*=stepTrans;
 }
 // A distant background must still show the sun shafts near the eye.
 vec3 scatter=studyOn?vec3(.022,.088,.076)*(.13+.45*facing):vec3(.044,.15,.127)*(.077+.209*facing);
 // The shallow forest pool has little suspended sediment away from
 // the jet. Its bubble cloud is integrated separately along this ray.
 float clearPool=poolView?smoothstep(.28,.46,level)*(1.-smoothstep(.59,.87,level)):0.;
 submerged=mix(submerged,c,.46*clearPool);
 submerged+=shafts*direct*scatter*spacing*(1.-.68*clearPool);
 return mix(c,submerged,smoothstep(-.028,.064,eyeDepth));
}
`
export const undersideGLSL = `
// At the open edge the swimmer can see past the ceiling. The return
// ray and the exit ray both use the stored scene radiance directly.
vec3 openEdgeLight(ivec2 pixel,float z,vec3 ray){
 vec3 radiance=readLight(texelFetch(under,pixel,0).rgb);
 float path=z/max(.1,-(mat3(viewMatrix)*ray).z);
 return liquidPath(radiance,ray,path,eyeDepth);
}
// From below a wave the outside world is compressed into Snell's window.
// Outside the critical angle the boundary reflects the underwater side.
vec3 towardAir(vec3 n,vec3 incident,vec3 p,float distanceWet,float foam){
 vec3 normal=dot(n,incident)>0.?-n:n;
 float mu=clamp(-dot(incident,normal),0.,1.);
 float s2=1.333*1.333*(1.-mu*mu);
 float ct=sqrt(max(0.,1.-s2));
 float rs=(1.333*mu-ct)/max(.001,1.333*mu+ct);
 float rp=(mu-1.333*ct)/max(.001,mu+1.333*ct);
 float reflectance=mix(.5*(rs*rs+rp*rp),1.,smoothstep(.985,1.,s2));
 vec3 ray=reflect(incident,normal);
 float cloud=foamAt(p.xz*.42+ray.xz*.26+vec2(.023*t,.0)).g;
 vec3 internal=mix(vec3(.017,.124,.139),vec3(.21,.32,.247),smoothstep(-.14,.91,-ray.y));
 internal*=air*(.62+.48*cloud);
 vec4 projected=projectionMatrix*viewMatrix*vec4(p+ray*min(5.,waterDepth/max(.33,-ray.y)),1.);
 vec2 uv=.5+.5*projected.xy/max(.001,projected.w);
 float valid=1.-smoothstep(.37,.497,max(abs(uv.x-.5),abs(uv.y-.5)));
 if(valid>0. && distanceToEye(uv)<24.){
   vec3 returnLight=readLight(textureLod(under,uv,0.).rgb);
   internal=mix(internal,liquidPath(returnLight,ray,waterDepth,0.),valid*.71);
 }
 // Beyond the critical angle no sky is transmitted. Keep the complete
 // blend through the narrow transition, without shading a fictitious ray.
 vec3 outLight=internal;
 if(s2<1.){
   vec3 escape=normalize(incident*1.333+normal*(1.333*mu-ct));
   outLight=mix(skyColor(escape),internal,reflectance);
 }
 outLight=mix(outLight,(ambient+.14*direct)*vec3(.64,.8,.78),.75*foam);
 return liquidPath(outLight,incident,distanceWet,eyeDepth);
}
`
