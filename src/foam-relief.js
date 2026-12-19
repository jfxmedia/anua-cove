// The foam patch repeats every 20 cm. Only the flow offsets move it, so
// an arrested patch has the same orientation and scale on sand and water.
export const bubblePatchGLSL = `
const mat2 bubbleTurn=mat2(.91,.41,-.41,.91);
vec2 bubbleUV(vec2 p){
 return bubbleTurn*(p+.008*sin(mat2(11.,-7.,9.,13.)*p))*5.;
}
vec2 domeSlope(vec4 bead){
 return transpose(bubbleTurn)*(bead.rg*2.-1.);
}
// Intersect the view ray with the baked parabolic cap in radius units.
// For u = offset / radius, h / radius = (1 - dot(u,u)) / 2.
// Solve for the new height along the ray and move the slope with it.
// Limit the slant near the horizon and leave unresolved films alone.
vec4 viewedBubble(vec4 bead,vec3 view,float relief){
 vec2 u=bead.rg*2.-1.;
 float profile=max(0.,1.-dot(u,u));
 float resolved=smoothstep(.024,.21,bead.b)*smoothstep(.16,.36,bead.a)*smoothstep(.0,.22,profile);
 vec2 ray=bubbleTurn*view.xz*(relief*resolved/max(.68,view.y));
 float b=1.+dot(u,ray);
 float ratio=2./max(.25,b+sqrt(b*b+dot(ray,ray)*profile));
 bead.rg+=.25*profile*ratio*ray;
 bead.b*=ratio;
 return bead;
}
// Thin transparent films rise above the white junctions. A second
// bubble behind a sloping wall scatters more than a gap between caps.
float bubbleWall(vec4 bead){
 float h=.007*bead.b;
 float wall=1.-.94*smoothstep(.000025,.0011,h);
 return mix(.37,wall,smoothstep(.15,.31,bead.a));
}
// Compare cap radius to the capillary length of water (~2.7 mm).
// The baked height is radius * profile / 2, in units of 7 mm. Compare
// in height space so nearly vertical walls cannot divide by zero.
// Broad caps lose support sooner than fine beads in a wet hollow.
float capDrain(vec4 bead,float film,float pinning){
 vec2 u=bead.rg*2.-1.;
 float profile=max(.16,1.-dot(u,u));
 float broad=smoothstep(.12*profile,.32*profile,bead.b);
 float loss=1.-smoothstep(.065,.62,film);
 return loss*(.71+.29*broad)*(1.-.62*pinning);
}
`

// The falling web can turn through vertical. Transform its height
// gradient from material coordinates into the plane of the actual fold.
// Return the fraction of scattering retained, diffuse light and glint.
export const sheetReliefGLSL = bubblePatchGLSL + `
vec3 sheetRelief(vec3 point,vec2 uv,float air,bool visible){
 vec3 dx=dFdx(point),dy=dFdy(point);
 vec2 du=dFdx(uv),dv=dFdy(uv);
 float pixel=max(length(du),length(dv));
 float near=1.-smoothstep(.0025,.009,pixel);
 float h=.0025*air*air;
 vec2 dh=vec2(dFdx(h),dFdy(h));
 vec3 neutral=vec3(1.,1.,0.);
 // The quad needs its derivatives before clipped neighbours drop out.
 if(!visible || near*air<.003)return neutral;
 vec4 bead=bubbleAt(bubbleUV(uv),bubbleLod(pixel));
 vec2 tilt=domeSlope(bead)*(.42+.58*air);
 dh-=vec2(dot(tilt,du),dot(tilt,dv));
 vec3 n=cross(dx,dy);
 n/=max(length(n),1.e-12);
 vec3 view=normalize(cameraPosition-point);
 if(dot(n,view)<0.)n=-n;
 vec3 a=cross(dy,n),b=cross(n,dx);
 float det=dot(dx,a);
 vec3 slope=(a*dh.x+b*dh.y)*sign(det)/max(abs(det),1.e-10);
 vec3 cap=normalize(n-slope);
 float glint=pow(max(.0,dot(reflect(-view,cap),sun)),24.);
 float wall=bubbleWall(bead);
 float scatter=max(.32+.68*wall+.18*air,.82*glint);
 float light=.58+.52*max(.0,dot(cap,sun))+.17*wall;
 return mix(neutral,vec3(min(1.,scatter),light,glint),near);
}
`
