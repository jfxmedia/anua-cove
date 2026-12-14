import { channelWeight, ease, head, hollow } from './spring-layout.js'

// Use one planar view. Keep its elevation quiet during individual waves
// and when orbiting. On the banks, blend gradually back to the sea plane.
export function mirrorHeight(x, z) {
  const weight = channelWeight(x, z)
  if (!weight || z <= -2) return 0
  return head(z) * weight * (1 - ease(1.15, 3.1, Math.abs(hollow(x, z))))
}

export const reflectionGLSL = `
// The mirror's otherwise unused alpha stores z / (z + 8). Sky has a=1.
// Start at the actual surface and project the reflected world ray in
// the same camera that rendered the cached mirror. A near rock moves
// less than a distant treetop. Smooth depth across thin leaf silhouettes.
vec3 coastReflection(sampler2D source,mat4 vp,vec3 p,vec3 ray,float lod,vec3 fallback){
 vec4 start=vp*vec4(p,1.);
 vec4 dir=vp*vec4(ray,0.);
 vec2 origin=.5+.5*start.xy/max(.01,start.w);
 float a=textureLod(source,clamp(origin,.002,.998),1.65).a;
 float sceneZ=8.*a/max(.03,1.-a);
 float travel=clamp((sceneZ-start.w)/max(.33,dir.w),.035,24.);
 vec4 hit=start+dir*travel;
 vec2 uv=.5+.5*hit.xy/max(.01,hit.w);
 // A visible bank can run to either side of the screen. Keep its
 // reflection there, fading through coarse mips only past the border.
 float edge=max(abs(uv.x-.5),abs(uv.y-.5));
 float valid=(1.-smoothstep(.498,.55,edge))*smoothstep(.01,.17,hit.w);
 float blur=2.4*smoothstep(.487,.536,edge);
 vec3 rgb=textureLod(source,clamp(uv,.002,.998),max(lod,blur)).rgb;
 return mix(fallback,readLight(rgb),valid);
}

// Unpolarised air to water Fresnel at n=1.333. Use the same transmitted
// angle as Snell refraction, including the stronger grazing reflection.
float waterFresnel(float c){
 const float ior=1.333;
 float ct=sqrt(1.-(1.-c*c)/(ior*ior));
 vec2 i=vec2(c,c*ior),j=vec2(ior*ct,ct);
 vec2 f=(i-j)/(i+j);
 return .5*dot(f,f);
}
`
