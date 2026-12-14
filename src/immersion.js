// Light reaching a submerged observer. Distances are in metres. Direct
// illumination has already crossed the surface at the receiver.
export const immersionGLSL = `
uniform float eyeDepth;
vec3 liquidPath(vec3 radiance,vec3 ray,float metres,float below){
 float path=clamp(metres,0.,64.);
 vec3 transmission=exp(-path*vec3(.311,.116,.084));
 float daylight=air*exp(-.101*max(0.,below));
 vec3 refracted=-refract(-sun,vec3(0.,1.,0.),1./1.333);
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
 float dist=min(13.,path);
 float intensity=0.;
 for(int j=0;j<5;j++){
    vec3 pt=cameraPosition+ray*(dist*(.1+float(j)*.2));
    vec2 focus=pt.xz+beam.xz*max(0.,2.25+pt.y)/max(.32,-beam.y);
    vec2 st=(focus-causticCenter+vec2(16.,21.))/vec2(32.,40.);
    float edge=max(abs(st.x-.5),abs(st.y-.5));
    float f=textureLod(causticMap,st,2.).r*6.;
    intensity+=max(0.,f-.56)*(1.-smoothstep(.37,.50,edge))*exp(-.17*abs(pt.y));
 }
 submerged+=vec3(.044,.15,.127)*direct*intensity*(.07+.19*facing)*(1.-smoothstep(12.,27.,path))*(1.-exp(-dist*.24));
 return mix(c,submerged,smoothstep(-.028,.064,eyeDepth));
}
`
export const undersideGLSL = `
// From below a wave the outside world is compressed into Snell's window.
// Outside the critical angle the boundary reflects the underwater side.
vec3 towardAir(vec3 n,vec3 incident,vec3 p,float distanceWet,float foam){
 vec3 normal=dot(n,incident)>0.?-n:n;
 float mu=clamp(-dot(incident,normal),0.,1.);
 float s2=1.333*1.333*(1.-mu*mu);
 float ct=sqrt(max(0.,1.-s2));
 vec3 escape=normalize(incident*1.333+normal*(1.333*mu-ct));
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
   vec3 returnLight=readLight(texture2D(under,uv).rgb);
   internal=mix(internal,liquidPath(returnLight,ray,waterDepth,0.),valid*.71);
 }
 vec3 outLight=mix(skyColor(escape),internal,reflectance);
 outLight=mix(outLight,(ambient+.14*direct)*vec3(.64,.8,.78),.75*foam);
 return liquidPath(outLight,incident,distanceWet,eyeDepth);
}
`
