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
float poolVisibility(float gap,float bedZ,float travel,float lo,float hi,float mid){
 float error=max(abs(mid-bedZ),max(abs(hi-bedZ),abs(lo-bedZ)));
 float tolerance=min(.42*gap,.052+1.6*travel);
 return (1.-smoothstep(.37*tolerance,tolerance,error))*(1.-smoothstep(.03,.095,hi-lo));
}
`

export const poolLensGLSL = poolVisibilityGLSL + `
// For the plunge only, project the difference between the tilted and
// flat Snell rays at the submerged receiver. Remove the static offset
// so the undisturbed water still agrees with the collision survey.
vec4 poolLens(vec3 eye,vec3 ray,float gap,float waterColumn,float bedZ,float strength){
 float viewZ=max(.1,(mat3(viewMatrix)*eye).z);
 float wet=min(waterColumn,gap*eye.y/viewZ);
 if(wet<=.035 || eye.y<.10 || ray.y>=-.32)return vec4(0.);
 vec3 flatRay=refract(-eye,vec3(0.,1.,0.),1./1.333);
 vec2 bend=ray.xz/(-ray.y)-flatRay.xz/(-flatRay.y);
 vec2 move=bend*wet*strength*smoothstep(.035,.14,wet);
 move*=.082/sqrt(.082*.082+dot(move,move));
 vec2 uv=gl_FragCoord.xy/size;
 vec3 shift=mat3(viewMatrix)*vec3(move.x,0.,move.y);
 vec2 focal=.5*vec2(projectionMatrix[0][0],projectionMatrix[1][1]);
 vec2 offset=(focal*shift.xy+(uv-.5)*shift.z)/max(.01,bedZ-shift.z);
 vec2 st=uv+offset;
 if(any(lessThan(st,1./size)) || any(greaterThan(st,1.-1./size)))return vec4(0.);
 // Guard all four bilinear contributors and the middle of the path.
 // A steep rock or a leaf crossing the strip keeps the original pixel.
 vec4 d=textureGather(depth,st,0);
 float lo=eyeDistance(min(min(d.x,d.y),min(d.z,d.w)));
 float hi=eyeDistance(max(max(d.x,d.y),max(d.z,d.w)));
 float mid=eyeDistance(textureLod(depth,uv+.5*offset,0.).r);
 float valid=poolVisibility(gap,bedZ,length(move),lo,hi,mid);
 valid*=smoothstep(.10,.32,eye.y)*(1.-smoothstep(.64,1.52,wet));
 return vec4(st,.5*(lo+hi),valid);
}
vec3 poolBedLight(ivec2 pixel,float baseDepth,vec3 direct,vec4 lens){
 vec4 scene=mix(texelFetch(under,pixel,0),textureLod(under,lens.xy,0.),lens.a);
 vec2 uv=mix(gl_FragCoord.xy/size,lens.xy,lens.a);
 return localLight(scene,uv,mix(baseDepth,lens.z,lens.a),direct);
}
`
