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
// Mist can reach the flanking boulders outside the direct splash.
// The faint outer fringe dampens pores before a coating joins up.
float bankMist(vec3 p,vec3 n,vec4 a,vec4 b,vec4 c){
 vec3 q=p*.70;
 return max(wallSpray(q,n,vec4(.70*a.xyz,a.w)),max(
   wallSpray(q,n,vec4(.70*b.xyz,b.w)),wallSpray(q,n,vec4(.70*c.xyz,c.w))));
}
// Closest point on a finite stretch of whitewater to a reflected ray.
// Project off the ray before solving for distance along the segment.
// A rougher film spreads that return over a wider, dimmer footprint.
float reflectedFall(vec3 p,vec3 ray,float width,vec4 a,vec4 b){
 float supply=min(a.w,b.w);
 vec3 ab=b.xyz-a.xyz;
 float reach=dot(ray,ab);
 vec3 lateral=ab-ray*reach;
 float u=clamp(dot(p-a.xyz,lateral)/max(.00001,dot(lateral,lateral)),0.,1.);
 // If the line passes behind the eye, keep the forward part of a
 // grazing segment. This also handles a ray parallel to the chute.
 float advance=.15-dot(a.xyz-p,ray)-u*reach;
 u=clamp(u+max(0.,advance)*reach/max(.00001,reach*reach),0.,1.);
 vec3 d=a.xyz-p+u*ab;
 float along=dot(d,ray);
 vec3 miss=d-along*ray;
 float radius=.10+.19*supply;
 float spread=radius+width*max(0.,along);
 float lobe=1.-smoothstep(.04,1.,dot(miss,miss)/(spread*spread));
 return supply*smoothstep(.015,.15,along)*lobe*radius/spread;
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
