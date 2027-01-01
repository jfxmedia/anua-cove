// Two interleaved fields of short gravity-capillary waves. Each expanding
// packet dies before reaching its cell boundary. New hits change location
// without following the eye or sliding when the rain rate changes.
export const rainRipplesGLSL = `
vec2 rainPacket(vec2 grid,float rate,float period){
 vec2 cell=floor(grid);
 vec3 h=fract(vec3(cell.xyx)*vec3(.1031,.1030,.0973));
 h+=dot(h,h.yzx+33.33);
 vec3 seed=fract((h.xxy+h.yzz)*h.zyx);
 float phase=t/period+seed.x;
 vec3 hit=fract(seed+floor(phase)*vec3(.618,.414,.732));
 float age=fract(phase);
 float strength=smoothstep(hit.z,hit.z+.12,rate*1.12);
 vec2 delta=fract(grid)-.5-.30*(hit.xy-.5);
 float r=length(delta);
 // An initial indent, followed by a crest and a smaller trailing trough.
 float x=(r-.36*age)*16.;
 float wave=x*exp(-x*x)+.36*(x+1.85)*exp(-square(x+1.85));
 float life=smoothstep(0.,.07,age)*(1.-smoothstep(.18,.92,age));
 return delta/max(.012,r)*(.43*wave*strength*life*(1.-smoothstep(.26,.34,r)));
}
vec2 rainRipples(vec2 xz,float rate){
 // Offset, rotate and rescale the second set to break up the spacing.
 mat2 turn=mat2(.8,.6,-.6,.8);
 vec2 a=rainPacket(xz*4.9,rate,.32);
 vec2 b=rainPacket(turn*xz*3.6+vec2(7.43,3.67),rate,.41);
 return (.54+.46*rate)*(a+b*turn);
}
`
