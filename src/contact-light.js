// Anua's visibility-mask approximation for near-field diffuse light.
// The two sides of a slice share 32 directional bins. A depth sample
// occupies a finite arc. Only the nearest blocker of a bin contributes.
// See docs/CONTACT.md for conventions, research references and limits.
export const contactGLSL = `
uniform sampler2D under;
uniform sampler2D lastField;
uniform mat4 toHistory;
uniform float newAngle,retention;
layout(location=1) out highp vec4 localReturn;

float population(highp uint v){
 #ifdef ANUA_WEBGPU
 // Compiles to the WGSL countOneBits intrinsic.
 return float(bitCount(v));
 #else
 // GLSL ES 3.00 has shifts but not bitCount. Count in parallel in each byte.
 v=v-((v>>1u)&0x55555555u);
 v=(v&0x33333333u)+((v>>2u)&0x33333333u);
 v=(v+(v>>4u))&0x0f0f0f0fu;
 return float((v*0x01010101u)>>24u);
 #endif
}
highp uint spanMask(float a,float b){
 uint lo=uint(clamp(floor(min(a,b)+.5),0.,32.));
 uint hi=uint(clamp(floor(max(a,b)+.5),0.,32.));
 if(hi<=lo)return 0u;
 return (0xffffffffu<<lo)&(0xffffffffu>>(32u-hi));
}
// Intervals in projected sine coordinates preferentially allocate bins
// near the normal. Compensate for the polar area at front-facing angles.
float sliceBin(vec2 d,float front){
 float s=d.y>0.?d.x*inversesqrt(max(1.e-10,dot(d,d))):sign(d.x);
 return 16.+16.*mix(s,s*abs(s),front);
}
bool onScreen(vec2 uv){
 return max(abs(uv.x-.5),abs(uv.y-.5))<.4998;
}

// A short world-space ray toward the same sun as the caster maps. Keep
// contact shadows local and reject silhouette crossings and self hits.
float sunContact(vec3 p,vec3 n,vec2 start,float jitter){
 vec3 L=mat3(viewMatrix)*sun;
 float cosine=dot(n,L);
 float reach=1.-smoothstep(6.,16.,-p.z);
 if(cosine<.045||reach<=0.)return 0.;
 float pixel=-2.*p.z*tanFov.y/size.y;
 float bias=.0018+pixel*.58;
 vec3 origin=p+n*bias;
 float result=0.;
 for(int i=0;i<CONTACT_STEPS;i++){
  float f=(float(i)+.38+jitter*.56)/float(CONTACT_STEPS);
  vec3 q=origin+L*(.009+.32*f*f);
  if(q.z>-.045)break;
  vec2 uv=.5-.5*(q.xy/(q.z*tanFov.xy)+tanFov.zw);
  if(!onScreen(uv))break;
  if(length((uv-start)*size)<1.22)continue;
  float hit=-q.z-eyeDepth(uv);
  float thickness=.016+.088*f+2.*pixel;
  float exposed=smoothstep(bias,bias+.006,hit)*(1.-smoothstep(thickness*.47,thickness,hit));
  result=max(result,exposed*(1.-smoothstep(.40,1.,f)));
 }
 return result*reach*smoothstep(.04,.27,cosine);
}

float traceHemispheres(vec2 st,vec3 p,vec3 n,float spin){
 float pixel=-2.*p.z*tanFov.y/size.y;
 float radius=min(.88,.36-.052*p.z);
 float radiusPx=clamp(radius/max(pixel,.00001),3.,size.y*.235);
 vec3 V=normalize(-p);
 float occlusion=0.,weightSum=0.;
 float stepNoise=fract(spin*17.7+.345);
 vec3 origin=p+n*(.0019+.51*pixel);
 for(int slice=0;slice<SLICES;slice++){
  float angle=(float(slice)+spin)*(3.14159265/float(SLICES));
  vec2 dir=vec2(cos(angle),sin(angle));
  vec3 lateral=vec3(dir,0.);
  lateral=normalize(lateral-V*dot(lateral,V));
  vec2 projected=vec2(dot(n,lateral),max(.001,dot(n,V)));
  float weight=length(projected);
  projected/=weight;
  vec3 N=V*projected.y+lateral*projected.x;
  vec3 T=lateral*projected.y-V*projected.x;
  vec2 vLocal=vec2(dot(V,T),dot(V,N));
  float front=projected.y*projected.y;
  highp uint used=0u;
  weightSum+=weight;
  vec2 previous=vec2(1.e10);
  for(int j=0;j<RINGS;j++){
   if(used==0xffffffffu)break;
   float f=(float(j)+.28+.63*stepNoise)/float(RINGS);
   vec2 offset=floor(dir*(1.48+radiusPx*f*f)+.5);
   // Small projected radii can put adjacent rings on the same pair
   // of depth texels. Both directions already visited those blockers
   // and occupied bins only accumulate within this slice.
   if(all(equal(offset,previous)))continue;
   previous=offset;
   vec2 stepUV=offset/size;
   for(int side=0;side<2;side++){
    vec2 uv=st+(side==0?stepUV:-stepUV);
    if(!onScreen(uv))continue;
    vec3 d=eyePoint(uv)-origin;
    float d2=dot(d,d);
    if(d2>=radius*radius||d2<.000001)continue;
    vec2 ray=vec2(dot(d,T),dot(d,N));
    if(ray.y<=0.)continue;
    vec4 surface=texture2D(under,uv);
    // Full alpha on leaf cards is needed for hardware MSAA coverage.
    // Their effective thickness is much smaller than bark and stones.
    float thickness=surface.a>.84?.034:.225;
    // Stop at the horizon. Extending a sample through the receiver
    // plane can otherwise flip it across the entire tangent half-circle.
    vec2 tail=ray-min(thickness,ray.y/max(.00001,vLocal.y))*vLocal;
    highp uint arc=spanMask(sliceBin(ray,front),sliceBin(tail,front));
    highp uint firstHit=arc&(~used);
    if(firstHit==0u)continue;
    used|=arc;
    float share=population(firstHit)*(.03125*weight);
    float fade=1.-smoothstep(.016,1.,d2/(radius*radius));
    float coverage=share*fade*smoothstep(.0,.055,ray.y*inversesqrt(d2));
    occlusion+=coverage;
   }
  }
 }
 float gain=(1.-smoothstep(12.,26.,-p.z))/max(.05,weightSum);
 return min(.93,occlusion*gain*1.44);
}
// Reproject just ambient occlusion. Today's depth, direct shadow and fog
// stay live. Reject disocclusions and limit reuse on moving leaf cards.
float stabilize(float now,vec2 uv,vec3 p){
 if(retention<=0.)return now;
 vec4 q=toHistory*vec4(p,1.);
 if(q.w<=.035)return now;
 vec2 here=.5+.5*q.xy/q.w;
 if(!onScreen(here))return now;
 float speed=length(here-uv);
 float confidence=retention*(1.-smoothstep(.003,.048,speed));
 vec4 past=texture2D(lastField,here);
 float err=abs(past.b-.11*log2(1.+q.w));
 confidence*=1.-smoothstep(.0021,.0059,err);
 if(confidence<=0.)return now;
 float delta=past.r-now;
 confidence*=texture2D(under,uv).a>.84?.45:1.;
 // A tight bound prevents a dark moving outline following the walker.
 float bound=.21;
 return now+confidence*clamp(delta,-bound,bound);
}
`

// A surface stores the share of radiance supplied by indirect light
// in the spare alpha channel, except where MSAA needs alpha for coverage.
// This avoids a second multisampled geometry buffer at phone resolutions.
export const materialLightGLSL = `
uniform bool advancedLight;
const vec3 photopic=vec3(.2126,.7152,.0722);
float indirectRatio(vec3 diffuseFill,vec3 total){
 return clamp(dot(diffuseFill,photopic)/max(.0001,dot(total,photopic)),0.,1.);
}
// Map the material cavity to a small cone around the macro normal.
// Light at grazing angles falls into stone and bark pores first.
float microVisibility(float cavity, float cosine){
 float cone=sqrt(max(.0,1.-cavity));
 float x=clamp((cosine+.10)/(.12+.72*cone),.0,1.);
 return 1.-(1.-x*x*(3.-2.*x))*cone*.80;
}
`
