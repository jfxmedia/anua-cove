// Preserve the coincident scene sample at contacts and silhouettes.
export const refractionGLSL = `
// Recover a nearby rock or sand pixel only while its own surface is
// underwater. Across a long ray or a sharp drop the column at entry
// is a poor guide to the submerged path. Keep the haze there.
float coastalBedConfidence(float wetDepth,float column,float levelChange,float span){
 return smoothstep(.004,.05,wetDepth)*(1.-smoothstep(.055,.28,wetDepth-column))*
        (1.-smoothstep(.10,.29,abs(levelChange)))*(1.-smoothstep(1.15,2.8,span));
}
// The eye-depth gap closes at the visible contact. Invert the surface
// pixel basis to measure distance perpendicular to it in world metres.
// Positive gap points into the water, so the rising lip tilts the other way.
vec2 rockMeniscus(vec2 dx,vec2 dy,vec2 change,float gap,float column,float exposed){
 float det=dx.x*dy.y-dx.y*dy.x;
 vec2 outward=(dy.yx*change.x-dx.yx*change.y)*vec2(1.,-1.)*sign(det);
 float norm=max(length(outward),1.e-12);
 float metres=abs(det)/norm;
 float distanceToFace=gap*metres;
 // Filter a capillary-length exponential along its normal. Preserve
 // integrated tilt when the contact is narrower than a pixel.
 // A diagonal contact spans the same distance under camera rotation.
 float span=length(change);
 float width=.0027+.5*span*metres;
 float contact=smoothstep(.001,.009,column)*smoothstep(0.,.012,exposed);
 // Reject silhouettes and nearly parallel beds, including flat sand.
 contact*=1.-smoothstep(.024,.08,span);
 // At steep faces a long eye ray can still be close in world space.
 // Fade before the caller stops evaluating the contact.
 contact*=1.-smoothstep(.05,.08,gap);
 contact*=1.-smoothstep(2.,5.,metres);
 return -outward/norm*(.26*contact*.0027/width)*exp(-distanceToFace/width);
}
float eyeDistance(float z){
 return clip.x*clip.y/((clip.x-clip.y)*z+clip.y);
}
float bedDepth(ivec2 pixel){
 return eyeDistance(texelFetch(depth,pixel,0).r);
}
vec3 bedLight(ivec2 pixel,float baseDepth,vec3 direct){
 vec2 uv=(vec2(pixel)+.5)/size;
 return localLight(texelFetch(under,pixel,0),uv,baseDepth,direct);
}
#ifdef SEA_PROFILE_BED_LIGHT
// Diagnostic only: bypass the lighting reconstruction, never the shared pixel.
vec3 rawBedLight(ivec2 pixel){
 return readLight(texelFetch(under,pixel,0).rgb);
}
#endif
`

// The depth test is shared with the compute probe. Only the surface
// fragment needs the camera transform and filtered scene samples.
export const poolVisibilityGLSL = `
// Snell bend in the horizontal plane per metre of water. Separate
// the flat-water parallax from the varying part so that an oblique
// view doesn't spend all the available travel on the static shift.
vec2 poolShift(vec3 eye,vec3 ray,vec3 flatRay,float wet){
 vec2 planar=flatRay.xz/(-flatRay.y);
 vec2 steady=(eye.xz/eye.y+planar)*wet;
 vec2 moving=(ray.xz/(-ray.y)-planar)*wet;
 steady*=.07*inversesqrt(.07*.07+dot(steady,steady));
 moving*=.17*inversesqrt(.17*.17+dot(moving,moving));
 return steady+moving;
}
float poolVisibility(float gap,float bedZ,float travel,float lo,float hi,float mid){
 float error=max(abs(mid-bedZ),max(abs(hi-bedZ),abs(lo-bedZ)));
 float tolerance=min(.42*gap,.053+.72*travel);
 return (1.-smoothstep(.37*tolerance,tolerance,error))*(1.-smoothstep(.03,.095,hi-lo));
}
`

export const poolLensGLSL = poolVisibilityGLSL + `
// Project the travel along the local bed, keeping the shifted scene
// colour, shadow and eye distance together through the lighting pass.
vec4 poolLens(vec3 eye,vec3 ray,float gap,float waterColumn,float bedZ,float strength,vec2 grade){
 float viewZ=max(.1,(mat3(viewMatrix)*eye).z);
 float wet=min(waterColumn,gap*eye.y/viewZ);
 if(wet<=.025 || eye.y<.08 || ray.y>=-.26)return vec4(0.);
 vec3 flatRay=refract(-eye,vec3(0.,1.,0.),1./1.333);
 float fade=smoothstep(.025,.12,wet)*smoothstep(.08,.24,eye.y)*smoothstep(.26,.51,-ray.y);
 vec2 move=poolShift(eye,ray,flatRay,wet)*strength*fade;
 // Intersect the tilted bottom plane. Fade the correction on steep
 // rock rather than letting a near-parallel ray escape the pool.
 float slope=dot(grade,ray.xz);
 float rise=dot(grade,move)*(-ray.y)/max(.36,slope-ray.y);
 rise=clamp(rise,-.045,.045);
 move+=ray.xz*(rise/ray.y);
 vec2 uv=gl_FragCoord.xy/size;
 vec3 shift=mat3(viewMatrix)*vec3(move.x,rise,move.y);
 if(shift.z>=.5*gap)return vec4(0.);
 vec2 focal=.5*vec2(projectionMatrix[0][0],projectionMatrix[1][1]);
 vec2 offset=(focal*shift.xy+(uv-.5)*shift.z)/max(.01,bedZ-shift.z);
 vec2 st=uv+offset;
 if(any(lessThan(st,1./size)) || any(greaterThan(st,1.-1./size)))return vec4(0.);
 // Compare against the expected depth along the sloping path, not
 // the depth at the original pixel. Check wide displacements twice
 // more so a foreground leaf doesn't cut a slit through the gravel.
 vec4 d=textureGather(depth,st,0);
 float lo=eyeDistance(min(min(d.x,d.y),min(d.z,d.w)));
 float hi=eyeDistance(max(max(d.x,d.y),max(d.z,d.w)));
 float mid=eyeDistance(textureLod(depth,uv+.5*offset,0.).r)+.5*shift.z;
 float valid=poolVisibility(gap,bedZ,length(move),lo+shift.z,hi+shift.z,mid);
 vec2 edge=min(st,1.-st)*size;
 valid*=smoothstep(1.,5.,min(edge.x,edge.y))*(1.-smoothstep(.32,.50,shift.z/gap));
 float pixels2=dot(offset*size,offset*size);
 if(valid>0. && pixels2>100.){
   float a=eyeDistance(textureLod(depth,uv+.25*offset,0.).r)+.25*shift.z;
   float b=eyeDistance(textureLod(depth,uv+.75*offset,0.).r)+.75*shift.z;
   float error=max(abs(a-bedZ),abs(b-bedZ));
   valid*=1.-smoothstep(100.,256.,pixels2)*smoothstep(.034,.093,error);
 }
 valid*=smoothstep(.005,.05,lo-bedZ+gap)*(1.-smoothstep(.64,1.52,wet));
 return vec4(st,.5*(lo+hi),valid);
}
vec3 poolBedLight(ivec2 pixel,float baseDepth,vec3 direct,vec4 lens){
 vec4 scene=mix(texelFetch(under,pixel,0),textureLod(under,lens.xy,0.),lens.a);
 vec2 uv=mix(gl_FragCoord.xy/size,lens.xy,lens.a);
 return localLight(scene,uv,mix(baseDepth,lens.z,lens.a),direct);
}
`
