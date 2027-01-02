// Constant-curvature backtrace over the short lifetime of one flow sample.
// Positive spin turns the current from +X towards +Z. Integrating the arc
// keeps a foam patch from stretching across the axis of a recirculating wake.
export const streamLensGLSL = `
vec2 riverTrace(vec2 speed,float spin,float age){
 float a=spin*age;
 // |a| < 1.4 in the longest half-cycle. Sine and cosine integrals.
 float a2=a*a;
 float along=1.-a2*(1./6.-a2/120.);
 float across=a*(.5-a2*(1./24.-a2/720.));
 return age*(along*speed-across*vec2(-speed.y,speed.x));
}

vec2 riverTuft(vec2 p,vec2 axis,float shear,vec2 eddies){
 // Project about each parcel rather than world zero so a small turn
 // never sweeps distant foam across the grid. A fixed oblique chart
 // avoids axis-aligned noise; velocity biases the local displacement.
 vec2 shift=eddies+shear*dot(eddies,axis)*axis;
 return mat2(1.57,1.21,-1.21,1.57)*(p+.13*shift);
}

float riverFroth(float air,float amount,float density,float pixel){
 float supply=clamp(air*amount,0.,1.);
 // Keep broad openings through thin wisps, fill the aerated core.
 // At distance converge on mean coverage rather than thresholding mips.
 float clump=smoothstep(.015,.26,density+.30*supply);
 float cover=mix(.12+.88*clump,.86,smoothstep(.009,.039,pixel));
 return supply*cover;
}

// Local short gravity-capillary waves, lengths 6–21 cm. Frequencies
// approximate sqrt(g*k + surfaceTension/density*k^3) in deep water.
// The two material coordinates exchange weight at zero contribution.
// Work in metres so rolling or moving the eye cannot translate the lens.
void riverLens(vec2 p,vec2 driftA,vec2 driftB,float weight,float clock,float pixel,
               float energy,out vec2 slope,out vec3 curvature){
 const vec4 kx=vec4(-28.,-39.,22.,-92.);
 const vec4 kz=vec4(10.,-31.,-67.,37.);
 const vec4 k=vec4(29.73,49.82,70.52,99.16);
 vec4 phase=kx*p.x+kz*p.y-vec4(17.13,22.31,26.79,32.32)*clock;
 vec4 a=phase-(kx*driftA.x+kz*driftA.y);
 vec4 b=phase-(kx*driftB.x+kz*driftB.y)+vec4(2.4,-1.6,1.9,-2.7);
 vec4 band=1.-smoothstep(vec4(1.1),vec4(3.1),pixel*k);
 vec4 amp=energy*vec4(.00245,.00148,.00093,.00057)*band;
 vec4 first=amp*mix(cos(a),cos(b),weight);
 vec4 second=-amp*mix(sin(a),sin(b),weight);
 slope=vec2(dot(first,kx),dot(first,kz));
 curvature=vec3(dot(second,kx*kx),dot(second,kx*kz),dot(second,kz*kz));
}

// Local area change under solar refraction. A crest compresses the ray
// footprint, a trough expands it. Regularize the fold using the projected
// pixel footprint and limit gain where a single inverse cannot see all paths.
float riverFocus(vec3 curve,float arm,float pixel){
 vec3 j=arm*curve;
 float area=(1.+j.x)*(1.+j.z)-j.y*j.y;
 float blur=.105+min(.65,18.*pixel);
 float gain=sqrt((1.+blur)/(area*area+blur));
 return clamp(gain-1.,-.55,1.95);
}

float riverBeam(float sunHeight,float cloud,float share,float column,float bank,float air,float pixel){
 float power=smoothstep(.08,.23,sunHeight)*cloud*share;
 power*=smoothstep(.008,.045,column)*(1.-smoothstep(.32,.52,column));
 power*=smoothstep(.006,.055,bank)*(1.-smoothstep(.04,.56,air));
 return power*(1.-smoothstep(.012,.038,pixel));
}

float riverContact(float low,float high,float expected,float here,float pixel){
 // Inspect every texel the bilinear radiance read will use. Reject a
 // branch above water, an unrelated deeper bed or an occluding bank.
 float tol=.012+min(.045,2.2*pixel)+.11*max(0.,expected-here);
 float error=max(abs(low-expected),abs(high-expected));
 return smoothstep(.004,.022,low-here)*(1.-smoothstep(.44*tol,tol,error))*
        (1.-smoothstep(.43*tol,tol,high-low));
}
`

// Refraction only within the surveyed upper channel. Use the local tangent
// to the opaque receiver as a first estimate, refine once on the true depth,
// then reject any disocclusion. Resolve lighting once at the accepted depth.
export const riverBedGLSL = `
vec2 riverProject(vec3 eye){
 vec4 clipPoint=projectionMatrix*vec4(eye,1.);
 return .5+.5*clipPoint.xy/max(.001,clipPoint.w);
}

float riverHit(vec3 eye,vec3 dir,float here,float pixel,inout float distance,out vec2 hit){
 vec3 target=eye+dir*distance;
 hit=riverProject(target);
 if(min(hit.x,hit.y)<=0.||max(hit.x,hit.y)>=1.||dir.z>=-.12)return 0.;
 // A single correction in eye depth. Avoid hopping to a distant
 // receiver through a gap between a lodged log and the bank.
 // Subpixel pilot on sloping gravel. Interpolate projected depth
 // before linearizing; never interpolate across a bank silhouette.
 vec4 pilot=textureGather(depth,hit,0);
 vec2 f=fract(hit*size-.5);
 float nearZ=eyeDistance(min(min(pilot.x,pilot.y),min(pilot.z,pilot.w)));
 float farZ=eyeDistance(max(max(pilot.x,pilot.y),max(pilot.z,pilot.w)));
 if(nearZ<=here || farZ-nearZ>.025+3.*pixel)return 0.;
 float z=mix(mix(pilot.w,pilot.z,f.x),mix(pilot.x,pilot.y,f.x),f.y);
 float residual=eyeDistance(z)+target.z;
 float delta=residual/(-dir.z);
 if(abs(delta)>.065+.37*distance)return 0.;
 distance+=delta;
 target=eye+dir*distance;
 hit=riverProject(target);
 vec2 edge=min(hit,1.-hit)*size;
 if(min(edge.x,edge.y)<1.||distance<=.002)return 0.;
 // Reject the path through a foreground root even when its far end
 // lands on a plausible, submerged gravel pixel.
 vec2 middle=riverProject(eye+dir*(.5*distance));
 float middleDepth=bedDepth(ivec2(middle*size));
 if(middleDepth<here-.5*dir.z*distance)return 0.;
 vec4 d=textureGather(depth,hit,0);
 float low=eyeDistance(min(min(d.x,d.y),min(d.z,d.w)));
 float high=eyeDistance(max(max(d.x,d.y),max(d.z,d.w)));
 return smoothstep(1.,4.,min(edge.x,edge.y))*riverContact(low,high,-target.z,here,pixel);
}
`
