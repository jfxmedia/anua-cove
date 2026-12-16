// The advancing toe of a thin sheet on sand, below the scale of the
// breaking crest mesh. Return the extra surface slope, roll and contact.
export const swashFrontGLSL = `
vec4 swashFront(vec3 dx,vec3 dy,float depth,float column,vec2 velocity,float sand,float grain){
 if(depth>=.025 || column<=.0005 || sand<=.0)return vec4(0.);
 // Invert the screen-space derivatives of (world X,Z,bed depth). Point
 // toward thinner water regardless of camera yaw or framebuffer Y sign.
 vec3 axis=cross(dx,dy);
 vec2 outward=axis.xy*sign(axis.z);
 float magnitude=length(outward);
 vec2 dir=outward/max(magnitude,max(.025*abs(axis.z),1.e-12));
 float rush=smoothstep(.10,.41,dot(velocity,dir));
 // About 8 cm at a 15% depth gradient. Keep the width continuous
 // across mesh edges and fade when a pixel spans most of the roll.
 float span=.012*(.78+.44*grain);
 // Locate the tip at the visible sand. A near occluder in deeper
 // water cannot create a new edge from the view ray alone.
 float scale=sand*rush*smoothstep(.0005,.0018,column)*(1.-smoothstep(.012,.025,depth))
             *(1.-smoothstep(.21,.94,(abs(dx.z)+abs(dy.z))/span));
 // h = 6.75 H u²(1-u), H up to 4.5 mm. The steep face turns back
 // into the sheet at one third of the run. Its derivative tilts the
 // existing reflections and sun lobe without moving the wet boundary.
 float u=max(0.,1.-column/span);
 float roll=6.75*u*u*(1.-u);
 return scale*vec4(-dir*(.38*u*(3.*u-2.)),roll,u*u*u);
}
`
