// Motion relative to a stationary point at the same depth. Both projections
// use the previous unjittered eye. The compute pass adds the camera motion.
// Offscreen targets have +Y up, including the stored pixel offsets.
export const surfaceMotionGLSL = `
uniform vec4 trackFrame;
uniform mat4 trackVP;
vec2 driftPixels(vec3 point,vec3 offset){
 vec4 h=trackVP*vec4(point,1.);
 vec4 d=trackVP*vec4(offset,0.);
 if(min(h.w,h.w+d.w)<.001)return vec2(64.);
 return .5*trackFrame.xy*(d.xy-h.xy*(d.w/h.w))/(h.w+d.w);
}
`

// Keep leaf motion above the contact-light cutoff (.84). Preserve the
// original 32 offsets and spend the last six codes on slow-moving leaves.
// Choose the nearest vector by projection on each candidate direction.
// For a unit axis d and radius r, minimizing |v-r*d|² is equivalent to
// maximizing r*(dot(v,d)-r/2). No angular functions or random dither.
export const leafMotionGLSL = `
varying vec3 leafDrift;
float leafByte(){
 vec2 v=leafDrift.xy;
 if(leafDrift.z<.999||dot(v,v)>16.)return 1.;
 vec2 a=abs(v);
 float slow=max(a.x,.5*a.x+.8660254*a.y);
 if(slow<.0325)return 216./255.;
 float along=max(max(a.x,a.y),.7071068*(a.x+a.y));
 if(.065*(slow-.0325)>.16*(along-.08)){
   float axis=a.y<.5773503*a.x?0.:1.;
   if(v.x<0.)axis=3.-axis;
   if(v.y<0.&&axis>0.)axis=6.-axis;
   return (249.+axis)/255.;
 }
 float axis=a.y<.41421356*a.x?0.:(a.x<.41421356*a.y?2.:1.);
 if(v.x<0.)axis=4.-axis;
 if(v.y<0.&&axis>0.)axis=8.-axis;
 float level=along<.33?0.:(along<.875?1.:(along<2.125?2.:3.));
 return (217.+8.*level+axis)/255.;
}
`

export const leafDriftWGSL = `
fn leafDrift(k:u32)->vec2f {
  if(k<=216u||k>=255u){return vec2f(0.);}
  if(k>=249u){
    let slow=array<vec2f,6>(vec2f(1,0),vec2f(.5,.8660254),vec2f(-.5,.8660254),
                           vec2f(-1,0),vec2f(-.5,-.8660254),vec2f(.5,-.8660254));
    return slow[k-249u]*.065;
  }
  let n=k-217u;
  let dirs=array<vec2f,8>(vec2f(1,0),vec2f(.7071068,.7071068),vec2f(0,1),vec2f(-.7071068,.7071068),
                         vec2f(-1,0),vec2f(-.7071068,-.7071068),vec2f(0,-1),vec2f(.7071068,-.7071068));
  return dirs[n%8u]*vec4f(.16,.5,1.25,3.)[n/8u];
}
`

// The sea writes opaque color. 1..225 encode a pair of signed square-root
// offsets. Code 226 requests static bed depth and zero surface drift.
// 227..251 describe the slower exposed film. Zero belongs to dry scenery,
// 254 marks a reactive sun glint; 255 is other reactive fluid.
// A separate stencil keeps a spray blend from forging a code.
export const waterMotionGLSL = surfaceMotionGLSL + `
float waterByte(bool bed,vec3 point,vec2 velocity,float rise,vec2 slope){
 if(bed)return 226./255.;
 float vertical=rise+dot(slope,velocity);
 vec2 v=driftPixels(point,-trackFrame.w*vec3(velocity.x,vertical,velocity.y));
 if(max(abs(v.x),abs(v.y))>4.9)return 1.;
 // Round to the nearest decoded displacement, not to the nearest
 // square root. The boundary from k² to (k+1)² is k²+k+.5.
 vec2 q=7.+sign(v)*floor(sqrt(max(vec2(0.),abs(v)*10.-.25))+.5);
 return (1.+q.x+15.*q.y)/255.;
}
float foamByte(vec3 point,vec2 velocity,float rise,vec2 slope,float depth){
 // Match the shallow surface slip used in FoamDrift.spread. The packed
 // velocity is the depth mean. The exposed bubbles travel a little faster.
 float thin=clamp((.115-depth)/.09,0.,1.);
 float slip=.24*thin*min(1.,dot(velocity,velocity)/(9.81*depth));
 vec2 flow=velocity*(1.+slip);
 float vertical=rise+dot(slope,flow);
 vec2 v=driftPixels(point,-trackFrame.w*vec3(flow.x,vertical,flow.y));
 // Nearest signed offsets are 0, 1/4 and 1 input pixel. Reject a poor
 // approximation instead of smearing a fine bubble across a clear window.
 vec2 q=sign(v)*(step(vec2(.125),abs(v))+step(vec2(.625),abs(v)));
 vec2 error=v-q*abs(q)*.25;
 if(dot(error,error)>.0625)return 1.;
 return (239.+q.x+5.*q.y)/255.;
}
`

export const foamDriftWGSL = `
fn foamDrift(code:u32)->vec2f {
  let k=code-227u;
  let q=vec2f(f32(k%5u),f32(k/5u))-2.;
  return q*abs(q)*.25;
}
`
