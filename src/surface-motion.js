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

// Keep leaf alpha above the contact-light discriminator (.84). 216 is
// stationary, 217..248 are four speeds in eight directions, 255 rejects.
export const leafMotionGLSL = `
varying vec3 leafDrift;
float leafByte(){
 vec2 v=leafDrift.xy;
 float r=length(v);
 if(leafDrift.z<.999||r>4.)return 1.;
 if(r<.072)return 216./255.;
 vec2 a=abs(v);
 float axis=a.y<.414214*a.x?0.:(a.x<.414214*a.y?2.:1.);
 if(v.x<0.)axis=4.-axis;
 if(v.y<0.&&axis>0.)axis=8.-axis;
 float level=r<.31?0.:(r<.8?1.:(r<2.?2.:3.));
 return (217.+8.*level+axis)/255.;
}
`

// The sea writes opaque color. Its alpha byte can hold two signed square-
// root encoded offsets. Zero belongs to dry scenery, 255 to reactive fluid.
// Independent coverage from stencil prevents a spray blend forging a code.
export const waterMotionGLSL = surfaceMotionGLSL + `
float waterByte(vec3 point,vec2 velocity,float rise,vec2 slope){
 float vertical=rise+dot(slope,velocity);
 vec2 v=driftPixels(point,-trackFrame.w*vec3(velocity.x,vertical,velocity.y));
 if(max(abs(v.x),abs(v.y))>4.9)return 1.;
 vec2 q=7.+sign(v)*floor(sqrt(abs(v)*10.)+.5);
 return (1.+q.x+15.*q.y)/255.;
}
`
