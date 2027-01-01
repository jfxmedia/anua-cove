// Each footprint follows an actual strike region. Mist reaches above
// the ledge, and runoff carries the wet margin farther down than up.
export const fallsLightGLSL = `
float wallSpray(vec3 p,vec3 n,vec4 source){
 vec3 delta=source.xyz-p;
 vec3 q=delta*vec3(1.21,delta.y<0.?1.58:1.02,1.);
 float reach=1.-smoothstep(.21,1.03,dot(q,q));
 // A projecting rib shields its back. Keep some broad mist even
 // when the normal looks obliquely across the falling water.
 float exposed=smoothstep(-.37,.17,dot(delta,n));
 return source.w*reach*mix(.18,1.,exposed);
}
float wallRunoff(vec3 p,vec4 source){
 // The two shelves carry water about 45 cm downstream before it
 // wraps onto a riser. A face in the lee can still be fed from above.
 vec3 d=source.xyz-p;
 vec3 q=vec3(1.55*(d.x-.45),.71*d.y,d.z);
 return .94*source.w*smoothstep(-.22,.035,d.y)*(1.-smoothstep(.28,.88,dot(q,q)));
}
vec2 mineralSlope(vec3 sampleN){
 // The unflipped OpenGL scan has positive Y up. Convert tangent
 // normals to slopes before mixing across the three projections.
 return (sampleN.xy*2.-1.)*vec2(1.,-1.)/max(.35,2.*sampleN.z-1.);
}
vec3 wallGrain(vec3 n,vec3 w,vec3 axis,float scale,vec3 front,vec3 top,vec3 side){
 vec2 f=mineralSlope(front),u=mineralSlope(top),s=mineralSlope(side);
 vec3 g=w.x*vec3(0.,f.y,f.x)+w.y*vec3(u.x,0.,u.y)+w.z*vec3(s,0.);
 // Each mirrored half of the crop has the opposite tangent. Ease
 // across the fold, then undo the same shear used to place the stone.
 vec3 seam=fract(.5*axis)-.5;
 g*=clamp(90.*seam,-1.,1.)*min(vec3(1.),90.*(.5-abs(seam)));
 g+=vec3(-.24*g.y,.32*g.x-.26*g.z,.28*g.y)/scale;
 return g-n*dot(n,g);
}
`
